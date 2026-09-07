import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { db } from "@feedline-monorepo/db";
import {
  category,
  feed,
  subscription,
  user,
  userPreference,
} from "@feedline-monorepo/db/schema/index";
import { parseOpml } from "@feedline-monorepo/feed-ingestion";
import {
  createGateway,
  response,
} from "@feedline-monorepo/feed-ingestion/fetch-gateway.test-helpers";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import type { OpmlImportOutcome } from "../opml-import";
import { appRouter } from "./index";

const owners: string[] = [];
const run = randomUUID();

const rss = (title: string) =>
  `<?xml version="1.0"?><rss version="2.0"><channel><title>${title}</title><link>https://example.com/</link></channel></rss>`;

function feedUrl(name: string) {
  return `https://${name}.example/${run}/feed.xml`;
}

/**
 * `feed` rows are global and keyed by canonical URL, so a test must never
 * import a URL that real seed data also owns — the upsert would rewrite that
 * shared row's title with whatever this file's stub transport returned.
 * Every host is therefore rehomed under a per-run domain. The mapping is
 * injective, so which entries are duplicates of each other is preserved.
 */
function namespaceHosts(opml: string): string {
  return opml.replace(
    /(xmlurl|htmlurl)="https?:\/\/([^/"]+)/gi,
    (_match, attribute: string, host: string) =>
      `${attribute}="https://${host.replace(/[^a-zA-Z0-9]/g, "-")}.${run}.example`,
  );
}

// One transport stands in for every host. The dead ones are this file's own
// `dead.*` and the rehomed `example.com`, which is the sample file's
// intentional 404; everything else answers a small valid RSS document.
const isDeadHost = (hostname: string) =>
  hostname.startsWith("dead.") || hostname.startsWith("example-com.");

const gateway = createGateway(
  {
    request: async ({ url }) =>
      isDeadHost(url.hostname)
        ? response(404, "not found")
        : response(200, rss(`Feed for ${url.hostname}`), {
            "content-type": "application/rss+xml",
          }),
  },
  { maxResponseBytes: 4096, timeoutMs: 1000 },
);

async function createOwner() {
  const ownerId = `opml-router-${randomUUID()}`;
  owners.push(ownerId);
  await db.insert(user).values({
    id: ownerId,
    name: ownerId,
    email: `${ownerId}@example.test`,
    emailVerified: true,
  });
  await db.insert(userPreference).values({ ownerId });
  return ownerId;
}

function callerFor(ownerId: string) {
  return appRouter.createCaller({
    auth: null,
    authorization: { ownerId, isGuest: false },
    session: {} as never,
    feedFetchGateway: gateway,
    refreshFeeds: undefined,
  });
}

function opmlFor(entries: Array<[string, string | null]>) {
  const byCategory = new Map<string | null, string[]>();
  for (const [name, categoryName] of entries) {
    const outline = `<outline type="rss" text="${name}" xmlUrl="${feedUrl(name)}" />`;
    byCategory.set(categoryName, [
      ...(byCategory.get(categoryName) ?? []),
      outline,
    ]);
  }
  const body = [...byCategory]
    .map(([categoryName, outlines]) =>
      categoryName === null
        ? outlines.join("")
        : `<outline text="${categoryName}">${outlines.join("")}</outline>`,
    )
    .join("");
  return `<?xml version="1.0"?><opml version="2.0"><head><title>t</title></head><body>${body}</body></opml>`;
}

let ownerId = "";

beforeEach(async () => {
  ownerId = await createOwner();
});

afterAll(async () => {
  for (const id of owners) {
    await db.delete(user).where(eq(user.id, id));
  }
  await db.$client.end();
});

