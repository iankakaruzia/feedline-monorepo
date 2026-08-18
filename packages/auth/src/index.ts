import { createDb } from "@feedline-monorepo/db";
import * as schema from "@feedline-monorepo/db/schema/auth";
import { env } from "@feedline-monorepo/env/server";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { createAuthMiddleware } from "better-auth/api";
import { anonymous } from "better-auth/plugins";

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

export function createAuth() {
  const db = createDb();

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
      defaultCookieAttributes: {
        sameSite: "lax",
        secure: env.NODE_ENV === "production",
        httpOnly: true,
      },
    },
    plugins: [anonymous({ disableDeleteAnonymousUser: true })],
  });
}

export const auth = createAuth();
