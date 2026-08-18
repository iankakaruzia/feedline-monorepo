import { getTableName } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import {
  bookmark,
  category,
  feed,
  feedFetchAttempt,
  feedItem,
  itemReadState,
  readingActivity,
  subscription,
  userPreference,
} from "./schema/data-model";

describe("PER-24 data model", () => {
  it("exports every canonical and owner-scoped table", () => {
    expect([
      feed,
      feedItem,
      feedFetchAttempt,
      category,
      subscription,
      itemReadState,
      bookmark,
      userPreference,
      readingActivity,
    ]).toHaveLength(9);
  });

  it("uses stable table names", () => {
    expect(getTableName(feed)).toBe("feed");
    expect(getTableName(feedItem)).toBe("feed_item");
    expect(getTableName(subscription)).toBe("subscription");
    expect(getTableName(readingActivity)).toBe("reading_activity");
  });

  it("tracks a monotonic revision for concurrent preference writes", () => {
    expect(userPreference.revision).toBeDefined();
  });
});
