import { useRouteContext } from "@tanstack/react-router";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { createGuestConversionStore } from "@/lib/guest-conversion-state";

type GuestConversionContextValue = {
  recordArticleRead(): void;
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
  const [isPromptVisible, setIsPromptVisible] = useState(false);

  useEffect(() => {
    setIsPromptVisible(isGuest && ownerId ? store.shouldShow(ownerId) : false);
  }, [isGuest, ownerId, store]);

  const recordArticleRead = useCallback(() => {
    if (!isGuest || !ownerId) return;
    store.record(ownerId, "article-read");
    setIsPromptVisible(store.shouldShow(ownerId));
  }, [isGuest, ownerId, store]);

  const recordLayoutChange = useCallback(() => {
    if (!isGuest || !ownerId) return;
    store.record(ownerId, "layout-change");
    setIsPromptVisible(store.shouldShow(ownerId));
  }, [isGuest, ownerId, store]);

  const dismissPrompt = useCallback(() => {
    if (!isGuest || !ownerId) return;
    store.dismiss(ownerId);
    setIsPromptVisible(false);
  }, [isGuest, ownerId, store]);

  const value = useMemo(
    () => ({
      dismissPrompt,
      isPromptVisible,
      recordArticleRead,
      recordLayoutChange,
    }),
    [dismissPrompt, isPromptVisible, recordArticleRead, recordLayoutChange],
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
