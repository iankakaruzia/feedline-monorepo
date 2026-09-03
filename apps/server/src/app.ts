import { createContext } from "@feedline-monorepo/api/context";
import { appRouter } from "@feedline-monorepo/api/routers/index";
import { auth } from "@feedline-monorepo/auth";
import { feedRepository, refreshRepository } from "@feedline-monorepo/db";
import { env } from "@feedline-monorepo/env/server";
import { trpcServer } from "@hono/trpc-server";
import { Receiver } from "@upstash/qstash";
import { initLogger } from "evlog";
import {
  type BetterAuthInstance,
  createAuthMiddleware,
} from "evlog/better-auth";
import { createFsDrain } from "evlog/fs";
import { type EvlogVariables, evlog } from "evlog/hono";
import { Hono } from "hono";
import { cors } from "hono/cors";

import { feedFetchGateway } from "./feed-fetch";
import { createGuestRefreshScheduler } from "./guest-refresh";
import { seedGuestFeeds } from "./guest-seed";
import {
  guestEntryDecision,
  stripPersistentCookieAttributes,
} from "./guest-session";
import { Sentry } from "./instrument";
import { runRefreshJob, sanitizeRefreshError } from "./refresh-job";

initLogger({
  env: { service: "feedline-monorepo-server" },
});

const identifyUser = createAuthMiddleware(auth as BetterAuthInstance, {
  exclude: ["/api/auth/**"],
  maskEmail: true,
});

export const app = new Hono<EvlogVariables>();
export { feedFetchGateway };

const scheduleGuestRefresh = createGuestRefreshScheduler(async (feedIds) => {
  // Seeding a guest would otherwise fetch all 19 curated feeds from the real
  // internet in the background, outliving the request and the test that made
  // it. Same reason auth disables rate limiting under test.
  if (env.NODE_ENV === "test") return;
  try {
    await runRefreshJob({
      repository: refreshRepository,
      gateway: feedFetchGateway,
      feedIds,
      batchSize: feedIds.length,
      onError: (error, feedId, correlationId) => {
        Sentry.withScope((scope) => {
          scope.setTag("job", "guest-refresh");
          scope.setTag("feed_id", feedId);
          scope.setTag("correlation_id", correlationId);
          Sentry.captureException(error);
        });
      },
      ingest: async (ownerId, _feedId, sourceUrl, parsed) => {
        const feed = parsed as Parameters<
          typeof feedRepository.upsertFeed
        >[0]["parsedFeed"];
        const result = await feedRepository.upsertFeed({
          ownerId,
          sourceUrl,
          parsedFeed: feed,
        });
        return {
          parsedCount: feed.entries.length,
          insertedCount: result.insertedCount,
          updatedCount: result.updatedCount,
        };
      },
    });
  } catch (error: unknown) {
    Sentry.captureException(sanitizeRefreshError(error), {
      tags: { job: "guest-refresh" },
    });
  }
});

app.use(
  evlog({
    drain: process.env.NODE_ENV === "production" ? undefined : createFsDrain(),
  }),
);
app.use("*", async (c, next) => {
  await identifyUser(c.get("log"), c.req.raw.headers, c.req.path);
  await next();
});

app.use(
  "/*",
  cors({
    origin: env.CORS_ORIGIN,
    allowMethods: ["GET", "POST", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization"],
    credentials: true,
  }),
);

app.on(["POST", "GET"], "/api/auth/*", (c) => auth.handler(c.req.raw));

app.post("/api/guest", async (c) => {
  try {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    const decision = guestEntryDecision(session);

    if (decision === "resume") {
      if (!session)
        return c.json({ message: "Unable to start guest mode." }, 503);
      return c.json(session);
    }
    if (decision === "reject-authenticated") {
      return c.json({ message: "Sign out before entering guest mode." }, 409);
    }

    const authHeaders = new Headers(c.req.raw.headers);
    authHeaders.set("content-type", "application/json");
    const response = await auth.handler(
      new Request(new URL("/api/auth/sign-in/anonymous", c.req.url), {
        method: "POST",
        headers: authHeaders,
        body: "{}",
      }),
    );
    if (!response.ok) {
      return c.json({ message: "Unable to start guest mode." }, 503);
    }

    const createdSession = (await response.clone().json()) as {
      user?: { id?: unknown };
    };
    if (typeof createdSession.user?.id !== "string") {
      return c.json({ message: "Unable to start guest mode." }, 503);
    }
    await initializeGuestFeeds(createdSession.user.id);

    const setCookie = response.headers.get("set-cookie");
    if (!setCookie) {
      return c.json({ message: "Unable to start guest mode." }, 503);
    }

    const headers = new Headers(response.headers);
    headers.set("set-cookie", stripPersistentCookieAttributes(setCookie));
    return new Response(response.body, {
      status: response.status,
      headers,
    });
  } catch {
    return c.json({ message: "Unable to start guest mode." }, 503);
  }
});

async function initializeGuestFeeds(ownerId: string) {
  const feedIds = await seedGuestFeeds(ownerId);
  scheduleGuestRefresh(feedIds);
}

app.use(
  "/trpc/*",
  trpcServer({
    router: appRouter,
    createContext: (_opts, context) => {
      return createContext({ context, feedFetchGateway });
    },
  }),
);

app.get("/", (c) => {
  return c.text("OK");
});

app.post("/internal/jobs/refresh", async (c) => {
  const body = await c.req.text();
  if (
    !env.QSTASH_CURRENT_SIGNING_KEY ||
    !env.QSTASH_NEXT_SIGNING_KEY ||
    !env.PUBLIC_SERVER_URL
  ) {
    return c.text("Refresh signing is not configured", 503);
  }
  const receiver = new Receiver({
    currentSigningKey: env.QSTASH_CURRENT_SIGNING_KEY,
    nextSigningKey: env.QSTASH_NEXT_SIGNING_KEY,
  });
  let valid = false;
  try {
    valid = await receiver.verify({
      signature: c.req.header("Upstash-Signature") ?? "",
      body,
      url: env.PUBLIC_SERVER_URL
        ? `${env.PUBLIC_SERVER_URL}/internal/jobs/refresh`
        : undefined,
    });
  } catch {
    return c.text("Invalid signature", 401);
  }
  if (!valid) return c.text("Invalid signature", 401);

  try {
    const result = await runRefreshJob({
      repository: refreshRepository,
      gateway: feedFetchGateway,
      batchSize: 4,
      onError: (error, feedId, correlationId) => {
        Sentry.withScope((scope) => {
          scope.setTag("job", "refresh");
          scope.setTag("feed_id", feedId);
          scope.setTag("correlation_id", correlationId);
          Sentry.captureException(error);
        });
      },
      ingest: async (ownerId, _feedId, sourceUrl, parsed) => {
        const feed = parsed as Parameters<
          typeof feedRepository.upsertFeed
        >[0]["parsedFeed"];
        const result = await feedRepository.upsertFeed({
          ownerId,
          sourceUrl,
          parsedFeed: feed,
        });
        return {
          parsedCount: feed.entries.length,
          insertedCount: result.insertedCount,
          updatedCount: result.updatedCount,
        };
      },
    });
    return c.json(result);
  } catch (error) {
    Sentry.captureException(sanitizeRefreshError(error), {
      tags: { job: "refresh" },
    });
    return c.text("Refresh job failed", 500);
  }
});
