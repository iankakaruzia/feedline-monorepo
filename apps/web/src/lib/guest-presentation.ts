type PresentationSession = {
  id: string;
  isAnonymous?: boolean | null;
  name?: string | null;
};

export function getGuestPresentation(session: PresentationSession) {
  const isGuest = session.isAnonymous === true;

  return {
    isGuest,
    label: isGuest ? "Guest" : session.name?.trim() || "Account",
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

export function getGuestSubscriptionsStatus({
  isError,
  isPending,
  subscriptionCount,
}: {
  isError: boolean;
  isPending: boolean;
  subscriptionCount: number | undefined;
}) {
  if (isPending) {
    return {
      ariaLive: "polite" as const,
      kind: "loading" as const,
      message: "Loading curated feeds…",
      role: "status" as const,
    };
  }

  if (isError) {
    return {
      kind: "error" as const,
      message: "Unable to load curated feeds. Try again.",
      role: "alert" as const,
    };
  }

  if (subscriptionCount === 0) {
    return {
      kind: "empty" as const,
      message:
        "No curated feeds are available right now. Create an account to add your own feeds.",
    };
  }

  return { kind: "ready" as const };
}
