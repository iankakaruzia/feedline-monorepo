import { describe, expect, it } from "vitest";

import { normalizeCanonicalUrl } from "./index.js";

describe("normalizeCanonicalUrl", () => {
  it("normalizes URL casing, default ports, dot segments, and fragments", () => {
    expect(
      normalizeCanonicalUrl(" HTTPS://Example.COM:443/feeds/./latest#updates "),
    ).toBe("https://example.com/feeds/latest");
  });

  it("resolves relative URLs against a source URL", () => {
    expect(
      normalizeCanonicalUrl(
        "../latest.xml",
        "https://example.com/feeds/current.xml",
      ),
    ).toBe("https://example.com/latest.xml");
  });

  it("returns null for an invalid URL", () => {
    expect(normalizeCanonicalUrl("not a URL")).toBeNull();
  });
});
