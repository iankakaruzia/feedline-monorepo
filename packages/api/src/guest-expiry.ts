const GUEST_RETENTION_MS = 24 * 60 * 60 * 1000;

export function guestExpiryCutoff(now: Date) {
  return new Date(now.getTime() - GUEST_RETENTION_MS);
}
