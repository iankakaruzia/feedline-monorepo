type SessionLike = {
  user: {
    isAnonymous?: boolean | null;
  };
};

export function stripPersistentCookieAttributes(setCookie: string) {
  return setCookie
    .replace(/;\s*(?:expires|max-age)=[^;]*/gi, "")
    .replace(/;\s*;/g, ";")
    .replace(/;\s*$/, "")
    .replace(/;\s+/g, "; ");
}

export function guestEntryDecision(
  session: SessionLike | null | undefined,
): "resume" | "reject-authenticated" | "create" {
  if (!session) return "create";
  return session.user.isAnonymous === true ? "resume" : "reject-authenticated";
}
