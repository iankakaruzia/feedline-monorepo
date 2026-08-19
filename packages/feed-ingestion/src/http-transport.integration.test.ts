import { createServer } from "node:http";

import { afterEach, describe, expect, it } from "vitest";

import { createNodeHttpTransport, readResponseBody } from "./http-transport.js";

const servers: ReturnType<typeof createServer>[] = [];

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
        }),
    ),
  );
});

describe("node feed HTTP transport integration", () => {
  it("connects to the validated address while preserving the feed host", async () => {
    const server = createServer((request, response) => {
      expect(request.headers.host).toBe(`feed.example:${port}`);
      expect(request.headers["if-none-match"]).toBe('"v1"');
      response.writeHead(200, {
        "content-type": "application/rss+xml",
        etag: '"v2"',
      });
      response.end("<rss />");
    });
    servers.push(server);
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("No port");
    const port = address.port;

    const response = await createNodeHttpTransport().request({
      url: new URL(`http://feed.example:${address.port}/feed.xml`),
      headers: new Headers({ "if-none-match": '"v1"' }),
      signal: new AbortController().signal,
      resolvedAddresses: [{ address: "127.0.0.1", family: 4 }],
    });
    const body = await readResponseBody(response, 32);

    expect(response.status).toBe(200);
    expect(response.headers.get("etag")).toBe('"v2"');
    expect(body).toMatchObject({ ok: true });
  });
});
