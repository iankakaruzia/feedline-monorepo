import { beforeEach, describe, expect, it, vi } from "vitest";

const { countSubscriptions, listDigestCandidates, readVisit } = vi.hoisted(
  () => ({
    countSubscriptions: vi.fn(),
    listDigestCandidates: vi.fn(),
    readVisit: vi.fn(),
  }),
);

vi.mock("@feedline-monorepo/db", () => ({
  digestRepository: { countSubscriptions, listDigestCandidates },
  visitRepository: { readVisit },
}));

import { digestRouter } from "./digest";

function callerFor(ownerId: string, isGuest: boolean) {
  return digestRouter.createCaller({
    auth: null,
    authorization: { ownerId, isGuest },
    session: {} as never,
    feedFetchGateway: undefined,
    refreshFeeds: undefined,
  });
}

const reader = callerFor("owner-a", false);
const guest = callerFor("guest-a", true);

let nextId = 0;

function candidate(
  feedId: string,
  categoryId: string | null,
  minutesAgo: number,
) {
  nextId += 1;
  const publishedAt = new Date(Date.now() - minutesAgo * 60 * 1000);
  return {
    id: `item-${nextId}`,
    feedId,
    categoryId,
    title: "An article",
    summary: null,
    itemUrl: "https://example.test/article",
    publishedAt,
    receivedAt: publishedAt,
    sourceTitle: "Frontend Weekly",
    iconUrl: null,
    hasContent: true,
    isRead: false,
    isBookmarked: false,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  countSubscriptions.mockResolvedValue(0);
  listDigestCandidates.mockResolvedValue({ candidates: [], totals: [] });
  readVisit.mockResolvedValue(null);
});

describe("digest window", () => {
  it("measures a registered reader from their stored marker", async () => {
    const previousVisitEndedAt = new Date(Date.now() - 9 * 60 * 60 * 1000);
    readVisit.mockResolvedValueOnce({
      lastActiveAt: new Date(),
      previousVisitEndedAt,
    });

    const digest = await reader.get();

    expect(readVisit).toHaveBeenCalledWith("owner-a");
    expect(digest.window).toMatchObject({
      start: previousVisitEndedAt,
      reason: "previous-visit",
    });
  });

  // A guest identity dies with the browser session, so there is never an
  // earlier visit to measure from and none is written for them.
  it("gives a guest the last day without reading or keeping a marker", async () => {
    const digest = await guest.get();

    expect(readVisit).not.toHaveBeenCalled();
    expect(digest.window.reason).toBe("guest");
    expect(digest.window.end.getTime() - digest.window.start.getTime()).toBe(
      24 * 60 * 60 * 1000,
    );
  });

  it("asks the database only for the window it resolved", async () => {
    await reader.get();

    expect(listDigestCandidates).toHaveBeenCalledWith({
      ownerId: "owner-a",
      since: expect.any(Date),
      perSourceCap: 2,
    });
  });
});

describe("digest sections", () => {
  it("orders sections by category position and files uncategorized last", async () => {
    listDigestCandidates.mockResolvedValueOnce({
      candidates: [
        candidate("feed-loose", null, 5),
        candidate("feed-devops", "devops", 10),
        candidate("feed-design", "design", 15),
      ],
      totals: [
        { categoryId: "devops", name: "DevOps", position: 1, newItemCount: 9 },
        { categoryId: null, name: null, position: null, newItemCount: 3 },
        { categoryId: "design", name: "Design", position: 0, newItemCount: 1 },
      ],
    });

    const digest = await reader.get();

    expect(digest.sections.map((section) => section.name)).toEqual([
      "Design",
      "DevOps",
      "Uncategorized",
    ]);
    expect(digest.newItemCount).toBe(13);
    expect(digest.categoryCount).toBe(3);
  });

  it("reports the total each section was drawn from, not what it shows", async () => {
    listDigestCandidates.mockResolvedValueOnce({
      candidates: [
        candidate("feed-a", "frontend", 5),
        candidate("feed-b", "frontend", 10),
      ],
      totals: [
        {
          categoryId: "frontend",
          name: "Frontend",
          position: 0,
          newItemCount: 31,
        },
      ],
    });

    const digest = await reader.get();

    expect(digest.sections[0]).toMatchObject({
      name: "Frontend",
      newItemCount: 31,
    });
    expect(digest.sections[0]?.items).toHaveLength(2);
  });

  it("drops a category whose articles all fell outside the selection", async () => {
    listDigestCandidates.mockResolvedValueOnce({
      candidates: [candidate("feed-a", "frontend", 5)],
      totals: [
        {
          categoryId: "frontend",
          name: "Frontend",
          position: 0,
          newItemCount: 1,
        },
        { categoryId: "design", name: "Design", position: 1, newItemCount: 0 },
      ],
    });

    const digest = await reader.get();

    expect(digest.sections.map((section) => section.name)).toEqual([
      "Frontend",
    ]);
  });
});

describe("an empty digest", () => {
  it("asks whether the reader follows anything only when nothing arrived", async () => {
    countSubscriptions.mockResolvedValueOnce(0);

    const digest = await reader.get();

    expect(digest.hasSubscriptions).toBe(false);
    expect(countSubscriptions).toHaveBeenCalledWith("owner-a");
  });

  it("does not ask when the window has articles in it", async () => {
    listDigestCandidates.mockResolvedValueOnce({
      candidates: [candidate("feed-a", null, 5)],
      totals: [
        { categoryId: null, name: null, position: null, newItemCount: 1 },
      ],
    });

    const digest = await reader.get();

    expect(digest.hasSubscriptions).toBe(true);
    expect(countSubscriptions).not.toHaveBeenCalled();
  });
});
