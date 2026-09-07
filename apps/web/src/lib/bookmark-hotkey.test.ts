import { describe, expect, it } from "vitest";

import {
  type BookmarkHotkeyEvent,
  shouldToggleBookmark,
} from "./bookmark-hotkey";

function event(overrides: Partial<BookmarkHotkeyEvent> = {}) {
  return {
    key: "s",
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    ...overrides,
  };
}

describe("the save shortcut", () => {
  it("fires on a bare s", () => {
    expect(shouldToggleBookmark(event())).toBe(true);
  });

  it("ignores any other key", () => {
    expect(shouldToggleBookmark(event({ key: "j" }))).toBe(false);
  });

  it.each(["altKey", "ctrlKey", "metaKey", "shiftKey"] as const)(
    "leaves %s combinations to the browser and to later shortcuts",
    (modifier) => {
      expect(shouldToggleBookmark(event({ [modifier]: true }))).toBe(false);
    },
  );

  it("does not interrupt an input method composing a character", () => {
    expect(shouldToggleBookmark(event({ isComposing: true }))).toBe(false);
  });

  it.each(["INPUT", "TEXTAREA", "SELECT"])(
    "types an ordinary s inside a %s",
    (tagName) => {
      expect(shouldToggleBookmark(event({ target: { tagName } }))).toBe(false);
    },
  );

  it("types an ordinary s inside rich text", () => {
    expect(
      shouldToggleBookmark(
        event({ target: { tagName: "DIV", isContentEditable: true } }),
      ),
    ).toBe(false);
  });

  it("still fires when the focus is on an ordinary element", () => {
    expect(shouldToggleBookmark(event({ target: { tagName: "BODY" } }))).toBe(
      true,
    );
  });

  it.each([null, undefined, "body"])(
    "treats the unusable target %s as not editable",
    (target) => {
      expect(shouldToggleBookmark(event({ target }))).toBe(true);
    },
  );
});
