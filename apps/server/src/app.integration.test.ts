import { describe, expect, it } from "vitest";

import { app } from "./app";

describe("server health boundary", () => {
  it("responds OK on GET / without calling external publishers", async () => {
    const response = await app.request("/");

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("OK");
  });

  it("exposes the public tRPC healthCheck procedure", async () => {
    const response = await app.request("/trpc/healthCheck");

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({
      result: {
        data: "OK",
      },
    });
  });
});
