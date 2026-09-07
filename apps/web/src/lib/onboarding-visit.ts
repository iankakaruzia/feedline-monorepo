/**
 * Remembers that onboarding was already offered in this browser session.
 *
 * The server flag is what makes a skip stick across visits, but it cannot be
 * the only guard: if recording it fails, or its cached snapshot is a moment
 * behind, the dashboard would send the reader straight back to onboarding they
 * just left. Offering it at most once per session makes that loop impossible,
 * and costs nothing when everything works — the server flag has already taken
 * over by the reader's next visit.
 *
 * Keyed by owner so signing out and into another account starts fresh, and
 * backed by memory when storage is unavailable, exactly as the guest conversion
 * prompt does.
 */
const STORAGE_KEY_PREFIX = "feedline:onboarding-offered:v1:";

const fallbackOwners = new Set<string>();

function storageKey(ownerId: string): string {
  return `${STORAGE_KEY_PREFIX}${ownerId}`;
}

function resolveStorage(
  storage?: Pick<Storage, "getItem" | "setItem">,
): Pick<Storage, "getItem" | "setItem"> | undefined {
  if (storage) return storage;
  try {
    return globalThis.sessionStorage;
  } catch {
    return undefined;
  }
}

export function wasOnboardingOffered(
  ownerId: string,
  storage?: Pick<Storage, "getItem" | "setItem">,
): boolean {
  if (fallbackOwners.has(ownerId)) return true;

  const resolved = resolveStorage(storage);
  if (!resolved) return false;

  try {
    return resolved.getItem(storageKey(ownerId)) !== null;
  } catch {
    return false;
  }
}

export function markOnboardingOffered(
  ownerId: string,
  storage?: Pick<Storage, "getItem" | "setItem">,
): void {
  fallbackOwners.add(ownerId);

  const resolved = resolveStorage(storage);
  if (!resolved) return;

  try {
    resolved.setItem(storageKey(ownerId), "1");
  } catch {
    // The in-memory record above already prevents the loop for this page.
  }
}
