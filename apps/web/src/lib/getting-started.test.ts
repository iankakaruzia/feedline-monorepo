import { describe, expect, it } from "vitest";

import {
  checklistProgressLabel,
  dismissChecklist,
  getChecklistSteps,
  isChecklistComplete,
  isChecklistDismissed,
} from "./getting-started";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
}

const fresh = {
  feedCount: 6,
  categoryCount: 0,
  layout: "standard" as const,
};

describe("getting started checklist", () => {
  it("marks following feeds done once a reader has any", () => {
    const [feeds] = getChecklistSteps(fresh);
    expect(feeds?.done).toBe(true);
  });

  it("leaves categories and layout open for a reader who has not used them", () => {
    const steps = getChecklistSteps(fresh);
    expect(steps.filter((step) => step.done)).toHaveLength(1);
    expect(checklistProgressLabel(steps)).toBe("1 of 3 done");
  });

  it("ticks a step off as the reader does the thing", () => {
    const steps = getChecklistSteps({ ...fresh, categoryCount: 2 });
    expect(steps.find((step) => step.id === "categories")?.done).toBe(true);
  });

  it("counts a layout as chosen only once it differs from the default", () => {
    expect(
      getChecklistSteps(fresh).find((step) => step.id === "layout")?.done,
    ).toBe(false);
    expect(
      getChecklistSteps({ ...fresh, layout: "split" }).find(
        (step) => step.id === "layout",
      )?.done,
    ).toBe(true);
  });

  it("is complete only when every step is done", () => {
    expect(isChecklistComplete(getChecklistSteps(fresh))).toBe(false);
    expect(
      isChecklistComplete(
        getChecklistSteps({
          feedCount: 1,
          categoryCount: 1,
          layout: "compact",
        }),
      ),
    ).toBe(true);
  });

  it("gives every step a title, a reason, and an action", () => {
    for (const step of getChecklistSteps(fresh)) {
      expect(step.title.length).toBeGreaterThan(0);
      expect(step.description.length).toBeGreaterThan(0);
      expect(step.actionLabel.length).toBeGreaterThan(0);
    }
  });
});

describe("checklist dismissal", () => {
  it("is not dismissed until it is", () => {
    const storage = memoryStorage();
    expect(isChecklistDismissed("owner-a", storage)).toBe(false);
    dismissChecklist("owner-a", storage);
    expect(isChecklistDismissed("owner-a", storage)).toBe(true);
  });

  it("does not carry one reader's dismissal to another", () => {
    const storage = memoryStorage();
    dismissChecklist("owner-b", storage);
    expect(isChecklistDismissed("owner-c", storage)).toBe(false);
  });
});
