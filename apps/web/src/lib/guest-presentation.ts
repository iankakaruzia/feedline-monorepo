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
