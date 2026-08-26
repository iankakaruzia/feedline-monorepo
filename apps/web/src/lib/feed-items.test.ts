import { describe, expect, it } from "vitest";
import {
  appendUniqueItems,
  formatFeedDate,
  getExcerpt,
  getSourceTitle,
} from "./feed-items";

describe("feed item presentation helpers", () => {
  it("deduplicates rows when a repeated page contains an existing item", () => {
    expect(
      appendUniqueItems([{ id: "a" }], [{ id: "a" }, { id: "b" }]),
    ).toEqual([{ id: "a" }, { id: "b" }]);
  });

  it("falls back to useful source and excerpt text", () => {
    expect(getSourceTitle(null, "Feed title")).toBe("Feed title");
    expect(getExcerpt("<p>Read <strong>this</strong>.</p>")).toBe("Read this.");
    expect(getExcerpt(null)).toBe("No excerpt available.");
  });

  it("formats a publication date with a relative label and full date", () => {
    const result = formatFeedDate(
      "2026-08-26T11:00:00.000Z",
      new Date("2026-08-26T12:00:00.000Z"),
      "en-US",
    );

    expect(result.relative).toBe("1 hr. ago");
    expect(result.full).toContain("2026");
  });
});
