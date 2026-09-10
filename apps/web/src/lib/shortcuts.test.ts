import { describe, expect, it } from "vitest";

import {
  formatChord,
  PREFIX_TIMEOUT_MS,
  resolveShortcut,
  SHORTCUT_GROUPS,
  SHORTCUTS,
  type ShortcutEvent,
} from "./shortcuts";

const NOW = 1_000_000;

function event(overrides: Partial<ShortcutEvent> = {}): ShortcutEvent {
  return {
    key: "j",
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    ...overrides,
  };
}

/** Press a sequence of keys in order and report what the last one resolved to. */
function press(keys: Partial<ShortcutEvent>[], now = NOW) {
  let pending = null as ReturnType<typeof resolveShortcut>["pending"];
  let resolution = resolveShortcut(event(keys[0]), pending, now);
  pending = resolution.pending;
  for (const key of keys.slice(1)) {
    resolution = resolveShortcut(event(key), pending, now);
    pending = resolution.pending;
  }
  return resolution;
}

describe("the shortcut registry", () => {
  it("gives every shortcut a group the overlay knows how to render", () => {
    for (const shortcut of SHORTCUTS) {
      expect(SHORTCUT_GROUPS).toContain(shortcut.group);
    }
  });

  it("names each shortcut once", () => {
    const ids = SHORTCUTS.map((shortcut) => shortcut.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("gives every shortcut at least one way to press it and something to say", () => {
    for (const shortcut of SHORTCUTS) {
      expect(shortcut.sequences.length).toBeGreaterThan(0);
      expect(shortcut.description).not.toBe("");
    }
  });
});

describe("writing a chord for the machine reading it", () => {
  it("writes Mod as the key that machine actually has", () => {
    expect(formatChord("Mod", true)).toBe("⌘");
    expect(formatChord("Mod", false)).toBe("Ctrl");
  });

  it("leaves an ordinary key alone", () => {
    expect(formatChord("K", true)).toBe("K");
    expect(formatChord("?", false)).toBe("?");
  });
});

describe("single-key shortcuts", () => {
  it.each([
    ["j", "next-item"],
    ["k", "previous-item"],
    ["o", "open-item"],
    ["m", "toggle-read"],
    ["s", "toggle-bookmark"],
    ["/", "focus-search"],
  ] as const)("reads %s as %s", (key, id) => {
    expect(press([{ key }])).toMatchObject({ id, handled: true });
  });

  it("reads ? as the shortcut overlay, Shift and all", () => {
    expect(press([{ key: "?", shiftKey: true }])).toMatchObject({
      id: "open-help",
      handled: true,
    });
  });

  it("leaves an unclaimed key to the browser", () => {
    expect(press([{ key: "q" }])).toMatchObject({ id: null, handled: false });
  });

  it("leaves a shifted letter for whatever claims it later", () => {
    expect(press([{ key: "s", shiftKey: true }])).toMatchObject({ id: null });
  });

  it.each(["altKey", "ctrlKey", "metaKey"] as const)(
    "leaves %s combinations to the browser",
    (modifier) => {
      expect(press([{ key: "j", [modifier]: true }])).toMatchObject({
        id: null,
        handled: false,
      });
    },
  );

  it("does not interrupt an input method composing a character", () => {
    expect(press([{ key: "s", isComposing: true }])).toMatchObject({
      id: null,
      handled: false,
    });
  });
});

describe("the command palette chord", () => {
  it.each(["metaKey", "ctrlKey"] as const)("opens on %s and k", (modifier) => {
    expect(press([{ key: "k", [modifier]: true }])).toMatchObject({
      id: "open-palette",
      handled: true,
    });
  });

  it("opens on a capital K, which is what Shift produces", () => {
    expect(press([{ key: "K", metaKey: true, shiftKey: true }])).toMatchObject({
      id: "open-palette",
    });
  });

  it("opens from inside a text field, where an ordinary letter would not", () => {
    expect(
      press([{ key: "k", metaKey: true, target: { tagName: "INPUT" } }]),
    ).toMatchObject({ id: "open-palette" });
  });

  it("stays out of the way of Alt combinations", () => {
    expect(press([{ key: "k", metaKey: true, altKey: true }])).toMatchObject({
      id: null,
    });
  });
});

describe("typing", () => {
  it.each(["INPUT", "TEXTAREA", "SELECT"])(
    "types an ordinary character inside a %s",
    (tagName) => {
      expect(press([{ key: "j", target: { tagName } }])).toMatchObject({
        id: null,
        handled: false,
      });
    },
  );

  it("types an ordinary character inside rich text", () => {
    expect(
      press([
        { key: "/", target: { tagName: "DIV", isContentEditable: true } },
      ]),
    ).toMatchObject({ id: null, handled: false });
  });

  it("still fires when focus is on an ordinary element", () => {
    expect(press([{ key: "j", target: { tagName: "LI" } }])).toMatchObject({
      id: "next-item",
    });
  });

  it.each([null, undefined, "body"])(
    "treats the unusable target %s as not editable",
    (target) => {
      expect(press([{ key: "j", target }])).toMatchObject({ id: "next-item" });
    },
  );
});

describe("the g prefix", () => {
  it("claims g without doing anything yet", () => {
    const resolution = press([{ key: "g" }]);
    expect(resolution).toMatchObject({ id: null, handled: true });
    expect(resolution.pending).toMatchObject({ key: "g", startedAt: NOW });
  });

  it.each([
    ["h", "go-home"],
    ["s", "go-saved"],
    ["f", "go-feeds"],
  ] as const)("reads g then %s as %s", (key, id) => {
    expect(press([{ key: "g" }, { key }])).toMatchObject({ id, handled: true });
  });

  it("prefers the sequence over the single key that completes it", () => {
    // A bare `s` saves; `g s` goes to saved. The prefix decides which.
    expect(press([{ key: "s" }])).toMatchObject({ id: "toggle-bookmark" });
    expect(press([{ key: "g" }, { key: "s" }])).toMatchObject({
      id: "go-saved",
    });
  });

  it("forgets the prefix after a key that completes nothing", () => {
    const resolution = press([{ key: "g" }, { key: "q" }]);
    expect(resolution).toMatchObject({ id: null, handled: false });
    expect(resolution.pending).toBeNull();
  });

  it("does not treat the abandoned key as a shortcut of its own", () => {
    // `g` then `j` moves nowhere: the reader meant a destination, not the list.
    expect(press([{ key: "g" }, { key: "j" }])).toMatchObject({ id: null });
  });

  it("cancels on Escape without claiming the key a dialog also wants", () => {
    const resolution = press([{ key: "g" }, { key: "Escape" }]);
    expect(resolution).toMatchObject({ id: null, handled: false });
    expect(resolution.pending).toBeNull();
  });

  it("leaves Escape alone when no sequence is in flight", () => {
    const resolution = press([{ key: "Escape" }]);
    expect(resolution).toMatchObject({ id: null, handled: false });
    expect(resolution.pending).toBeNull();
  });

  it("drops the prefix when the reader moves into a text field", () => {
    const started = resolveShortcut(event({ key: "g" }), null, NOW);
    const typed = resolveShortcut(
      event({ key: "h", target: { tagName: "INPUT" } }),
      started.pending,
      NOW,
    );
    expect(typed).toMatchObject({ id: null, handled: false });
    expect(typed.pending).toBeNull();
  });

  it("keeps the prefix while an input method composes", () => {
    const started = resolveShortcut(event({ key: "g" }), null, NOW);
    const composing = resolveShortcut(
      event({ key: "h", isComposing: true }),
      started.pending,
      NOW,
    );
    expect(composing.pending).toMatchObject({ key: "g" });
  });

  it("still completes at the last moment before the timeout", () => {
    const started = resolveShortcut(event({ key: "g" }), null, NOW);
    const completed = resolveShortcut(
      event({ key: "h" }),
      started.pending,
      NOW + PREFIX_TIMEOUT_MS,
    );
    expect(completed).toMatchObject({ id: "go-home" });
  });

  it("has expired a moment later, and the key means itself again", () => {
    const started = resolveShortcut(event({ key: "g" }), null, NOW);
    const late = resolveShortcut(
      event({ key: "s" }),
      started.pending,
      NOW + PREFIX_TIMEOUT_MS + 1,
    );
    expect(late).toMatchObject({ id: "toggle-bookmark" });
  });
});
