import { describe, expect, it } from "vitest";
import {
  getArticleBody,
  getArticleDate,
  getArticleSource,
  getArticleTitle,
  setArticleImagesLazy,
} from "./article-reader";

describe("article reader presentation helpers", () => {
  it("falls back to useful title and source labels", () => {
    expect(getArticleTitle("  ")).toBe("Untitled article");
    expect(getArticleTitle("A useful title")).toBe("A useful title");
    expect(getArticleSource("  ")).toBe("Untitled feed");
    expect(getArticleSource("The Daily Feed")).toBe("The Daily Feed");
  });

  it("uses the received date when publication date is missing", () => {
    const result = getArticleDate(
      null,
      new Date("2026-08-26T12:00:00.000Z"),
      new Date("2026-08-26T13:00:00.000Z"),
      "en-US",
    );

    expect(result.relative).toBe("1 hr. ago");
    expect(result.full).toContain("2026");
  });

  it("prefers the publication date when it is available", () => {
    const result = getArticleDate(
      "2026-08-26T11:00:00.000Z",
      "2026-08-26T12:00:00.000Z",
      new Date("2026-08-26T12:00:00.000Z"),
      "en-US",
    );

    expect(result.relative).toBe("1 hr. ago");
  });

  it("returns an accessible plain-text fallback without article body", () => {
    expect(getArticleBody(null)).toEqual({
      html: null,
      fallback:
        "This feed supplied an excerpt only. Read the original article for the full content.",
    });
  });

  it("keeps server-normalized body HTML unchanged", () => {
    const contentHtml = "<h2>Story</h2><p>Read <strong>this</strong>.</p>";
    expect(getArticleBody(contentHtml)).toEqual({
      html: contentHtml,
      fallback: null,
    });
  });

  it("sanitizes an unsafe body at the render boundary and resolves resources", () => {
    const result = getArticleBody(
      '<p>Safe</p><script>alert(1)</script><p onclick="alert(2)">Text</p><img src="cover.png">',
      "https://example.com/articles/story",
    );

    expect(result.html).toContain("<p>Safe</p>");
    expect(result.html).toContain(
      'src="https://example.com/articles/cover.png"',
    );
    expect(result.html).toContain('loading="lazy"');
    expect(result.html).not.toContain("script");
    expect(result.html).not.toContain("onclick");
  });

  it("marks rendered article images lazy without changing their markup", () => {
    const attributes: Array<[string, string]> = [];
    const image = {
      setAttribute: (name: string, value: string) =>
        attributes.push([name, value]),
    };
    const root = { querySelectorAll: () => [image] };

    setArticleImagesLazy(root);

    expect(attributes).toEqual([["loading", "lazy"]]);
  });
});
