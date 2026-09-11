import { describe, expect, it } from "vitest";

import { coalesce } from "./coalesce";

describe("coalesce", () => {
  it("folds requests made while a run is in flight into one follow-up", async () => {
    let runs = 0;
    let release!: () => void;
    const request = coalesce(async () => {
      runs += 1;
      if (runs === 1) {
        await new Promise<void>((settle) => {
          release = settle;
        });
      }
    });

    const first = request();
    void request();
    void request();
    const last = request();
    release();
    await Promise.all([first, last]);

    expect(runs).toBe(2);
  });

  it("runs again for a request made after the last one settled", async () => {
    let runs = 0;
    const request = coalesce(async () => {
      runs += 1;
    });

    await request();
    await request();

    expect(runs).toBe(2);
  });
});
