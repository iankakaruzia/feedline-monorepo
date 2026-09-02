import { env } from "@feedline-monorepo/env/web";

import { getServerUrl } from "../utils/server-url";

type GuestSessionFailure = {
  ok: false;
  message: string;
};

export async function startGuestSession(): Promise<true | GuestSessionFailure> {
  try {
    const response = await fetch(
      `${getServerUrl(env.VITE_SERVER_URL)}/api/guest`,
      {
        method: "POST",
        credentials: "include",
      },
    );

    if (response.ok) return true;

    const body = (await response.json().catch(() => null)) as {
      message?: unknown;
    } | null;
    return {
      ok: false,
      message:
        typeof body?.message === "string"
          ? body.message
          : "Unable to start guest mode. Try again.",
    };
  } catch {
    return {
      ok: false,
      message:
        "Guest mode is unavailable. Check your connection and try again.",
    };
  }
}
