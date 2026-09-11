/**
 * Runs `worker` over `items` with at most `concurrency` in flight, starting the
 * next item the moment any one finishes. Unlike awaiting fixed chunks, one slow
 * item holds one slot and nothing else.
 *
 * `shouldContinue` is asked before each item starts; once it answers false,
 * nothing more starts and the items never reached come back as `skipped`.
 * Results are in the order they finished.
 */
export async function runPool<T, R>(
  items: readonly T[],
  options: {
    concurrency: number;
    worker: (item: T) => Promise<R>;
    shouldContinue?: () => boolean;
    onResult?: (result: R, item: T) => void;
  },
): Promise<{ results: R[]; skipped: T[] }> {
  const results: R[] = [];
  let next = 0;
  let stopped = false;

  async function lane() {
    while (next < items.length && !stopped) {
      if (options.shouldContinue && !options.shouldContinue()) {
        stopped = true;
        return;
      }
      const item = items[next++] as T;
      const result = await options.worker(item);
      results.push(result);
      options.onResult?.(result, item);
    }
  }

  const lanes = Math.max(1, Math.min(options.concurrency, items.length));
  await Promise.all(Array.from({ length: lanes }, lane));
  return { results, skipped: items.slice(next) };
}
