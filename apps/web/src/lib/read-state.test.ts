import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  recordIndividualReadSuccessIntent,
  updateReadStateData,
} from "./read-state";

const page = {
  items: [
    { id: "item-a", isRead: false },
    { id: "item-b", isRead: true },
  ],
  unreadCount: 1,
  itemCount: 2,
};

describe("updateReadStateData", () => {
  it("updates a loaded item and its exact unread count", () => {
    expect(
      updateReadStateData(
        { pages: [page], pageParams: [undefined] },
        "item-a",
        true,
      ),
    ).toEqual({
      pages: [
        {
          ...page,
          items: [
            { id: "item-a", isRead: true },
            { id: "item-b", isRead: true },
          ],
          unreadCount: 0,
        },
      ],
      pageParams: [undefined],
    });
  });

  it("does not change counts for an unknown item or a repeated state", () => {
    const data = { pages: [page], pageParams: [undefined] };
    expect(updateReadStateData(data, "missing", true)).toEqual(data);
    expect(updateReadStateData(data, "item-b", true)).toEqual(data);
  });
});

describe("recordIndividualReadSuccessIntent", () => {
  it("emits one conversion event when an item is marked read", () => {
    const record = vi.fn();
    recordIndividualReadSuccessIntent(true, record);
    expect(record).toHaveBeenCalledTimes(1);
  });

  it("emits nothing when an item is marked unread", () => {
    const record = vi.fn();
    recordIndividualReadSuccessIntent(false, record);
    expect(record).not.toHaveBeenCalled();
  });

  it("leaves bulk mark-all success unwired", () => {
    const source = readFileSync(
      resolve(import.meta.dirname, "../components/feed-item-list.tsx"),
      "utf8",
    );
    const markAllBlock = source.slice(
      source.indexOf("markAllMutation"),
      source.indexOf("const markAllAsRead"),
    );
    expect(markAllBlock).not.toContain("recordIndividualReadSuccessIntent");
    expect(markAllBlock).not.toContain("recordArticleRead");
  });
});
