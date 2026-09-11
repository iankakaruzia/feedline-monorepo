const STALE_AFTER_MS = 30 * 24 * 60 * 60 * 1000;

export type StoredFeedHealth = "active" | "stale" | "error";

export function deriveFeedHealth(input: {
  storedHealth: StoredFeedHealth;
  lastSuccessfulFetchAt: Date | null;
  now?: Date;
}): StoredFeedHealth {
  if (input.storedHealth === "error") return "error";
  if (!input.lastSuccessfulFetchAt) return input.storedHealth;
  const now = input.now ?? new Date();
  return now.getTime() - input.lastSuccessfulFetchAt.getTime() >= STALE_AFTER_MS
    ? "stale"
    : "active";
}
