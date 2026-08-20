import type { FeedFetchGatewayOptions } from "./fetch-gateway.js";
import { FeedFetchGateway } from "./fetch-gateway.js";
import type { HttpResponse, HttpTransport } from "./http-transport.js";

export function response(
  status: number,
  body = "<rss />",
  headers: Record<string, string> = {},
): HttpResponse {
  return {
    status,
    headers: new Headers(headers),
    body: (async function* () {
      yield new TextEncoder().encode(body);
    })(),
  };
}

export function createGateway(
  transport: HttpTransport,
  overrides: Partial<Omit<FeedFetchGatewayOptions, "transport">> = {},
) {
  return new FeedFetchGateway({
    timeoutMs: 50,
    maxResponseBytes: 32,
    maxRedirects: 2,
    limits: { globalConcurrency: 4, originConcurrency: 1 },
    resolve: async (hostname) =>
      hostname === "metadata.example"
        ? [{ address: "169.254.169.254", family: 4 }]
        : [{ address: "93.184.216.34", family: 4 }],
    transport,
    ...overrides,
  });
}
