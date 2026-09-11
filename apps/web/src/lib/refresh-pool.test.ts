import { describe, expect, it } from "vitest";

import { runPool } from "./refresh-pool";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

const tick = () => new Promise((settle) => setTimeout(settle, 0));

describe("runPool", () => {
  it("never has more than the concurrency in flight", async () => {
    let inFlight = 0;
    let peak = 0;
    await runPool([1, 2, 3, 4, 5, 6, 7], {
      concurrency: 3,
      worker: async (value) => {
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        await tick();
        inFlight -= 1;
        return value;
      },
    });

    expect(peak).toBe(3);
  });

  it("does not hold the others behind a slow item", async () => {
    const slow = deferred<string>();
    const finished: string[] = [];
    const run = runPool(["slow", "b", "c", "d", "e"], {
      concurrency: 2,
      worker: (item) =>
        item === "slow" ? slow.promise : Promise.resolve(item),
      onResult: (result) => finished.push(result),
    });

    await tick();
    expect(finished).toEqual(["b", "c", "d", "e"]);

    slow.resolve("slow");
    await expect(run).resolves.toEqual({
      results: ["b", "c", "d", "e", "slow"],
      skipped: [],
    });
  });

  it("stops starting work once told to, and hands back what it skipped", async () => {
    let allowed = 2;
    const result = await runPool(["a", "b", "c", "d"], {
      concurrency: 1,
      shouldContinue: () => allowed-- > 0,
      worker: async (item) => item,
    });

    expect(result).toEqual({ results: ["a", "b"], skipped: ["c", "d"] });
  });

  it("finishes at once with nothing to do", async () => {
    await expect(
      runPool([], { concurrency: 4, worker: async () => "never" }),
    ).resolves.toEqual({ results: [], skipped: [] });
  });
});
