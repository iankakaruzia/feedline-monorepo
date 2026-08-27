import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  normalizeHtmlContent,
  normalizePlainTextSummary,
} from "./normalize-content.js";

describe("normalizeHtmlContent", () => {
  it("normalizes a Medium-like article fixture", () => {
    const fixture = readFileSync(
      new URL("./fixtures/unsafe-content.html", import.meta.url),
      "utf8",
    );
    const result = normalizeHtmlContent(fixture, {
      baseUrl: "https://example.com/feed.xml",
    });

    expect(result).toContain("Useful article text");
    expect(result).toContain('href="https://example.com/stories/example"');
    expect(result).toContain('src="https://example.com/images/hero.jpg"');
    expect(result).toContain("const greeting");
    expect(result).not.toContain("window.evil");
    expect(result).not.toContain("Subscribe now");
    expect(result).not.toContain("Footer chrome");
  });

  it("preserves article structure while removing executable content", () => {
    const result = normalizeHtmlContent(
      `<article><h2>Heading</h2><p>Body <strong>text</strong>.</p>
        <script>alert(1)</script><p onclick="alert(2)">Safe</p>
        <ul><li>One</li><li>Two</li></ul>
        <pre><code>const answer = 42;</code></pre></article>`,
    );

    expect(result).toContain("<h2>Heading</h2>");
    expect(result).toContain("<p>Body <strong>text</strong>.</p>");
    expect(result).toContain("<ul><li>One</li><li>Two</li></ul>");
    expect(result).toContain("<pre><code>const answer = 42;</code></pre>");
    expect(result).not.toContain("script");
    expect(result).not.toContain("onclick");
  });

  it("removes platform chrome, ads, trackers, and unsafe URLs", () => {
    const result = normalizeHtmlContent(
      `<nav>Navigation</nav><div class="advertisement">Ad</div>
        <div id="share-tools">Share</div><p>Article</p>
        <a href="javascript:alert(1)">Bad link</a>
        <a href="/article">Good link</a>
        <img src="/pixel.gif" width="1" height="1">
        <img src="/hero.png" alt="Hero">`,
      { baseUrl: "https://example.com/feed.xml" },
    );

    expect(result).toContain("<p>Article</p>");
    expect(result).toContain('href="https://example.com/article"');
    expect(result).toContain('src="https://example.com/hero.png"');
    expect(result).toContain('alt="Hero"');
    expect(result).not.toContain("Navigation");
    expect(result).not.toContain("advertisement");
    expect(result).not.toContain("Share");
    expect(result).not.toContain("javascript:");
    expect(result).not.toContain("pixel.gif");
  });

  it("removes tracking pixels when either supplied dimension is tiny", () => {
    const result = normalizeHtmlContent(
      '<img src="/partial-width.png" width="1">' +
        '<img src="/partial-height.png" height="2">' +
        '<img src="/legitimate.png" width="640" height="360">',
      { baseUrl: "https://example.com/feed.xml" },
    );

    expect(result).not.toContain("partial-width.png");
    expect(result).not.toContain("partial-height.png");
    expect(result).toContain('src="https://example.com/legitimate.png"');
  });

  it("marks images without supplied alt text as decorative", () => {
    const result = normalizeHtmlContent('<p><img src="cover.png"></p>', {
      baseUrl: "https://example.com/article",
    });

    expect(result).toContain('alt=""');
    expect(result).toContain('loading="lazy"');
    expect(result).toContain('width="640"');
    expect(result).toContain('height="360"');
  });

  it("preserves a supplied dimension when adding the missing fallback", () => {
    const result = normalizeHtmlContent(
      '<img src="portrait.png" width="400">',
      {
        baseUrl: "https://example.com/article",
      },
    );

    expect(result).toContain('width="400"');
    expect(result).toContain('height="360"');
  });

  it("preserves supplied image dimensions", () => {
    expect(
      normalizeHtmlContent('<img src="cover.png" width="1200" height="800">', {
        baseUrl: "https://example.com/article",
      }),
    ).toContain(
      '<img src="https://example.com/cover.png" width="1200" height="800"',
    );
  });

  it("rejects relative resources without a base URL", () => {
    const result = normalizeHtmlContent(
      '<p><a href="/article">Article</a><img src="cover.png"></p>',
    );

    expect(result).not.toContain("href");
    expect(result).not.toContain("src");
  });

  it("resolves unquoted resources and rejects protocol-relative forms", () => {
    const result = normalizeHtmlContent(
      "<p><a href=/article>Article</a><img src=/cover.png>" +
        '<a href="//evil.example/article">Bad</a>' +
        "<img src=\\\\evil.example\\pixel.png>",
      { baseUrl: "https://example.com/feed.xml" },
    );

    expect(result).toContain('href="https://example.com/article"');
    expect(result).toContain('src="https://example.com/cover.png"');
    expect(result).not.toContain("evil.example");
  });

  it("returns null when sanitization leaves no meaningful content", () => {
    expect(normalizeHtmlContent("<script>alert(1)</script>")).toBeNull();
  });
});

describe("normalizePlainTextSummary", () => {
  it("returns readable text and never trusts summary markup", () => {
    expect(
      normalizePlainTextSummary(
        "Intro <strong>text</strong> &amp; more <script>alert(1)</script>",
      ),
    ).toBe("Intro text & more");
  });

  it("returns null for empty summaries", () => {
    expect(normalizePlainTextSummary("<p> </p>")).toBeNull();
  });
});
