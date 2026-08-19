import { describe, expect, it } from "vitest";

import { validateFeedUrl, validateResolvedAddresses } from "./url-policy.js";

describe("feed URL policy", () => {
  it("accepts an HTTP(S) URL without credentials", () => {
    const result = validateFeedUrl("https://feeds.example.com/rss.xml");

    expect(result).toMatchObject({
      ok: true,
      url: new URL("https://feeds.example.com/rss.xml"),
    });
  });

  it.each([
    "ftp://feeds.example.com/rss.xml",
    "file:///etc/passwd",
    "https://user:password@feeds.example.com/rss.xml",
    "not a URL",
  ])("rejects unsafe URL %s", (value) => {
    expect(validateFeedUrl(value)).toEqual({
      ok: false,
      code: "invalid_url",
    });
  });

  it.each([
    "127.0.0.1",
    "10.0.0.4",
    "172.16.20.1",
    "192.168.1.1",
    "192.0.0.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "::1",
    "fc00::1",
    "fe80::1",
    "::ffff:127.0.0.1",
    "2001::1",
    "2002::1",
    "2001:10::1",
    "64:ff9b::192.0.2.1",
    "100::1",
    "2001:1::1",
    "64:ff9b:1::1",
  ])("rejects blocked address %s", (address) => {
    expect(
      validateResolvedAddresses([
        { address, family: address.includes(":") ? 6 : 4 },
      ]),
    ).toEqual({
      ok: false,
      code: "blocked_address",
    });
  });

  it("accepts public addresses", () => {
    expect(
      validateResolvedAddresses([
        { address: "93.184.216.34", family: 4 },
        { address: "2606:2800:220:1:248:1893:25c8:1946", family: 6 },
      ]),
    ).toEqual({ ok: true });
  });

  it("rejects a mixed DNS answer when any address is unsafe", () => {
    expect(
      validateResolvedAddresses([
        { address: "93.184.216.34", family: 4 },
        { address: "127.0.0.1", family: 4 },
      ]),
    ).toEqual({
      ok: false,
      code: "blocked_address",
    });
  });
});
