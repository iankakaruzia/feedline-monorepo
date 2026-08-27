import { describe, expect, it } from "vitest";
import { updateReadStateData } from "./read-state";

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
