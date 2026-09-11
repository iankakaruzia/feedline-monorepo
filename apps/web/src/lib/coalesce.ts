/**
 * Wraps `task` so it never overlaps itself. A request made while a run is in
 * flight is remembered, and however many arrive, they cost one more run once
 * the current one settles.
 */
export function coalesce(task: () => Promise<unknown>) {
  let running: Promise<void> | null = null;
  let requestedAgain = false;

  return function request(): Promise<void> {
    if (running) {
      requestedAgain = true;
      return running;
    }
    running = (async () => {
      try {
        do {
          requestedAgain = false;
          await task();
        } while (requestedAgain);
      } finally {
        running = null;
      }
    })();
    return running;
  };
}
