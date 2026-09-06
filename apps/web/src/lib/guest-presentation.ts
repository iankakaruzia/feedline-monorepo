type PresentationSession = {
  id: string;
  isAnonymous?: boolean | null;
  name?: string | null;
};

export function getGuestPresentation(session: PresentationSession) {
  const isGuest = session.isAnonymous === true;

  return {
    isGuest,
    label: isGuest ? "Guest" : (session.name ?? ""),
  };
}

export function getGuestHealthStatus({
  isError,
  isPending,
}: {
  isError: boolean;
  isPending: boolean;
}) {
  if (isPending) {
    return {
      ariaLive: "polite" as const,
      kind: "loading" as const,
      message: "Loading feed health…",
      role: "status" as const,
    };
  }

  if (isError) {
    return {
      actionLabel: "Try again",
      kind: "error" as const,
      message: "Unable to load feed health.",
      role: "alert" as const,
    };
  }

  return { kind: "ready" as const };
}
