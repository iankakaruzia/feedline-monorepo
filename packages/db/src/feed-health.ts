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

export function failureMessage(
  errorCategory: string | null,
  permanent: boolean,
): { kind: "temporary" | "permanent"; message: string } | null {
  if (!errorCategory) return null;
  if (permanent) {
    return {
      kind: "permanent",
      message:
        errorCategory === "not_found"
          ? "This feed returned 404 Not Found and may no longer be available."
          : "This feed has a permanent access or policy failure.",
    };
  }
  const message =
    errorCategory === "timeout"
      ? "The feed timed out. It will be retried automatically."
      : errorCategory === "rate_limited"
        ? "The feed asked us to slow down. It will be retried automatically."
        : "The feed is temporarily unavailable. It will be retried automatically.";
  return { kind: "temporary", message };
}
