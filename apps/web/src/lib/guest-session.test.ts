import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@feedline-monorepo/env/web", () => ({
  env: { VITE_SERVER_URL: "http://localhost:3000" },
}));

import { startGuestSession } from "./guest-session";

describe("guest session client", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("starts a guest session with credentials and returns success", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ user: { id: "guest" } }), {
        status: 200,
      }),
    );

    await expect(startGuestSession()).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledWith("http://localhost:3000/api/guest", {
      method: "POST",
      credentials: "include",
    });
  });

  it("returns a safe error for a failed guest session request", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({ message: "Sign out before entering guest mode." }),
        {
          status: 409,
          headers: { "content-type": "application/json" },
        },
      ),
    );

    await expect(startGuestSession()).resolves.toEqual({
      ok: false,
      message: "Sign out before entering guest mode.",
    });
  });
});
