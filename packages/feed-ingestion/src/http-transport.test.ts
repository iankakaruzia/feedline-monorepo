import { describe, expect, it } from "vitest";

import { type HttpResponse, readResponseBody } from "./http-transport.js";

async function* chunks(...values: string[]) {
  for (const value of values) yield new TextEncoder().encode(value);
}

describe("bounded feed response bodies", () => {
  it("collects a response within the configured byte limit", async () => {
    const response: HttpResponse = {
      status: 200,
      headers: new Headers({ "content-type": "application/rss+xml" }),
      body: chunks("<rss>", "</rss>"),
    };

    await expect(readResponseBody(response, 32)).resolves.toEqual({
      ok: true,
      body: new TextEncoder().encode("<rss></rss>"),
    });
  });

  it("stops collecting when the body exceeds the configured byte limit", async () => {
    const response: HttpResponse = {
      status: 200,
      headers: new Headers(),
      body: chunks("1234", "5678"),
    };

    await expect(readResponseBody(response, 6)).resolves.toEqual({
      ok: false,
      code: "response_too_large",
    });
  });
});
