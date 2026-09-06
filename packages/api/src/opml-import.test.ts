import { describe, expect, it } from "vitest";

import {
  classifyOpmlEntries,
  type OpmlImportEntry,
  runOpmlImport,
} from "./opml-import";
import { SubscriptionError, type SubscriptionResult } from "./subscriptions";

function entry(url: string, categoryName: string | null = null) {
  return {
    title: url,
    feedUrl: url,
    canonicalUrl: url,
    siteUrl: null,
    categoryName,
  };
}

function added(url: string): SubscriptionResult {
  return {
    status: "added",
    feedId: `feed-${url}`,
    title: url,
    description: null,
    canonicalUrl: url,
    siteUrl: null,
    iconUrl: "https://example.com/favicon.ico",
  };
}

describe("classifyOpmlEntries", () => {
  it("groups entries by category with Uncategorized last", () => {
    const { groups } = classifyOpmlEntries({
      entries: [
        entry("https://a.example/feed", "Design"),
        entry("https://b.example/feed"),
        entry("https://c.example/feed", "Frontend"),
        entry("https://d.example/feed", "Design"),
      ],
      invalidUrlCount: 0,
      subscribedCanonicalUrls: [],
    });

    expect(
      groups.map((group) => [
        group.categoryName,
        group.entries.map((item) => item.feedUrl),
      ]),
    ).toEqual([
      ["Design", ["https://a.example/feed", "https://d.example/feed"]],
      ["Frontend", ["https://c.example/feed"]],
      [null, ["https://b.example/feed"]],
    ]);
  });

  it("marks only the repeats of a URL as in-file duplicates", () => {
    const { groups, summary } = classifyOpmlEntries({
      entries: [
        entry("https://a.example/feed", "First"),
        entry("https://a.example/feed", "Second"),
        entry("https://a.example/feed", "Third"),
      ],
      invalidUrlCount: 0,
      subscribedCanonicalUrls: [],
    });

    expect(
      groups.flatMap((group) => group.entries).map((e) => e.status),
    ).toEqual(["new", "duplicate-in-file", "duplicate-in-file"]);
    expect(summary).toEqual({
      totalEntries: 3,
      uniqueEntries: 1,
      alreadySubscribed: 0,
      duplicatesInFile: 2,
      invalidUrlCount: 0,
    });
  });

  it("marks entries the owner already subscribes to", () => {
    const { groups, summary } = classifyOpmlEntries({
      entries: [
        entry("https://known.example/feed"),
        entry("https://fresh.example/feed"),
      ],
      invalidUrlCount: 2,
      subscribedCanonicalUrls: ["https://known.example/feed"],
    });

    expect(groups[0]?.entries.map((e) => e.status)).toEqual([
      "already-subscribed",
      "new",
    ]);
    expect(summary).toEqual({
      totalEntries: 2,
      uniqueEntries: 2,
      alreadySubscribed: 1,
      duplicatesInFile: 0,
      invalidUrlCount: 2,
    });
  });

  it("counts an already-subscribed URL repeated in the file only once as subscribed", () => {
    const { summary } = classifyOpmlEntries({
      entries: [
        entry("https://known.example/feed"),
        entry("https://known.example/feed"),
      ],
      invalidUrlCount: 0,
      subscribedCanonicalUrls: ["https://known.example/feed"],
    });

    expect(summary).toMatchObject({
      alreadySubscribed: 1,
      duplicatesInFile: 1,
      uniqueEntries: 1,
    });
  });
});

describe("runOpmlImport", () => {
  const entries: OpmlImportEntry[] = [
    { feedUrl: "https://a.example/feed", categoryId: null },
    { feedUrl: "https://b.example/feed", categoryId: "cat-1" },
  ];

  it("returns one outcome per entry, in input order", async () => {
    const outcomes = await runOpmlImport({
      entries,
      subscribe: async (item) =>
        item.feedUrl.includes("a.example")
          ? added(item.feedUrl)
          : { ...added(item.feedUrl), status: "duplicate" as const },
    });

    expect(outcomes).toEqual([
      {
        feedUrl: "https://a.example/feed",
        status: "added",
        title: "https://a.example/feed",
        feedId: "feed-https://a.example/feed",
      },
      { feedUrl: "https://b.example/feed", status: "duplicate" },
    ]);
  });

  it("reports a failed feed with its user-facing reason and keeps going", async () => {
    const outcomes = await runOpmlImport({
      entries,
      subscribe: async (item) => {
        if (item.feedUrl.includes("a.example")) {
          throw new SubscriptionError(
            "not_found",
            "The feed URL could not be found.",
          );
        }
        return added(item.feedUrl);
      },
    });

    expect(outcomes[0]).toEqual({
      feedUrl: "https://a.example/feed",
      status: "failed",
      code: "not_found",
      message: "The feed URL could not be found.",
    });
    expect(outcomes[1]).toMatchObject({ status: "added" });
  });

  it("reports an unexpected error without leaking its detail", async () => {
    const outcomes = await runOpmlImport({
      entries: [entries[0] as OpmlImportEntry],
      subscribe: async () => {
        throw new Error("connect ECONNREFUSED 10.0.0.1:5432");
      },
    });

    expect(outcomes[0]).toEqual({
      feedUrl: "https://a.example/feed",
      status: "failed",
      code: "import_failed",
      message: "The feed could not be imported.",
    });
  });

  it("retries a rate-limited feed once before giving up", async () => {
    const attempts: string[] = [];
    const outcomes = await runOpmlImport({
      entries: [entries[0] as OpmlImportEntry],
      sleep: async () => undefined,
      subscribe: async (item) => {
        attempts.push(item.feedUrl);
        throw new SubscriptionError("rate_limited", "busy");
      },
    });

    expect(attempts).toHaveLength(2);
    expect(outcomes[0]).toEqual({
      feedUrl: "https://a.example/feed",
      status: "rate-limited",
    });
  });

  it("succeeds when the retry of a rate-limited feed goes through", async () => {
    let calls = 0;
    const outcomes = await runOpmlImport({
      entries: [entries[0] as OpmlImportEntry],
      sleep: async () => undefined,
      subscribe: async (item) => {
        calls += 1;
        if (calls === 1) throw new SubscriptionError("rate_limited", "busy");
        return added(item.feedUrl);
      },
    });

    expect(outcomes[0]).toMatchObject({ status: "added" });
  });

  it("never runs two feeds from the same origin at the same time", async () => {
    let sameOriginInFlight = 0;
    let peakSameOrigin = 0;

    await runOpmlImport({
      concurrency: 4,
      entries: [
        { feedUrl: "https://same.example/one", categoryId: null },
        { feedUrl: "https://same.example/two", categoryId: null },
        { feedUrl: "https://same.example/three", categoryId: null },
      ],
      subscribe: async (item) => {
        sameOriginInFlight += 1;
        peakSameOrigin = Math.max(peakSameOrigin, sameOriginInFlight);
        await new Promise((resolve) => setTimeout(resolve, 1));
        sameOriginInFlight -= 1;
        return added(item.feedUrl);
      },
    });

    expect(peakSameOrigin).toBe(1);
  });

  it("never exceeds the requested concurrency across origins", async () => {
    let inFlight = 0;
    let peak = 0;

    await runOpmlImport({
      concurrency: 2,
      entries: Array.from({ length: 6 }, (_unused, index) => ({
        feedUrl: `https://host-${index}.example/feed`,
        categoryId: null,
      })),
      subscribe: async (item) => {
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 1));
        inFlight -= 1;
        return added(item.feedUrl);
      },
    });

    expect(peak).toBe(2);
  });
});
