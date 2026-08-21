import { env } from "@feedline-monorepo/env/server";
import { FeedFetchGateway } from "@feedline-monorepo/feed-ingestion/fetch-gateway";
import { createNodeHttpTransport } from "@feedline-monorepo/feed-ingestion/http-transport";
import { createNodeAddressResolver } from "@feedline-monorepo/feed-ingestion/node-dns";

export const feedFetchGateway = new FeedFetchGateway({
  timeoutMs: env.FEED_FETCH_TIMEOUT_MS,
  maxResponseBytes: env.FEED_FETCH_MAX_RESPONSE_BYTES,
  maxRedirects: env.FEED_FETCH_MAX_REDIRECTS,
  limits: {
    globalConcurrency: env.FEED_FETCH_GLOBAL_CONCURRENCY,
    originConcurrency: env.FEED_FETCH_ORIGIN_CONCURRENCY,
  },
  resolve: createNodeAddressResolver(),
  transport: createNodeHttpTransport(),
});