describe("opml import end to end", () => {
  it("imports a file, creates its categories, and reports the dead feed", async () => {
    const caller = callerFor(ownerId);
    const content = opmlFor([
      ["alpha", "Frontend"],
      ["beta", "Frontend"],
      ["gamma", "Design"],
      ["dead", null],
    ]);

    const preview = await caller.opml.preview({ content });
    expect(preview.summary).toMatchObject({
      totalEntries: 4,
      uniqueEntries: 4,
      alreadySubscribed: 0,
      duplicatesInFile: 0,
    });

    const result = await caller.opml.importChunk({
      entries: preview.groups.flatMap((group) =>
        group.entries.map((entry) => ({
          feedUrl: entry.feedUrl,
          categoryName: group.categoryName,
        })),
      ),
    });

    expect(
      result.outcomes.filter((outcome) => outcome.status === "added"),
    ).toHaveLength(3);
    expect(
      result.outcomes.find((outcome) => outcome.feedUrl === feedUrl("dead")),
    ).toMatchObject({ status: "failed", code: "not_found" });

    const categories = await db
      .select({ name: category.name, position: category.position })
      .from(category)
      .where(eq(category.ownerId, ownerId))
      .orderBy(asc(category.position));
    expect(categories).toEqual([
      { name: "Frontend", position: 0 },
      { name: "Design", position: 1 },
    ]);

    const saved = await db
      .select({
        canonicalUrl: feed.canonicalUrl,
        categoryId: subscription.categoryId,
      })
      .from(subscription)
      .innerJoin(feed, eq(subscription.feedId, feed.id))
      .where(eq(subscription.ownerId, ownerId));
    expect(saved).toHaveLength(3);
    // The uncategorized dead feed never made it, so every saved row is filed.
    expect(saved.every((row) => row.categoryId !== null)).toBe(true);
  });

  it("reports every entry as a duplicate when the same file is imported twice", async () => {
    const caller = callerFor(ownerId);
    const entries = [{ feedUrl: feedUrl("repeat"), categoryName: "Frontend" }];

    await caller.opml.importChunk({ entries });
    const second = await caller.opml.importChunk({ entries });

    expect(second.outcomes).toEqual([
      { feedUrl: feedUrl("repeat"), status: "duplicate" },
    ]);

    const rows = await db
      .select({ id: subscription.id })
      .from(subscription)
      .where(eq(subscription.ownerId, ownerId));
    expect(rows).toHaveLength(1);
  });

  it("flags an already-subscribed feed in a later preview", async () => {
    const caller = callerFor(ownerId);
    const content = opmlFor([["known", "Frontend"]]);

    await caller.opml.importChunk({
      entries: [{ feedUrl: feedUrl("known"), categoryName: "Frontend" }],
    });

    const preview = await caller.opml.preview({ content });
    expect(preview.summary.alreadySubscribed).toBe(1);
    expect(preview.groups[0]?.entries[0]?.status).toBe("already-subscribed");
  });

  // The acceptance criterion for PER-53, run against the file itself rather
  // than a hand-written stand-in. Only example.com is dead; every other host
  // serves a valid feed, so the counts here are the file's own shape.
  it("imports the supplied sample file as 19 feeds, 5 duplicates, and 1 dead feed", async () => {
    const caller = callerFor(ownerId);
    const content = namespaceHosts(
      readFileSync(
        new URL("../../../../data/sample-feeds.opml", import.meta.url),
        "utf8",
      ),
    );

    const preview = await caller.opml.preview({ content });
    expect(preview.summary).toMatchObject({
      totalEntries: 25,
      uniqueEntries: 20,
      alreadySubscribed: 0,
      duplicatesInFile: 5,
      invalidUrlCount: 0,
    });

    // Import every entry, duplicates included, so the persistence layer — not
    // the preview — is what has to recognize the repeats.
    const entries = preview.groups.flatMap((group) =>
      group.entries.map((entry) => ({
        feedUrl: entry.feedUrl,
        categoryName: group.categoryName,
      })),
    );
    const outcomes: OpmlImportOutcome[] = [];
    for (let index = 0; index < entries.length; index += 8) {
      const chunk = entries.slice(index, index + 8);
      const result = await caller.opml.importChunk({ entries: chunk });
      outcomes.push(...result.outcomes);
    }

    const byStatus = (status: string) =>
      outcomes.filter((outcome) => outcome.status === status);
    expect(byStatus("added")).toHaveLength(19);
    expect(byStatus("duplicate")).toHaveLength(5);
    expect(byStatus("failed")).toEqual([
      {
        feedUrl: `https://example-com.${run}.example/this-feed-does-not-exist.xml`,
        status: "failed",
        code: "not_found",
        message: "The feed URL could not be found.",
      },
    ]);

    const rows = await db
      .select({ id: subscription.id })
      .from(subscription)
      .where(eq(subscription.ownerId, ownerId));
    expect(rows).toHaveLength(19);

    const categories = await db
      .select({ name: category.name })
      .from(category)
      .where(eq(category.ownerId, ownerId))
      .orderBy(asc(category.position));
    expect(categories.map((row) => row.name)).toEqual([
      "Frontend",
      "Design",
      "Backend & DevOps",
      "General Tech",
      "AI & ML",
      "Subcategory",
    ]);
  });

  it("does not create a second category when a re-import names the same one", async () => {
    const caller = callerFor(ownerId);

    await caller.opml.importChunk({
      entries: [{ feedUrl: feedUrl("one"), categoryName: "Frontend" }],
    });
    await caller.opml.importChunk({
      entries: [{ feedUrl: feedUrl("two"), categoryName: "frontend" }],
    });

    const categories = await db
      .select({ id: category.id })
      .from(category)
      .where(eq(category.ownerId, ownerId));
    expect(categories).toHaveLength(1);
  });
});

