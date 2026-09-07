import type { FetchFailureCode } from "./fetch-contract.js";

/** Cadence a reader is on until they choose otherwise. Mirrored by the
 * `user_preference.refresh_interval` column default. */
export const DEFAULT_REFRESH_INTERVAL_SECONDS = 1800;

const MAX_RETRY_DELAY_MS = 24 * 60 * 60 * 1000;
const BASE_RETRY_DELAY_MS = 60 * 1000;

export type RefreshFailureClass = "retryable" | "permanent";

export function getRefreshDemand(intervals: readonly number[]): number | null {
  const automatic = intervals.filter((interval) => interval > 0);
  return automatic.length === 0 ? null : Math.min(...automatic);
}

export function classifyFetchFailure(input: {
  code: FetchFailureCode;
  status?: number;
}): RefreshFailureClass {
  if (
    input.code === "not_found" ||
    input.code === "blocked_address" ||
    input.code === "invalid_url" ||
    input.code === "redirect_policy" ||
    input.code === "redirect_limit" ||
    input.code === "response_too_large"
  ) {
    return "permanent";
  }
  return "retryable";
}

export function calculateRetryAt(input: {
  now: Date;
  failureCount: number;
  retryAfterMs?: number;
  permanent?: boolean;
  random?: () => number;
}): Date {
  const retryAfter = Math.max(0, input.retryAfterMs ?? 0);
  const exponential = Math.min(
    MAX_RETRY_DELAY_MS,
    BASE_RETRY_DELAY_MS * 2 ** Math.max(0, input.failureCount - 1),
  );
  const random = input.random ?? Math.random;
  const jittered = exponential * (0.75 + random() * 0.5);
  const delay = input.permanent
    ? MAX_RETRY_DELAY_MS
    : Math.min(MAX_RETRY_DELAY_MS, Math.max(retryAfter, jittered));
  return new Date(input.now.getTime() + delay);
}
