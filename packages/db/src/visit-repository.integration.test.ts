import { randomUUID } from "node:crypto";

import { inArray } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";

import { createDb } from ".";
import { user } from "./schema";
import { createVisitRepository, VISIT_GAP_MS } from "./visit-repository";

const db = createDb();
const repository = createVisitRepository(db);

const now = new Date("2026-09-08T18:00:00.000Z");
const owners: string[] = [];

function minutesBefore(minutes: number) {
  return new Date(now.getTime() - minutes * 60 * 1000);
}

async function createOwner() {
  const ownerId = `per50-visit-${randomUUID()}`;
  owners.push(ownerId);
  await db.insert(user).values({
    id: ownerId,
    name: "PER-50 reader",
    email: `${ownerId}@example.test`,
    emailVerified: true,
  });
  return ownerId;
}

afterEach(async () => {
  if (owners.length > 0) {
    await db.delete(user).where(inArray(user.id, owners));
  }
  owners.length = 0;
});

describe("reader visits", () => {
  it("records a first visit with nothing behind it", async () => {
    const ownerId = await createOwner();

    await repository.touchVisit(ownerId, now);

    await expect(repository.readVisit(ownerId)).resolves.toEqual({
      lastActiveAt: now,
      previousVisitEndedAt: null,
    });
  });

  // A reload, a second tab, or navigating between destinations all land here.
  // If any of them rolled the visit over, the digest window would collapse to
  // nothing the moment the reader touched anything.
  it("writes nothing for activity inside the throttle", async () => {
    const ownerId = await createOwner();
    const arrival = minutesBefore(2);
    await repository.touchVisit(ownerId, arrival);

    await repository.touchVisit(ownerId, now);

    await expect(repository.readVisit(ownerId)).resolves.toEqual({
      lastActiveAt: arrival,
      previousVisitEndedAt: null,
    });
  });

  it("keeps the same visit across a long reading session", async () => {
    const ownerId = await createOwner();
    await repository.touchVisit(ownerId, minutesBefore(240));
    await repository.touchVisit(ownerId, minutesBefore(180));
    await repository.touchVisit(ownerId, minutesBefore(30));

    await repository.touchVisit(ownerId, now);

    await expect(repository.readVisit(ownerId)).resolves.toEqual({
      lastActiveAt: now,
      previousVisitEndedAt: null,
    });
  });

  it("remembers when the previous visit ended once the gap opens", async () => {
    const ownerId = await createOwner();
    const leftAt = new Date(now.getTime() - VISIT_GAP_MS - 60 * 1000);
    await repository.touchVisit(ownerId, minutesBefore(600));
    await repository.touchVisit(ownerId, leftAt);

    await repository.touchVisit(ownerId, now);

    await expect(repository.readVisit(ownerId)).resolves.toEqual({
      lastActiveAt: now,
      previousVisitEndedAt: leftAt,
    });
  });

  // The digest describes the window the reader arrived to, so the marker has
  // to survive everything they do once they are here.
  it("holds the marker still for the rest of the visit it opened", async () => {
    const ownerId = await createOwner();
    const leftAt = minutesBefore(19 * 60);
    await repository.touchVisit(ownerId, minutesBefore(20 * 60));
    await repository.touchVisit(ownerId, leftAt);
    await repository.touchVisit(ownerId, minutesBefore(3 * 60));

    await repository.touchVisit(ownerId, now);

    await expect(repository.readVisit(ownerId)).resolves.toEqual({
      lastActiveAt: now,
      previousVisitEndedAt: leftAt,
    });
  });

  it("keeps one reader's visits out of another's", async () => {
    const reader = await createOwner();
    const other = await createOwner();
    await repository.touchVisit(reader, minutesBefore(600));

    await repository.touchVisit(reader, now);

    await expect(repository.readVisit(other)).resolves.toBeNull();
  });

  it("has nothing to report for a reader who has never been here", async () => {
    const ownerId = await createOwner();

    await expect(repository.readVisit(ownerId)).resolves.toBeNull();
  });
});
