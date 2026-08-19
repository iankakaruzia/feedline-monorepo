export type FetchLimits = {
  globalConcurrency: number;
  originConcurrency: number;
};

export type FetchLimiter = {
  tryAcquire(origin: string): (() => void) | null;
  tryAcquireGlobal(): (() => void) | null;
  tryAcquireOrigin(origin: string): (() => void) | null;
};

export function createFetchLimiter(limits: FetchLimits): FetchLimiter {
  let activeGlobal = 0;
  const activeByOrigin = new Map<string, number>();

  const tryAcquireGlobal = () => {
    if (activeGlobal >= limits.globalConcurrency) return null;
    activeGlobal += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      activeGlobal -= 1;
    };
  };

  const tryAcquireOrigin = (origin: string) => {
    const activeOrigin = activeByOrigin.get(origin) ?? 0;
    if (activeOrigin >= limits.originConcurrency) return null;
    activeByOrigin.set(origin, activeOrigin + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const remaining = (activeByOrigin.get(origin) ?? 1) - 1;
      if (remaining === 0) activeByOrigin.delete(origin);
      else activeByOrigin.set(origin, remaining);
    };
  };

  return {
    tryAcquireGlobal,
    tryAcquireOrigin,
    tryAcquire(origin) {
      const releaseGlobal = tryAcquireGlobal();
      if (!releaseGlobal) return null;
      const releaseOrigin = tryAcquireOrigin(origin);
      if (!releaseOrigin) {
        releaseGlobal();
        return null;
      }
      return () => {
        releaseOrigin();
        releaseGlobal();
      };
    },
  };
}
