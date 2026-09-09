import { describe, expect, it } from "vitest";

import { nextCursorIndex } from "./item-cursor";

describe("moving the cursor through a list", () => {
  it("moves down and up one row at a time", () => {
    expect(nextCursorIndex(1, 5, "next")).toBe(2);
    expect(nextCursorIndex(1, 5, "previous")).toBe(0);
  });

  it("starts at the top when nothing holds the cursor and the reader presses j", () => {
    expect(nextCursorIndex(-1, 5, "next")).toBe(0);
  });

  it("starts at the bottom when nothing holds the cursor and the reader presses k", () => {
    expect(nextCursorIndex(-1, 5, "previous")).toBe(4);
  });

  it("stops at the last row rather than wrapping to the first", () => {
    expect(nextCursorIndex(4, 5, "next")).toBeNull();
  });

  it("stops at the first row rather than wrapping to the last", () => {
    expect(nextCursorIndex(0, 5, "previous")).toBeNull();
  });

  it("goes nowhere in a list with nothing in it", () => {
    expect(nextCursorIndex(-1, 0, "next")).toBeNull();
    expect(nextCursorIndex(-1, 0, "previous")).toBeNull();
  });

  it("has nowhere to move within a list of one", () => {
    expect(nextCursorIndex(-1, 1, "next")).toBe(0);
    expect(nextCursorIndex(0, 1, "next")).toBeNull();
    expect(nextCursorIndex(0, 1, "previous")).toBeNull();
  });
});
