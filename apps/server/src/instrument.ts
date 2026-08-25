import { env } from "@feedline-monorepo/env/server";
import * as Sentry from "@sentry/node";

if (env.SENTRY_DSN) {
  Sentry.init({
    dsn: env.SENTRY_DSN,
    sendDefaultPii: false,
    environment: env.NODE_ENV,
  });
}

export { Sentry };
