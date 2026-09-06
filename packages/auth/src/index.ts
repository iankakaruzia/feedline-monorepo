import {
  createDb,
  createGuestAccountTransferService,
  type GuestAccountTransferService,
} from "@feedline-monorepo/db";
import * as schema from "@feedline-monorepo/db/schema/auth";
import {
  createResendEmailSender,
  type TransactionalEmail,
} from "@feedline-monorepo/email";
import { env } from "@feedline-monorepo/env/server";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { createAuthMiddleware } from "better-auth/api";
import { anonymous } from "better-auth/plugins";

import { handleBackgroundTask } from "./background-tasks";

const DUPLICATE_SIGN_UP_CODES = new Set([
  "USER_ALREADY_EXISTS",
  "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL",
]);

function isDuplicateSignUpError(value: unknown) {
  if (!value || typeof value !== "object") return false;

  const returned = value as {
    body?: { code?: unknown };
    code?: unknown;
    error?: { code?: unknown };
  };
  const code = returned.body?.code ?? returned.error?.code ?? returned.code;

  return typeof code === "string" && DUPLICATE_SIGN_UP_CODES.has(code);
}

export function createAuth(dependencies?: {
  email?: TransactionalEmail;
  guestAccountTransfer?: GuestAccountTransferService;
}) {
  const db = createDb();
  const email =
    dependencies?.email ??
    createResendEmailSender({
      apiKey: env.RESEND_API_KEY,
      from: env.RESEND_FROM_EMAIL,
    });
  const guestAccountTransfer =
    dependencies?.guestAccountTransfer ?? createGuestAccountTransferService(db);

  return betterAuth({
    database: drizzleAdapter(db, {
      provider: "pg",

      schema: schema,
    }),
    trustedOrigins: [env.CORS_ORIGIN],
    rateLimit: {
      enabled: env.NODE_ENV !== "test",
    },
    emailAndPassword: {
      enabled: true,
      resetPasswordTokenExpiresIn: 60 * 60,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        await email.sendPasswordResetEmail({
          recipient: user.email,
          resetUrl: url,
        });
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
    },
    hooks: {
      after: createAuthMiddleware(async (ctx) => {
        if (
          ctx.path !== "/sign-up/email" ||
          !isDuplicateSignUpError(ctx.context.returned)
        ) {
          return;
        }

        return ctx.json(
          { message: "Unable to complete sign up." },
          { status: 422 },
        );
      }),
    },
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    advanced: {
      backgroundTasks: {
        handler: handleBackgroundTask,
      },
      defaultCookieAttributes: {
        sameSite: "lax",
        secure: env.NODE_ENV === "production",
        httpOnly: true,
      },
    },
    plugins: [
      anonymous({
        onLinkAccount: async ({ anonymousUser, newUser }) => {
          try {
            await guestAccountTransfer.transfer({
              guestOwnerId: anonymousUser.user.id,
              targetOwnerId: newUser.user.id,
            });
          } catch (error) {
            console.error("Guest account transfer failed", {
              guestOwnerId: anonymousUser.user.id,
              targetOwnerId: newUser.user.id,
              error,
            });
            throw error;
          }
        },
      }),
    ],
  });
}

export const auth = createAuth();
