import { describe, expect, it } from "vitest";
import { FeedFetchGateway } from "./fetch-gateway.js";
import {
  createGateway as gateway,
  response,
} from "./fetch-gateway.test-helpers.js";
import type { HttpResponse, HttpTransport } from "./http-transport.js";

describe("feed fetch gateway", () => {
  it("returns bounded content and sends conditional validators", async () => {
    let requestHeaders: Headers | undefined;
    const transport: HttpTransport = {
      request: async ({ headers }) => {
        requestHeaders = headers;
        return response(200, "<rss />", {
          etag: '"feed-v2"',
          "last-modified": "Wed, 01 Jan 2025 00:00:00 GMT",
          "content-type": "application/rss+xml",
        });
      },
    };

    const result = await gateway(transport).fetch({
      url: "https://feeds.example.com/rss.xml",
      etag: '"feed-v1"',
      lastModified: "Tue, 31 Dec 2024 00:00:00 GMT",
    });

    expect(result).toMatchObject({
      ok: true,
      kind: "content",
      status: 200,
      finalUrl: "https://feeds.example.com/rss.xml",
      canonicalUrl: null,
      etag: '"feed-v2"',
      lastModified: "Wed, 01 Jan 2025 00:00:00 GMT",
    });
    expect(requestHeaders?.get("if-none-match")).toBe('"feed-v1"');
    expect(requestHeaders?.get("if-modified-since")).toBe(
      "Tue, 31 Dec 2024 00:00:00 GMT",
    );
  });

  it("returns not modified without reading feed content", async () => {
    const result = await gateway({
      request: async () =>
        response(304, "should not be parsed", {
          etag: '"feed-v1"',
        }),
    }).fetch({ url: "https://feeds.example.com/rss.xml" });

    expect(result).toEqual({
      ok: true,
      kind: "not_modified",
      status: 304,
      finalUrl: "https://feeds.example.com/rss.xml",
      canonicalUrl: null,
      etag: '"feed-v1"',
      lastModified: null,
    });
  });

  it("revalidates redirects and returns permanent canonical URLs", async () => {
    const urls: string[] = [];
    const transport: HttpTransport = {
      request: async ({ url }) => {
        urls.push(url.href);
        return urls.length === 1
          ? response(301, "", { location: "/canonical.xml" })
          : response(200);
      },
    };

    const result = await gateway(transport).fetch({
      url: "https://feeds.example.com/old.xml",
    });

    expect(urls).toEqual([
      "https://feeds.example.com/old.xml",
      "https://feeds.example.com/canonical.xml",
    ]);
    expect(result).toMatchObject({
      ok: true,
      canonicalUrl: "https://feeds.example.com/canonical.xml",
    });
  });

  it("clears canonical URL when a permanent chain becomes temporary", async () => {
    let calls = 0;
    const result = await gateway({
      request: async () => {
        calls += 1;
        if (calls === 1) {
          return response(301, "", { location: "/permanent.xml" });
        }
        if (calls === 2) return response(302, "", { location: "/final.xml" });
        return response(200);
      },
    }).fetch({ url: "https://feeds.example.com/old.xml" });

    expect(result).toMatchObject({
      ok: true,
      finalUrl: "https://feeds.example.com/final.xml",
      canonicalUrl: null,
    });
  });

  it("does not mark a later permanent hop canonical after a temporary hop", async () => {
    let calls = 0;
    const result = await gateway({
      request: async () => {
        calls += 1;
        if (calls === 1) return response(302, "", { location: "/temporary" });
        if (calls === 2) return response(301, "", { location: "/permanent" });
        return response(200);
      },
    }).fetch({ url: "https://feeds.example.com/old.xml" });

    expect(result).toMatchObject({
      ok: true,
      finalUrl: "https://feeds.example.com/permanent",
      canonicalUrl: null,
    });
  });

  it("clamps Retry-After delays to one day", async () => {
    const result = await gateway({
      request: async () =>
        response(429, "", { "retry-after": "999999999999999999999" }),
    }).fetch({ url: "https://feeds.example.com/rss.xml" });

    expect(result).toMatchObject({
      ok: false,
      code: "http_status",
      retryAfterMs: 24 * 60 * 60 * 1000,
    });
  });

  it("blocks a redirect to an unsafe resolved address", async () => {
    let calls = 0;
    const result = await new FeedFetchGateway({
      timeoutMs: 50,
      maxResponseBytes: 32,
      maxRedirects: 2,
      limits: { globalConcurrency: 4, originConcurrency: 1 },
      resolve: async (hostname) =>
        hostname === "private.example"
          ? [{ address: "127.0.0.1", family: 4 }]
          : [{ address: "93.184.216.34", family: 4 }],
      transport: {
        request: async () => {
          calls += 1;
          return response(302, "", {
            location: "https://private.example/feed",
          });
        },
      },
    }).fetch({ url: "https://feeds.example.com/rss.xml" });

    expect(result).toMatchObject({ ok: false, code: "blocked_address" });
    expect(calls).toBe(1);
  });

  it("blocks an initial URL before making a transport request", async () => {
    let calls = 0;
    const result = await new FeedFetchGateway({
      timeoutMs: 50,
      maxResponseBytes: 32,
      maxRedirects: 2,
      limits: { globalConcurrency: 4, originConcurrency: 1 },
      resolve: async () => [{ address: "10.0.0.1", family: 4 }],
      transport: {
        request: async () => {
          calls += 1;
          return response(200);
        },
      },
    }).fetch({ url: "https://feeds.example.com/rss.xml" });

    expect(result).toMatchObject({ ok: false, code: "blocked_address" });
    expect(calls).toBe(0);
  });

  it("classifies timeout and HTTP failures", async () => {
    const timeout = await gateway({
      request: async ({ signal }) =>
        new Promise<HttpResponse>((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(new Error("aborted")), {
            once: true,
          });
        }),
    }).fetch({ url: "https://feeds.example.com/rss.xml" });
    const missing = await gateway({
      request: async () => response(404),
    }).fetch({ url: "https://feeds.example.com/rss.xml" });
    const unavailable = await gateway({
      request: async () => response(503),
    }).fetch({ url: "https://feeds.example.com/rss.xml" });
    const network = await gateway({
      request: async () => {
        throw new Error("connection refused");
      },
    }).fetch({ url: "https://feeds.example.com/rss.xml" });

    expect(timeout).toMatchObject({ ok: false, code: "timeout" });
    expect(missing).toMatchObject({
      ok: false,
      code: "not_found",
      status: 404,
    });
    expect(unavailable).toMatchObject({
      ok: false,
      code: "server_error",
      status: 503,
    });
    expect(network).toMatchObject({ ok: false, code: "network" });
  });

  it("times out a transport that ignores the abort signal", async () => {
    const result = await gateway({
      request: async () => new Promise(() => undefined),
    }).fetch({ url: "https://feeds.example.com/rss.xml" });

    expect(result).toMatchObject({ ok: false, code: "timeout" });
  });

  it("releases a timed-out transport permit when late headers settle", async () => {
    let resolveLate!: (value: ReturnType<typeof response>) => void;
    let calls = 0;
    const feedGateway = new FeedFetchGateway({
      timeoutMs: 10,
      maxResponseBytes: 32,
      maxRedirects: 2,
      limits: { globalConcurrency: 1, originConcurrency: 1 },
      resolve: async () => [{ address: "93.184.216.34", family: 4 }],
      transport: {
        request: async () => {
          calls += 1;
          if (calls === 1) {
            return new Promise((resolve) => {
              resolveLate = resolve;
            });
          }
          return response(200);
        },
      },
    });

    const first = await feedGateway.fetch({
      url: "https://feeds.example.com/one",
    });
    const blocked = await feedGateway.fetch({
      url: "https://feeds.example.com/two",
    });
    resolveLate(response(200));
    let third: Awaited<ReturnType<typeof feedGateway.fetch>>;
    do {
      third = await feedGateway.fetch({
        url: "https://feeds.example.com/three",
      });
      if (!third.ok && third.code === "rate_limited") {
        await new Promise<void>((resolve) => setImmediate(resolve));
      }
    } while (!third.ok && third.code === "rate_limited");

    expect(first).toMatchObject({ ok: false, code: "timeout" });
    expect(blocked).toMatchObject({ ok: false, code: "rate_limited" });
    expect(third).toMatchObject({ ok: true, status: 200 });
  });

  it("keeps the timeout active while reading the response body", async () => {
    const result = await gateway({
      request: async ({ signal }) => ({
        status: 200,
        headers: new Headers(),
        body: (async function* () {
          await new Promise<never>((_resolve, reject) => {
            signal.addEventListener(
              "abort",
              () => reject(new Error("closed")),
              {
                once: true,
              },
            );
          });
        })(),
      }),
    }).fetch({ url: "https://feeds.example.com/rss.xml" });

    expect(result).toMatchObject({ ok: false, code: "timeout" });
  });

  it("holds concurrency permits until response bodies finish", async () => {
    let releaseBody!: () => void;
    const bodyReady = new Promise<void>((resolve) => {
      releaseBody = resolve;
    });
    const transport: HttpTransport = {
      request: async () => ({
        status: 200,
        headers: new Headers(),
        body: (async function* () {
          await bodyReady;
          yield new TextEncoder().encode("<rss />");
        })(),
      }),
    };
    const feedGateway = gateway(transport);
    const first = feedGateway.fetch({ url: "https://feeds.example.com/one" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const second = await feedGateway.fetch({
      url: "https://feeds.example.com/two",
    });

    expect(second).toMatchObject({ ok: false, code: "rate_limited" });
    releaseBody();
    await first;
  });

  it("times out a stalled DNS resolution", async () => {
    const result = await new FeedFetchGateway({
      timeoutMs: 10,
      maxResponseBytes: 32,
      maxRedirects: 2,
      limits: { globalConcurrency: 4, originConcurrency: 1 },
      resolve: async () => new Promise(() => undefined),
      transport: { request: async () => response(200) },
    }).fetch({ url: "https://feeds.example.com/rss.xml" });

    expect(result).toMatchObject({ ok: false, code: "timeout" });
  });

  it("keeps DNS timeout capacity bounded while a lookup is still pending", async () => {
    let resolveDns!: () => void;
    const pendingDns = new Promise<[{ address: string; family: 4 }]>(
      (resolve) => {
        resolveDns = () => resolve([{ address: "93.184.216.34", family: 4 }]);
      },
    );
    const feedGateway = new FeedFetchGateway({
      timeoutMs: 10,
      maxResponseBytes: 32,
      maxRedirects: 2,
      limits: { globalConcurrency: 1, originConcurrency: 1 },
      resolve: async () => pendingDns,
      transport: { request: async () => response(200) },
    });

    const first = await feedGateway.fetch({
      url: "https://feeds.example.com/one",
    });
    const second = await feedGateway.fetch({
      url: "https://feeds.example.com/two",
    });

    expect(first).toMatchObject({ ok: false, code: "timeout" });
    expect(second).toMatchObject({ ok: false, code: "rate_limited" });
    resolveDns();
  });

  it("keeps a global permit through a redirect response body", async () => {
    let releaseRedirectBody!: () => void;
    const redirectBody = new Promise<void>((resolve) => {
      releaseRedirectBody = resolve;
    });
    let calls = 0;
    const feedGateway = new FeedFetchGateway({
      timeoutMs: 100,
      maxResponseBytes: 32,
      maxRedirects: 2,
      limits: { globalConcurrency: 1, originConcurrency: 1 },
      resolve: async () => [{ address: "93.184.216.34", family: 4 }],
      transport: {
        request: async () => {
          calls += 1;
          if (calls === 1) {
            return {
              status: 302,
              headers: new Headers({ location: "/next" }),
              body: (async function* () {
                await redirectBody;
                yield new Uint8Array();
              })(),
            };
          }
          return response(200);
        },
      },
    });

    const first = feedGateway.fetch({ url: "https://feeds.example.com/one" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const second = await feedGateway.fetch({
      url: "https://other.example/two",
    });

    expect(second).toMatchObject({ ok: false, code: "rate_limited" });
    releaseRedirectBody();
    await first;
  });

  it("classifies oversized responses and exhausted redirects", async () => {
    const oversized = await gateway(
      {
        request: async () =>
          response(200, "123456789", { "content-length": "9" }),
      },
      { maxResponseBytes: 6 },
    ).fetch({ url: "https://feeds.example.com/rss.xml" });
    const redirects = await gateway({
      request: async () => response(302, "", { location: "/again" }),
    }).fetch({ url: "https://feeds.example.com/rss.xml" });

    expect(oversized).toMatchObject({ ok: false, code: "response_too_large" });
    expect(redirects).toMatchObject({ ok: false, code: "redirect_limit" });
  });
});
