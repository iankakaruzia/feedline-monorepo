import { describe, expect, it } from "vitest";

import { createNodeAddressResolver } from "./node-dns.js";

describe("node feed DNS resolver", () => {
  it("returns all resolved addresses with their address families", async () => {
    const addresses = await createNodeAddressResolver()("localhost");

    expect(addresses.length).toBeGreaterThan(0);
    expect(addresses).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ family: expect.any(Number) }),
      ]),
    );
    expect(addresses.every(({ family }) => family === 4 || family === 6)).toBe(
      true,
    );
  });

  it("normalizes bracketed IPv6 literals before lookup", async () => {
    const addresses = await createNodeAddressResolver()("[::1]");

    expect(addresses).toEqual([{ address: "::1", family: 6 }]);
  });
});
