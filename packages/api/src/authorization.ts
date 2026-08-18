export type AuthorizationUser = {
  id: string;
  isAnonymous?: boolean | null;
};

export type AuthorizationSession = {
  user: AuthorizationUser;
};

export function getAuthorizationContext(
  session: AuthorizationSession | null | undefined,
) {
  if (!session) return null;

  return {
    ownerId: session.user.id,
    isGuest: session.user.isAnonymous === true,
  };
}

export function isSafeReturnPath(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !value.includes("\\") &&
    ![...value].some(
      (character) =>
        character.charCodeAt(0) < 0x20 || character.charCodeAt(0) === 0x7f,
    )
  );
}
