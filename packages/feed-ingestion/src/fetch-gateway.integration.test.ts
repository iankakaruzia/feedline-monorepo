import { describe, expect, it } from "vitest";
import { FeedFetchGateway } from "./fetch-gateway.js";
import type { HttpResponse, HttpTransport } from "./http-transport.js";

function response(
  status: number,
  body = '<rss version="2.0" />',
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

function createGateway(transport: HttpTransport, overrides = {}) {
  return new FeedFetchGateway({
    timeoutMs: 25,
    maxResponseBytes: 32,
    maxRedirects: 3,
    limits: { globalConcurrency: 2, originConcurrency: 1 },
    resolve: async (hostname) =>
      hostname === "metadata.example"
        ? [{ address: "169.254.169.254", family: 4 }]
        : [{ address: "93.184.216.34", family: 4 }],
    transport,
    ...overrides,
  });
}

describe("secure feed fetch gateway integration", () => {
  it("fetches a public fixture through a redirect chain", async () => {
    const requests: string[] = [];
    const gateway = createGateway({
      request: async ({ url }) => {
        requests.push(url.href);
        if (url.pathname === "/old") {
          return response(302, "", { location: "/current" });
        }
        return response(200, '<rss version="2.0" />', {
          "content-type": "application/rss+xml",
        });
      },
    });

    const result = await gateway.fetch({
      url: "https://publisher.example/old",
    });

    expect(result).toMatchObject({
      ok: true,
      kind: "content",
      finalUrl: "https://publisher.example/current",
    });
    expect(requests).toEqual([
      "https://publisher.example/old",
      "https://publisher.example/current",
    ]);
  });

  it("blocks a metadata redirect before opening the second request", async () => {
    let requests = 0;
    const result = await createGateway({
      request: async () => {
        requests += 1;
        return response(302, "", {
          location: "https://metadata.example/latest",
        });
      },
    }).fetch({ url: "https://publisher.example/feed" });

    expect(result).toMatchObject({ ok: false, code: "blocked_address" });
    expect(requests).toBe(1);
  });

  it("classifies timeout and oversized publisher fixtures", async () => {
    const timeout = await createGateway({
      request: async ({ signal }) =>
        new Promise<HttpResponse>((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(new Error("closed")), {
            once: true,
          });
        }),
    }).fetch({ url: "https://publisher.example/slow" });
    const oversized = await createGateway({
      request: async () => response(200, "123456789012345678901234567890123"),
    }).fetch({ url: "https://publisher.example/large" });

    expect(timeout).toMatchObject({ ok: false, code: "timeout" });
    expect(oversized).toMatchObject({
      ok: false,
      code: "response_too_large",
    });
  });

  it("returns a typed rate-limit result when the origin is busy", async () => {
    let releaseRequest!: () => void;
    const requestInProgress = new Promise<void>((resolve) => {
      releaseRequest = resolve;
    });
    const transport: HttpTransport = {
      request: async () => {
        await requestInProgress;
        return response(200);
      },
    };
    const gateway = createGateway(transport);
    const first = gateway.fetch({ url: "https://publisher.example/one" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const second = await gateway.fetch({
      url: "https://publisher.example/two",
    });

    expect(second).toMatchObject({ ok: false, code: "rate_limited" });
    releaseRequest();
    await first;
  });
});