describe("opml export end to end", () => {
  async function importAll(
    caller: ReturnType<typeof callerFor>,
    content: string,
  ) {
    const preview = await caller.opml.preview({ content });
    return caller.opml.importChunk({
      entries: preview.groups.flatMap((group) =>
        group.entries.map((entry) => ({
          feedUrl: entry.feedUrl,
          categoryName: group.categoryName,
        })),
      ),
    });
  }

  it("re-imports its own export as nothing but duplicates", async () => {
    const caller = callerFor(ownerId);
    await importAll(
      caller,
      opmlFor([
        ["alpha", "Frontend"],
        ["beta", "Frontend"],
        ["gamma", "Design"],
        ["delta", null],
      ]),
    );

    const exported = await caller.opml.export();
    expect(exported.feedCount).toBe(4);
    expect(exported.categoryCount).toBe(2);

    const second = await importAll(caller, exported.content);

    expect(second.outcomes).toHaveLength(4);
    expect(
      second.outcomes.every((outcome) => outcome.status === "duplicate"),
    ).toBe(true);

    const rows = await db
      .select({ id: subscription.id })
      .from(subscription)
      .where(eq(subscription.ownerId, ownerId));
    expect(rows).toHaveLength(4);

    const categories = await db
      .select({ name: category.name })
      .from(category)
      .where(eq(category.ownerId, ownerId))
      .orderBy(asc(category.position));
    expect(categories).toEqual([{ name: "Frontend" }, { name: "Design" }]);
  });

  it("writes categories in the owner's order with uncategorized feeds last", async () => {
    const caller = callerFor(ownerId);
    await importAll(
      caller,
      opmlFor([
        ["loose", null],
        ["one", "Frontend"],
        ["two", "Design"],
      ]),
    );

    const exported = await caller.opml.export();

    expect(
      parseOpml(exported.content).entries.map((entry) => entry.categoryName),
    ).toEqual(["Frontend", "Design", null]);
  });

  it("carries the title the owner gave a feed rather than the publisher's", async () => {
    const caller = callerFor(ownerId);
    await importAll(caller, opmlFor([["renamed", "Frontend"]]));
    const [saved] = await db
      .select({ id: subscription.id })
      .from(subscription)
      .where(eq(subscription.ownerId, ownerId));
    if (!saved) throw new Error("Expected a subscription");
    await caller.ingestion.updateSubscription({
      subscriptionId: saved.id,
      customTitle: "My name for it",
    });

    const exported = await caller.opml.export();

    expect(parseOpml(exported.content).entries[0]?.title).toBe(
      "My name for it",
    );
  });

  it("never exports another owner's subscriptions", async () => {
    const otherOwner = await createOwner();
    await importAll(callerFor(otherOwner), opmlFor([["theirs", "Frontend"]]));
    await importAll(callerFor(ownerId), opmlFor([["mine", "Frontend"]]));

    const exported = await callerFor(ownerId).opml.export();

    expect(
      parseOpml(exported.content).entries.map((entry) => entry.canonicalUrl),
    ).toEqual([feedUrl("mine")]);
  });

  it("exports a valid, empty subscription list for a new account", async () => {
    const exported = await callerFor(ownerId).opml.export();

    expect(exported.feedCount).toBe(0);
    expect(parseOpml(exported.content).entries).toEqual([]);
  });
});
