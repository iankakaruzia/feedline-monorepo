import { useRouteContext } from "@tanstack/react-router";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  createGuestConversionStore,
  shouldShowGuestConversionPrompt,
} from "@/lib/guest-conversion-state";

type GuestConversionContextValue = {
  recordArticleRead(): void;
  recordBookmarkSaved(): void;
  recordLayoutChange(): void;
  dismissPrompt(): void;
  isPromptVisible: boolean;
};

const GuestConversionContext =
  createContext<GuestConversionContextValue | null>(null);

export function GuestConversionProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { session } = useRouteContext({ from: "/_auth" });
  const ownerId = session.data?.user.id;
  const isGuest = session.data?.user.isAnonymous === true;
  const [store] = useState(() => createGuestConversionStore());
  const [visibleOwnerId, setVisibleOwnerId] = useState<string | null>(null);
  const isPromptVisible = shouldShowGuestConversionPrompt({
    isGuest,
    ownerId,
    visibleOwnerId,
  });

  useEffect(() => {
    setVisibleOwnerId(
      isGuest && ownerId && store.shouldShow(ownerId) ? ownerId : null,
    );
  }, [isGuest, ownerId, store]);

  const recordArticleRead = useCallback(() => {
    if (!isGuest || !ownerId) return;
    store.record(ownerId, "article-read");
    setVisibleOwnerId(store.shouldShow(ownerId) ? ownerId : null);
  }, [isGuest, ownerId, store]);

  // Keeping something to read later is the moment an account starts to matter, so
  // it counts as engagement the same way finishing an article does.
  const recordBookmarkSaved = useCallback(() => {
    if (!isGuest || !ownerId) return;
    store.record(ownerId, "bookmark-saved");
    setVisibleOwnerId(store.shouldShow(ownerId) ? ownerId : null);
  }, [isGuest, ownerId, store]);

  const recordLayoutChange = useCallback(() => {
    if (!isGuest || !ownerId) return;
    store.record(ownerId, "layout-change");
    setVisibleOwnerId(store.shouldShow(ownerId) ? ownerId : null);
  }, [isGuest, ownerId, store]);

  const dismissPrompt = useCallback(() => {
    if (!isGuest || !ownerId) return;
    store.dismiss(ownerId);
    setVisibleOwnerId(null);
  }, [isGuest, ownerId, store]);

  const value = useMemo(
    () => ({
      dismissPrompt,
      isPromptVisible,
      recordArticleRead,
      recordBookmarkSaved,
      recordLayoutChange,
    }),
    [
      dismissPrompt,
      isPromptVisible,
      recordArticleRead,
      recordBookmarkSaved,
      recordLayoutChange,
    ],
  );

  return (
    <GuestConversionContext.Provider value={value}>
      {children}
    </GuestConversionContext.Provider>
  );
}

export function useGuestConversion(): GuestConversionContextValue {
  const context = useContext(GuestConversionContext);
  if (!context) {
    throw new Error(
      "useGuestConversion must be used within GuestConversionProvider",
    );
  }
  return context;
}
