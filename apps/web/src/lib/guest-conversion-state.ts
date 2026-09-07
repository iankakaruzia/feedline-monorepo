export type GuestConversionMilestone =
  | "article-read"
  | "bookmark-saved"
  | "layout-change";

export type GuestConversionStore = {
  record(ownerId: string, milestone: GuestConversionMilestone): void;
  dismiss(ownerId: string): void;
  shouldShow(ownerId: string): boolean;
};

type StoredState = {
  milestoneRecorded: boolean;
  dismissed: boolean;
};

const STORAGE_KEY_PREFIX = "feedline:guest-conversion:v1:";

const defaultState = (): StoredState => ({
  milestoneRecorded: false,
  dismissed: false,
});

const fallbackState = new Map<string, StoredState>();
const fallbackOwners = new Set<string>();

// Dismissing removes the prompt and its own controls, so focus lands on the
// nearest equivalent action that outlives the prompt, ordered by usefulness.
export const GUEST_PROMPT_DISMISS_FOCUS_SELECTORS = [
  "[data-guest-create-account]",
  "[data-app-shell-heading]",
] as const;

type GuestPromptFocusTarget = {
  isConnected: boolean;
  focus(): void;
};

export function restoreFocusAfterGuestPromptDismiss(root: {
  querySelector(selectors: string): GuestPromptFocusTarget | null;
}): string | null {
  for (const selector of GUEST_PROMPT_DISMISS_FOCUS_SELECTORS) {
    const target = root.querySelector(selector);
    if (target?.isConnected) {
      target.focus();
      return selector;
    }
  }
  return null;
}

export function shouldShowGuestConversionPrompt({
  isGuest,
  ownerId,
  visibleOwnerId,
}: {
  isGuest: boolean;
  ownerId: string | undefined;
  visibleOwnerId: string | null;
}): boolean {
  return isGuest && Boolean(ownerId) && visibleOwnerId === ownerId;
}

function storageKey(ownerId: string): string {
  return `${STORAGE_KEY_PREFIX}${ownerId}`;
}

function parseState(raw: string | null): StoredState {
  if (!raw) {
    return defaultState();
  }

  try {
    const parsed = JSON.parse(raw) as Partial<StoredState>;
    return {
      milestoneRecorded: Boolean(parsed.milestoneRecorded),
      dismissed: Boolean(parsed.dismissed),
    };
  } catch {
    return defaultState();
  }
}

function resolveStorage(
  storage?: Pick<Storage, "getItem" | "setItem">,
): Pick<Storage, "getItem" | "setItem"> | undefined {
  if (storage) {
    return storage;
  }

  try {
    return globalThis.sessionStorage;
  } catch {
    return undefined;
  }
}

function readState(
  ownerId: string,
  storage: Pick<Storage, "getItem" | "setItem"> | undefined,
): StoredState {
  if (fallbackOwners.has(ownerId)) {
    return fallbackState.get(ownerId) ?? defaultState();
  }

  if (!storage) {
    return fallbackState.get(ownerId) ?? defaultState();
  }

  try {
    const state = parseState(storage.getItem(storageKey(ownerId)));
    fallbackState.set(ownerId, state);
    return state;
  } catch {
    fallbackOwners.add(ownerId);
    return fallbackState.get(ownerId) ?? defaultState();
  }
}

function writeState(
  ownerId: string,
  state: StoredState,
  storage: Pick<Storage, "getItem" | "setItem"> | undefined,
): void {
  fallbackState.set(ownerId, state);

  if (fallbackOwners.has(ownerId)) {
    return;
  }

  if (!storage) {
    fallbackOwners.add(ownerId);
    return;
  }

  try {
    storage.setItem(storageKey(ownerId), JSON.stringify(state));
  } catch {
    fallbackOwners.add(ownerId);
  }
}

export function createGuestConversionStore(
  storage?: Pick<Storage, "getItem" | "setItem">,
): GuestConversionStore {
  const resolvedStorage = resolveStorage(storage);

  return {
    record(ownerId, _milestone) {
      const state = readState(ownerId, resolvedStorage);
      if (state.dismissed) {
        return;
      }

      writeState(
        ownerId,
        { ...state, milestoneRecorded: true },
        resolvedStorage,
      );
    },

    dismiss(ownerId) {
      const state = readState(ownerId, resolvedStorage);
      writeState(ownerId, { ...state, dismissed: true }, resolvedStorage);
    },

    shouldShow(ownerId) {
      const state = readState(ownerId, resolvedStorage);
      return state.milestoneRecorded && !state.dismissed;
    },
  };
}
