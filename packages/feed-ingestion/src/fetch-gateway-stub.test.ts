import { describe, expect, it } from "vitest";
import { createGateway, response } from "./fetch-gateway.test-helpers.js";
import type { HttpResponse, HttpTransport } from "./http-transport.js";

describe("secure feed fetch gateway stub scenarios", () => {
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
