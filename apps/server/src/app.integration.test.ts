import { randomUUID } from "node:crypto";

import { db } from "@feedline-monorepo/db";
import { category } from "@feedline-monorepo/db/schema/data-model";
import { describe, expect, it } from "vitest";

import { app } from "./app";

describe("server health boundary", () => {
  it("responds OK on GET / without calling external publishers", async () => {
    const response = await app.request("/");

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("OK");
  });

  it("exposes the public tRPC healthCheck procedure", async () => {
    const response = await app.request("/trpc/healthCheck");

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({
      result: {
        data: "OK",
      },
    });
  });
});

function authRequest(path: string, init?: RequestInit) {
  return app.request(path, {
    ...init,
    headers: {
      origin: "http://localhost:3001",
      "content-type": "application/json",
      ...init?.headers,
    },
  });
}

function sessionCookie(response: Response) {
  const cookie = response.headers.get("set-cookie");
  expect(cookie).toBeTruthy();
  return cookie?.split(";", 1)[0];
}

type SessionResponse = {
  user: { email: string };
};

type ErrorResponse = {
  message: string;
};

describe("email/password authentication", () => {
  it("creates a persistent session, reads it, and invalidates it on sign-out", async () => {
    const email = `auth-${randomUUID()}@example.com`;
    const password = "correct horse battery staple";
    const signUpResponse = await authRequest("/api/auth/sign-up/email", {
      method: "POST",
      body: JSON.stringify({ name: "Test User", email, password }),
    });

    expect(signUpResponse.status).toBe(200);
    const cookie = sessionCookie(signUpResponse);

    const sessionResponse = await authRequest("/api/auth/get-session", {
      headers: { cookie: cookie ?? "" },
    });
    expect(sessionResponse.status).toBe(200);
    const sessionBody = (await sessionResponse.json()) as SessionResponse;
    expect(sessionBody.user.email).toBe(email);

    const signOutResponse = await authRequest("/api/auth/sign-out", {
      method: "POST",
      headers: { cookie: cookie ?? "" },
    });
    expect(signOutResponse.status).toBe(200);

    const expiredSessionResponse = await authRequest("/api/auth/get-session", {
      headers: { cookie: cookie ?? "" },
    });
    expect(await expiredSessionResponse.json()).toBeNull();
  });

  it("scopes private procedures to the session owner", async () => {
    const email = `private-${randomUUID()}@example.com`;
    const signUpResponse = await authRequest("/api/auth/sign-up/email", {
      method: "POST",
      body: JSON.stringify({
        name: "Private User",
        email,
        password: "correct horse battery staple",
      }),
    });
    const cookie = sessionCookie(signUpResponse);
    const signUpBody = (await signUpResponse.clone().json()) as {
      user: { id: string };
    };

    const privateResponse = await authRequest("/trpc/privateData", {
      headers: { cookie: cookie ?? "" },
    });

    expect(privateResponse.status).toBe(200);
    const privateBody = await privateResponse.json();
    expect(privateBody).toMatchObject({
      result: {
        data: {
          ownerId: signUpBody.user.id,
          isGuest: false,
        },
      },
    });
    expect(JSON.stringify(privateBody)).not.toContain(email);
  });

  it("rejects private procedures without a valid session", async () => {
    const response = await authRequest("/trpc/privateData");

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      error: {
        data: {
          code: "UNAUTHORIZED",
        },
      },
    });
  });

  it("rejects a signed-out session from private procedures", async () => {
    const email = `expired-private-${randomUUID()}@example.com`;
    const signUpResponse = await authRequest("/api/auth/sign-up/email", {
      method: "POST",
      body: JSON.stringify({
        name: "Expired Private User",
        email,
        password: "correct horse battery staple",
      }),
    });
    const cookie = sessionCookie(signUpResponse);

    await authRequest("/api/auth/sign-out", {
      method: "POST",
      headers: { cookie: cookie ?? "" },
    });

    const response = await authRequest("/trpc/privateData", {
      headers: { cookie: cookie ?? "" },
    });

    expect(response.status).toBe(401);
  });

  it("creates an anonymous session with guest authorization context", async () => {
    const response = await authRequest("/api/auth/sign-in/anonymous", {
      method: "POST",
      body: JSON.stringify({}),
    });
    const cookie = sessionCookie(response);

    expect(response.status).toBe(200);

    const privateResponse = await authRequest("/trpc/privateData", {
      headers: { cookie: cookie ?? "" },
    });

    expect(privateResponse.status).toBe(200);
    expect(await privateResponse.json()).toMatchObject({
      result: {
        data: {
          isGuest: true,
        },
      },
    });
  });

  it("retains guest-owned rows when linking an anonymous account", async () => {
    const anonymousResponse = await authRequest("/api/auth/sign-in/anonymous", {
      method: "POST",
      body: JSON.stringify({}),
    });
    const cookie = sessionCookie(anonymousResponse);
    const anonymousSession = (await anonymousResponse.clone().json()) as {
      user: { id: string };
    };
    const guestCategory = {
      id: randomUUID(),
      ownerId: anonymousSession.user.id,
      name: "Guest Retained",
      normalizedName: `guest-retained-${randomUUID()}`,
      position: 1,
    };
    await db.insert(category).values(guestCategory);

    const email = `linked-${randomUUID()}@example.com`;
    const signUpResponse = await authRequest("/api/auth/sign-up/email", {
      method: "POST",
      body: JSON.stringify({
        name: "Linked User",
        email,
        password: "correct horse battery staple",
      }),
      headers: { cookie: cookie ?? "" },
    });

    expect(signUpResponse.status).toBe(200);
    expect(
      await db.query.user.findFirst({
        where: (fields, operators) =>
          operators.eq(fields.id, anonymousSession.user.id),
      }),
    ).toMatchObject({
      id: anonymousSession.user.id,
      isAnonymous: true,
    });
    expect(
      await db.query.category.findFirst({
        where: (fields, operators) => operators.eq(fields.id, guestCategory.id),
      }),
    ).toMatchObject(guestCategory);
  });

  it("returns a safe error for invalid credentials", async () => {
    const response = await authRequest("/api/auth/sign-in/email", {
      method: "POST",
      body: JSON.stringify({
        email: `missing-${randomUUID()}@example.com`,
        password: "wrong password",
      }),
    });

    expect(response.status).toBe(401);
    const errorBody = (await response.json()) as ErrorResponse;
    expect(errorBody.message).toBe("Invalid email or password");
  });

  it("rejects duplicate email registration without returning credentials", async () => {
    const email = `duplicate-${randomUUID()}@example.com`;
    const body = { name: "First User", email, password: "first password" };

    const firstResponse = await authRequest("/api/auth/sign-up/email", {
      method: "POST",
      body: JSON.stringify(body),
    });
    expect(firstResponse.status).toBe(200);

    const duplicateResponse = await authRequest("/api/auth/sign-up/email", {
      method: "POST",
      body: JSON.stringify({
        ...body,
        name: "Second User",
        password: "second password",
      }),
    });
    const duplicateBody = (await duplicateResponse.json()) as ErrorResponse;

    expect(duplicateResponse.status).not.toBe(200);
    expect(duplicateBody.message).not.toMatch(
      /already exists|use another email/i,
    );
    expect(duplicateBody).not.toHaveProperty(
      "code",
      "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL",
    );
    expect(JSON.stringify(duplicateBody)).not.toContain("second password");
  });
});
