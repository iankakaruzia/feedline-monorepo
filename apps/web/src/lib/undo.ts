export function scheduleUndoExpiration(until: Date, onExpire: () => void) {
  const delay = until.getTime() - Date.now();
  if (delay <= 0) {
    onExpire();
    return () => {};
  }

  const timeout = globalThis.setTimeout(onExpire, delay);
  return () => globalThis.clearTimeout(timeout);
}
