import { randomUUID } from "node:crypto";
import { purgeExpiredGuests } from "@feedline-monorepo/api/guest-lifecycle";
import { createAuth } from "@feedline-monorepo/auth";
import {
  db,
  navigationRepository,
  refreshRepository,
} from "@feedline-monorepo/db";
import { user } from "@feedline-monorepo/db/schema/auth";
import {
  category,
  feed,
  feedItem,
  itemReadState,
  subscription,
  userPreference,
} from "@feedline-monorepo/db/schema/data-model";
import { afterEach, describe, expect, it, vi } from "vitest";

import { app, feedFetchGateway } from "./app";

// The fetch gateway is one object shared by every refresh runner in the app, so
// a spy left installed here would answer for whatever test ran next.
afterEach(() => {
  vi.restoreAllMocks();
});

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

describe("feed subscriptions", () => {
  it("returns resolved metadata and identifies duplicate subscriptions", async () => {
    const email = `subscription-${randomUUID()}@example.com`;
    const signUpResponse = await authRequest("/api/auth/sign-up/email", {
      method: "POST",
      body: JSON.stringify({
        name: "Subscription User",
        email,
        password: "correct horse battery staple",
      }),
    });
    const cookie = sessionCookie(signUpResponse);
    const body = new TextEncoder().encode(
      "<rss><channel><title>Resolved Feed</title><description>Description</description><link>https://example.com</link><item><guid>one</guid><title>One</title></item></channel></rss>",
    );
    const fetch = vi.spyOn(feedFetchGateway, "fetch").mockResolvedValue({
      ok: true,
      kind: "content",
      status: 200,
      finalUrl: "https://example.com/feed.xml",
      canonicalUrl: null,
      body,
      contentType: "application/rss+xml",
      etag: null,
      lastModified: null,
      retryAfterMs: null,
    });

    const call = () =>
      authRequest("/trpc/ingestion.subscribe?batch=1", {
        method: "POST",
        headers: { cookie: cookie ?? "" },
        body: JSON.stringify({ 0: { url: "https://example.com/feed.xml" } }),
      });

    const added = await call();
    expect(added.status).toBe(200);
    expect(await added.json()).toMatchObject([
      {
        result: {
          data: {
            status: "added",
            title: "Resolved Feed",
            description: "Description",
            canonicalUrl: "https://example.com/feed.xml",
          },
        },
      },
    ]);

    const duplicate = await call();
    expect(duplicate.status).toBe(200);
    expect(await duplicate.json()).toMatchObject([
      { result: { data: { status: "duplicate" } } },
    ]);
    expect(fetch).toHaveBeenCalledTimes(2);

    const subscriptions = await authRequest("/trpc/ingestion.subscriptions", {
      headers: { cookie: cookie ?? "" },
    });
    expect(await subscriptions.json()).toMatchObject({
      result: { data: [{ title: "Resolved Feed" }] },
    });

    const otherSignUp = await authRequest("/api/auth/sign-up/email", {
      method: "POST",
      body: JSON.stringify({
        name: "Other Subscription User",
        email: `other-subscription-${randomUUID()}@example.com`,
        password: "correct horse battery staple",
      }),
    });
    const otherSubscriptions = await authRequest(
      "/trpc/ingestion.subscriptions",
      { headers: { cookie: sessionCookie(otherSignUp) ?? "" } },
    );
    expect(await otherSubscriptions.json()).toMatchObject({
      result: { data: [] },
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

function authInstanceRequest(
  authInstance: ReturnType<typeof createAuth>,
  path: string,
  init?: RequestInit,
) {
  return authInstance.handler(
    new Request(`http://localhost:3000${path}`, {
      ...init,
      headers: {
        origin: "http://localhost:3001",
        "content-type": "application/json",
        ...init?.headers,
      },
    }),
  );
}

function sessionCookie(response: Response) {
  const cookie = response.headers.get("set-cookie");
  expect(cookie).toBeTruthy();
  return cookie?.split(";", 1)[0];
}

type SessionResponse = {
  user: { email: string };
  session: { expiresAt: string };
};

type ErrorResponse = {
  message: string;
};

describe("email/password authentication", () => {
  it("hands password reset delivery to the configured email sender", async () => {
    const emails: Array<{ recipient: string; resetUrl: string }> = [];
    const testAuth = createAuth({
      email: {
        sendPasswordResetEmail: async (message) => {
          emails.push(message);
        },
      },
    });
    const email = `reset-${randomUUID()}@example.com`;
    const password = "correct horse battery staple";

    const signUpResponse = await testAuth.handler(
      new Request("http://localhost:3000/api/auth/sign-up/email", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Reset User", email, password }),
      }),
    );
    expect(signUpResponse.status).toBe(200);

    const resetResponse = await testAuth.handler(
      new Request("http://localhost:3000/api/auth/request-password-reset", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email,
          redirectTo: "http://localhost:3001/reset-password",
        }),
      }),
    );

    expect(resetResponse.status).toBe(200);
    const resetBody = await resetResponse.json();
    expect(resetBody).toMatchObject({ status: true });
    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({ recipient: email });
    expect(emails[0]?.resetUrl).toContain(
      "http://localhost:3000/api/auth/reset-password/",
    );
    expect(emails[0]?.resetUrl).toContain(
      encodeURIComponent("http://localhost:3001/reset-password"),
    );

    const unknownResetResponse = await testAuth.handler(
      new Request("http://localhost:3000/api/auth/request-password-reset", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: `unknown-${randomUUID()}@example.com` }),
      }),
    );
    expect(unknownResetResponse.status).toBe(resetResponse.status);
    expect(await unknownResetResponse.json()).toEqual(resetBody);
  });

  it("does not wait for password reset delivery before responding", async () => {
    let releaseDelivery!: () => void;
    const delivery = new Promise<void>((resolve) => {
      releaseDelivery = resolve;
    });
    const testAuth = createAuth({
      email: {
        sendPasswordResetEmail: async () => {
          await delivery;
        },
      },
    });
    const email = `delayed-reset-${randomUUID()}@example.com`;

    await testAuth.handler(
      new Request("http://localhost:3000/api/auth/sign-up/email", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Delayed Reset User",
          email,
          password: "correct horse battery staple",
        }),
      }),
    );

    const existingResponse = testAuth.handler(
      new Request("http://localhost:3000/api/auth/request-password-reset", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email }),
      }),
    );
    const existingCompleted = await Promise.race([
      existingResponse.then(() => true),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 500)),
    ]);
    expect(existingCompleted).toBe(true);

    const unknownResponse = testAuth.handler(
      new Request("http://localhost:3000/api/auth/request-password-reset", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: `missing-${randomUUID()}@example.com` }),
      }),
    );
    const unknownCompleted = await Promise.race([
      unknownResponse.then(() => true),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 500)),
    ]);
    expect(unknownCompleted).toBe(true);
    releaseDelivery();
  });

  it("accepts a reset token once and revokes existing sessions", async () => {
    const emails: Array<{ recipient: string; resetUrl: string }> = [];
    const testAuth = createAuth({
      email: {
        sendPasswordResetEmail: async (message) => {
          emails.push(message);
        },
      },
    });
    const email = `reset-once-${randomUUID()}@example.com`;
    const oldPassword = "correct horse battery staple";
    const newPassword = "new correct horse battery staple";

    await testAuth.handler(
      new Request("http://localhost:3000/api/auth/sign-up/email", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Reset Once User",
          email,
          password: oldPassword,
        }),
      }),
    );
    const firstSignIn = await testAuth.handler(
      new Request("http://localhost:3000/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password: oldPassword }),
      }),
    );
    const secondSignIn = await testAuth.handler(
      new Request("http://localhost:3000/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password: oldPassword }),
      }),
    );
    const firstCookie = sessionCookie(firstSignIn);
    const secondCookie = sessionCookie(secondSignIn);

    await testAuth.handler(
      new Request("http://localhost:3000/api/auth/request-password-reset", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email }),
      }),
    );
    const resetUrl = emails[0]?.resetUrl;
    expect(resetUrl).toBeTruthy();
    const token = new URL(resetUrl ?? "").pathname.split("/").pop();

    const resetResponse = await testAuth.handler(
      new Request("http://localhost:3000/api/auth/reset-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token, newPassword }),
      }),
    );
    expect(resetResponse.status).toBe(200);

    const reusedResponse = await testAuth.handler(
      new Request("http://localhost:3000/api/auth/reset-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token, newPassword: "another password" }),
      }),
    );
    expect(reusedResponse.status).toBe(400);

    const revokedFirstSession = await testAuth.handler(
      new Request("http://localhost:3000/api/auth/get-session", {
        headers: { cookie: firstCookie ?? "" },
      }),
    );
    const revokedSecondSession = await testAuth.handler(
      new Request("http://localhost:3000/api/auth/get-session", {
        headers: { cookie: secondCookie ?? "" },
      }),
    );
    expect(await revokedFirstSession.json()).toBeNull();
    expect(await revokedSecondSession.json()).toBeNull();

    const oldPasswordResponse = await testAuth.handler(
      new Request("http://localhost:3000/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password: oldPassword }),
      }),
    );
    expect(oldPasswordResponse.status).toBe(401);

    const newPasswordResponse = await testAuth.handler(
      new Request("http://localhost:3000/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password: newPassword }),
      }),
    );
    expect(newPasswordResponse.status).toBe(200);
  });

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
    expect(new Date(sessionBody.session.expiresAt).getTime()).toBeGreaterThan(
      Date.now() + 1000 * 60 * 60 * 24 * 29,
    );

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

  it("creates a guest with a browser-session cookie", async () => {
    const response = await authRequest("/api/guest", { method: "POST" });
    expect(response.status).toBe(200);
    const cookie = sessionCookie(response);
    expect(cookie).toBeTruthy();
    expect(response.headers.get("set-cookie")).not.toMatch(/expires|max-age/i);

    const body = (await response.json()) as {
      user: { isAnonymous: boolean };
    };
    expect(body.user.isAnonymous).toBe(true);
  });

  it("seeds the ordered curated categories and 19 subscriptions", async () => {
    const created = await authRequest("/api/guest", { method: "POST" });
    const body = (await created.json()) as { user: { id: string } };

    const snapshot = await navigationRepository.getSnapshot(body.user.id);
    const categories = snapshot.categories;
    const subscriptions = categories.flatMap((current) => current.feeds);

    expect(categories.map((current) => current.name)).toEqual([
      "Frontend",
      "Design",
      "Backend & DevOps",
      "General Tech",
      "AI & ML",
    ]);
    expect(subscriptions).toHaveLength(19);
    expect(new Set(subscriptions.map((current) => current.feedId)).size).toBe(
      19,
    );

    await authRequest("/api/guest", {
      method: "POST",
      headers: { cookie: sessionCookie(created) ?? "" },
    });
    await expect(
      navigationRepository.getSnapshot(body.user.id),
    ).resolves.toMatchObject({
      total: { itemCount: expect.any(Number) },
      categories: expect.arrayContaining([
        expect.objectContaining({ feeds: expect.any(Array) }),
      ]),
    });
    const resumedSnapshot = await navigationRepository.getSnapshot(
      body.user.id,
    );
    expect(
      resumedSnapshot.categories.flatMap((current) => current.feeds),
    ).toHaveLength(19);
  });

  it("resumes the current guest instead of creating another owner", async () => {
    const created = await authRequest("/api/guest", { method: "POST" });
    const cookie = sessionCookie(created);
    const first = (await created.clone().json()) as { user: { id: string } };

    const resumed = await authRequest("/api/guest", {
      method: "POST",
      headers: { cookie: cookie ?? "" },
    });

    expect(resumed.status).toBe(200);
    expect((await resumed.json()).user.id).toBe(first.user.id);
  });

  it("does not replace a registered session", async () => {
    const registered = await authRequest("/api/auth/sign-up/email", {
      method: "POST",
      body: JSON.stringify({
        name: "Registered User",
        email: `guest-conflict-${randomUUID()}@example.com`,
        password: "correct horse battery staple",
      }),
    });

    const response = await authRequest("/api/guest", {
      method: "POST",
      headers: { cookie: sessionCookie(registered) ?? "" },
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      message: "Sign out before entering guest mode.",
    });
  });

  it("isolates two guest owners", async () => {
    const firstResponse = await authRequest("/api/guest", { method: "POST" });
    const secondResponse = await authRequest("/api/guest", { method: "POST" });
    const firstCookie = sessionCookie(firstResponse);
    const secondCookie = sessionCookie(secondResponse);

    const firstPrivate = await authRequest("/trpc/privateData", {
      headers: { cookie: firstCookie ?? "" },
    });
    const secondPrivate = await authRequest("/trpc/privateData", {
      headers: { cookie: secondCookie ?? "" },
    });

    const firstBody = await firstPrivate.json();
    const secondBody = await secondPrivate.json();
    expect(firstBody.result.data.isGuest).toBe(true);
    expect(secondBody.result.data.isGuest).toBe(true);
    expect(firstBody.result.data.ownerId).not.toBe(
      secondBody.result.data.ownerId,
    );
  });

  it("transfers guest data when linking an anonymous account through sign-up", async () => {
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
    const feedId = randomUUID();
    const itemId = randomUUID();
    await db.insert(feed).values({
      id: feedId,
      canonicalUrl: `https://linked-sign-up.example/${feedId}`,
      title: "Linked sign-up feed",
    });
    await db.insert(feedItem).values({
      id: itemId,
      feedId,
      identityKind: "guid",
      identityValue: `linked-sign-up-${itemId}`,
      title: "Linked sign-up item",
    });
    await db.insert(itemReadState).values({
      ownerId: anonymousSession.user.id,
      itemId,
      isRead: true,
      readAt: new Date("2026-09-06T12:00:00Z"),
      operationId: randomUUID(),
    });
    await db.insert(userPreference).values({
      ownerId: anonymousSession.user.id,
      layout: "split",
      refreshInterval: 300,
      timezone: "America/Sao_Paulo",
      revision: 4,
    });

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
    const linkedUser = (await signUpResponse.clone().json()) as {
      user: { id: string };
    };

    expect(signUpResponse.status).toBe(200);
    expect(
      await db.query.user.findFirst({
        where: (fields, operators) =>
          operators.eq(fields.id, anonymousSession.user.id),
      }),
    ).toBeUndefined();
    expect(
      await db.query.category.findFirst({
        where: (fields, operators) => operators.eq(fields.id, guestCategory.id),
      }),
    ).toMatchObject({
      id: guestCategory.id,
      name: guestCategory.name,
      normalizedName: guestCategory.normalizedName,
      ownerId: linkedUser.user.id,
      position: 0,
    });
    expect(
      await db.query.userPreference.findFirst({
        where: (fields, operators) =>
          operators.eq(fields.ownerId, linkedUser.user.id),
      }),
    ).toMatchObject({
      ownerId: linkedUser.user.id,
      layout: "split",
      refreshInterval: 300,
      timezone: "America/Sao_Paulo",
      revision: 1,
    });
    expect(
      await db.query.itemReadState.findFirst({
        where: (fields, operators) =>
          operators.and(
            operators.eq(fields.ownerId, linkedUser.user.id),
            operators.eq(fields.itemId, itemId),
          ),
      }),
    ).toMatchObject({
      ownerId: linkedUser.user.id,
      itemId,
      isRead: true,
    });
  });

  it("transfers guest data when linking an anonymous account through sign-in", async () => {
    const email = `linked-sign-in-${randomUUID()}@example.com`;
    const password = "correct horse battery staple";
    const registeredResponse = await authRequest("/api/auth/sign-up/email", {
      method: "POST",
      body: JSON.stringify({ name: "Existing User", email, password }),
    });
    const registeredUser = (await registeredResponse.clone().json()) as {
      user: { id: string };
    };
    const anonymousResponse = await authRequest("/api/auth/sign-in/anonymous", {
      method: "POST",
      body: JSON.stringify({}),
    });
    const anonymousCookie = sessionCookie(anonymousResponse);
    const anonymousUser = (await anonymousResponse.clone().json()) as {
      user: { id: string };
    };
    const guestCategory = {
      id: randomUUID(),
      ownerId: anonymousUser.user.id,
      name: "Guest Sign In",
      normalizedName: `guest-sign-in-${randomUUID()}`,
      position: 0,
    };
    await db.insert(category).values(guestCategory);

    const signInResponse = await authRequest("/api/auth/sign-in/email", {
      method: "POST",
      headers: { cookie: anonymousCookie ?? "" },
      body: JSON.stringify({ email, password }),
    });

    expect(signInResponse.status).toBe(200);
    expect(
      await db.query.user.findFirst({
        where: (fields, operators) =>
          operators.eq(fields.id, anonymousUser.user.id),
      }),
    ).toBeUndefined();
    expect(
      await db.query.category.findFirst({
        where: (fields, operators) => operators.eq(fields.id, guestCategory.id),
      }),
    ).toMatchObject({
      ...guestCategory,
      ownerId: registeredUser.user.id,
    });
  });

  it("preserves an anonymous account and its data when transfer fails", async () => {
    const testAuth = createAuth({
      guestAccountTransfer: {
        transfer: async () => {
          throw new Error("Injected guest transfer failure");
        },
      },
    });
    const anonymousResponse = await authInstanceRequest(
      testAuth,
      "/api/auth/sign-in/anonymous",
      {
        method: "POST",
        body: JSON.stringify({}),
      },
    );
    const anonymousCookie = sessionCookie(anonymousResponse);
    const anonymousUser = (await anonymousResponse.clone().json()) as {
      user: { id: string };
    };
    const guestCategory = {
      id: randomUUID(),
      ownerId: anonymousUser.user.id,
      name: "Guest Transfer Failure",
      normalizedName: `guest-transfer-failure-${randomUUID()}`,
      position: 0,
    };
    await db.insert(category).values(guestCategory);

    const signUpResponse = await authInstanceRequest(
      testAuth,
      "/api/auth/sign-up/email",
      {
        method: "POST",
        headers: { cookie: anonymousCookie ?? "" },
        body: JSON.stringify({
          name: "Failed Transfer User",
          email: `failed-transfer-${randomUUID()}@example.com`,
          password: "correct horse battery staple",
        }),
      },
    );

    expect(signUpResponse.ok).toBe(false);
    expect(
      await db.query.user.findFirst({
        where: (fields, operators) =>
          operators.eq(fields.id, anonymousUser.user.id),
      }),
    ).toMatchObject({
      id: anonymousUser.user.id,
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

describe("preference persistence", () => {
  it("manages categories with revisioned create, rename, reorder, undo, and delete", async () => {
    const signUpResponse = await authRequest("/api/auth/sign-up/email", {
      method: "POST",
      body: JSON.stringify({
        name: "Category API User",
        email: `category-api-${randomUUID()}@example.com`,
        password: "correct horse battery staple",
      }),
    });
    const cookie = sessionCookie(signUpResponse);

    const call = (procedure: string, input: unknown) =>
      authRequest(`/trpc/preferences.${procedure}?batch=1`, {
        method: "POST",
        headers: { cookie: cookie ?? "" },
        body: JSON.stringify({ 0: input }),
      });
    const data = async (response: Response) => {
      const body = (await response.json()) as Array<{
        result?: { data: unknown };
      }>;
      return body[0]?.result?.data as {
        snapshot?: {
          revision: number;
          categories: Array<{ id: string; name: string }>;
        };
        revision: number;
        categories: Array<{ id: string; name: string }>;
        undoUntil?: string;
      };
    };

    const created = await call("createCategory", {
      revision: 0,
      name: " Work ",
    });
    expect(created.status).toBe(200);
    const createdData = await data(created);
    expect(createdData.categories).toHaveLength(1);
    expect(createdData.categories[0]).toMatchObject({ name: "Work" });

    const categoryId = createdData.categories[0]?.id;
    if (!categoryId) throw new Error("Category was not created");

    const renamed = await call("renameCategory", {
      revision: 1,
      categoryId,
      name: "Inbox",
    });
    expect(renamed.status).toBe(200);
    expect((await data(renamed)).categories[0]).toMatchObject({
      name: "Inbox",
    });

    const requested = await call("requestDeleteCategory", {
      revision: 2,
      categoryId,
    });
    expect(requested.status).toBe(200);
    const requestedData = await data(requested);
    expect(requestedData.snapshot?.categories).toEqual([]);
    expect(requestedData.undoUntil).toBeTruthy();
    expect(new Date(requestedData.undoUntil ?? "").getTime()).toBeGreaterThan(
      Date.now() + 9 * 60 * 1000,
    );
    expect(new Date(requestedData.undoUntil ?? "").getTime()).toBeLessThan(
      Date.now() + 11 * 60 * 1000,
    );

    const undone = await call("undoDeleteCategory", {
      revision: 3,
      categoryId,
    });
    expect(undone.status).toBe(200);
    expect((await data(undone)).categories[0]).toMatchObject({
      id: categoryId,
      name: "Inbox",
    });

    const duplicate = await call("createCategory", {
      revision: 4,
      name: " inbox ",
    });
    expect(duplicate.status).toBe(400);
    expect(JSON.stringify(await duplicate.json())).toContain("already exists");

    const stale = await call("createCategory", { revision: 0, name: "Stale" });
    expect(stale.status).toBe(409);
    expect(JSON.stringify(await stale.json())).toContain("preferenceConflict");

    const empty = await call("createCategory", { revision: 4, name: "   " });
    expect(empty.status).toBe(400);

    const persisted = await authRequest("/trpc/preferences.get", {
      headers: { cookie: cookie ?? "" },
    });
    expect(await persisted.json()).toMatchObject({
      result: {
        data: { revision: 4, categories: [{ id: categoryId, name: "Inbox" }] },
      },
    });

    const otherSignUp = await authRequest("/api/auth/sign-up/email", {
      method: "POST",
      body: JSON.stringify({
        name: "Other Category Owner",
        email: `other-category-${randomUUID()}@example.com`,
        password: "correct horse battery staple",
      }),
    });
    const otherCookie = sessionCookie(otherSignUp);
    const otherUser = (await otherSignUp.clone().json()) as {
      user: { id: string };
    };
    const otherCategoryId = randomUUID();
    await db.insert(category).values({
      id: otherCategoryId,
      ownerId: otherUser.user.id,
      name: "Other",
      normalizedName: "other",
      position: 0,
    });
    const crossOwner = await call("renameCategory", {
      revision: 4,
      categoryId: otherCategoryId,
      name: "Leaked",
    });
    expect(crossOwner.status).toBe(400);
    const unchanged = await authRequest("/trpc/preferences.get", {
      headers: { cookie: cookie ?? "" },
    });
    expect(await unchanged.json()).toMatchObject({
      result: { data: { revision: 4 } },
    });

    await db.$client.query(
      "UPDATE category SET pending_delete_at = now() - interval '1 second' WHERE id = $1",
      [categoryId],
    );
    const expiredUndo = await call("undoDeleteCategory", {
      revision: 4,
      categoryId,
    });
    expect(expiredUndo.status).toBe(409);
    expect(JSON.stringify(await expiredUndo.json())).toContain(
      "preferenceConflict",
    );

    const feedId = randomUUID();
    await db.insert(feed).values({
      id: feedId,
      canonicalUrl: `https://category-api.example/${feedId}`,
      title: "Category API feed",
    });
    await db.insert(subscription).values({
      ownerId: otherUser.user.id,
      feedId,
      categoryId: otherCategoryId,
    });
    await db.$client.query(
      "UPDATE category SET pending_delete_at = now() - interval '1 second' WHERE id = $1",
      [otherCategoryId],
    );
    const finalized = await authRequest("/trpc/preferences.get", {
      headers: { cookie: otherCookie ?? "" },
    });
    expect(finalized.status).toBe(200);
    expect(await finalized.json()).toMatchObject({
      result: { data: { categories: [] } },
    });
    const uncategorized = await db.$client.query<{
      category_id: string | null;
    }>("SELECT category_id FROM subscription WHERE feed_id = $1", [feedId]);
    expect(uncategorized.rows[0]?.category_id).toBeNull();
  });

  it("serializes same-revision category mutations", async () => {
    const signUpResponse = await authRequest("/api/auth/sign-up/email", {
      method: "POST",
      body: JSON.stringify({
        name: "Concurrent Category User",
        email: `concurrent-category-${randomUUID()}@example.com`,
        password: "correct horse battery staple",
      }),
    });
    const cookie = sessionCookie(signUpResponse);
    const request = (name: string) =>
      authRequest("/trpc/preferences.createCategory?batch=1", {
        method: "POST",
        headers: { cookie: cookie ?? "" },
        body: JSON.stringify({ 0: { revision: 0, name } }),
      });

    const responses = await Promise.all([request("One"), request("Two")]);
    expect(responses.map((response) => response.status).sort()).toEqual([
      200, 409,
    ]);
  });

  it("persists preferences and rejects stale revisions", async () => {
    const signUpResponse = await authRequest("/api/auth/sign-up/email", {
      method: "POST",
      body: JSON.stringify({
        name: "Preference User",
        email: `preferences-${randomUUID()}@example.com`,
        password: "correct horse battery staple",
      }),
    });
    const cookie = sessionCookie(signUpResponse);

    const initialResponse = await authRequest("/trpc/preferences.get", {
      headers: { cookie: cookie ?? "" },
    });
    expect(initialResponse.status).toBe(200);
    const initialBody = (await initialResponse.json()) as {
      result: { data: { layout: string; revision: number } };
    };
    expect(initialBody.result.data).toMatchObject({
      layout: "standard",
      refreshInterval: 1800,
      revision: 0,
    });

    const updateResponse = await authRequest(
      "/trpc/preferences.update?batch=1",
      {
        method: "POST",
        headers: { cookie: cookie ?? "" },
        body: JSON.stringify({
          0: { revision: 0, layout: "compact" },
        }),
      },
    );
    expect(updateResponse.status).toBe(200);
    expect(await updateResponse.json()).toMatchObject([
      {
        result: { data: { layout: "compact", revision: 1 } },
      },
    ]);

    const staleResponse = await authRequest(
      "/trpc/preferences.update?batch=1",
      {
        method: "POST",
        headers: { cookie: cookie ?? "" },
        body: JSON.stringify({
          0: { revision: 0, layout: "split" },
        }),
      },
    );
    expect(staleResponse.status).toBe(409);
    expect(await staleResponse.json()).toMatchObject([
      {
        error: {
          data: {
            code: "CONFLICT",
            preferenceConflict: {
              layout: "compact",
              revision: 1,
            },
          },
        },
      },
    ]);
  });

  it("reorders only the current owner's categories in one revisioned write", async () => {
    const signUpResponse = await authRequest("/api/auth/sign-up/email", {
      method: "POST",
      body: JSON.stringify({
        name: "Category Preference User",
        email: `category-preferences-${randomUUID()}@example.com`,
        password: "correct horse battery staple",
      }),
    });
    const cookie = sessionCookie(signUpResponse);
    const signUpBody = (await signUpResponse.clone().json()) as {
      user: { id: string };
    };
    const firstId = randomUUID();
    const secondId = randomUUID();

    await db.insert(category).values([
      {
        id: firstId,
        ownerId: signUpBody.user.id,
        name: "First",
        normalizedName: `first-${firstId}`,
        position: 0,
      },
      {
        id: secondId,
        ownerId: signUpBody.user.id,
        name: "Second",
        normalizedName: `second-${secondId}`,
        position: 1,
      },
    ]);
    const pendingId = randomUUID();
    await db.insert(category).values({
      id: pendingId,
      ownerId: signUpBody.user.id,
      name: "Pending",
      normalizedName: `pending-${randomUUID()}`,
      position: 2,
      pendingDeleteAt: new Date(Date.now() + 60_000),
    });

    const response = await authRequest(
      "/trpc/preferences.reorderCategories?batch=1",
      {
        method: "POST",
        headers: { cookie: cookie ?? "" },
        body: JSON.stringify({
          0: { revision: 0, orderedCategoryIds: [secondId, firstId] },
        }),
      },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject([
      {
        result: {
          data: {
            revision: 1,
            categories: [
              { id: secondId, position: 0 },
              { id: firstId, position: 1 },
            ],
          },
        },
      },
    ]);
    const pending = await db.$client.query<{ position: number }>(
      "SELECT position FROM category WHERE id = $1",
      [pendingId],
    );
    expect(pending.rows[0]?.position).toBe(2);
  });

  it("serializes concurrent writes so one stale mutation is rejected", async () => {
    const signUpResponse = await authRequest("/api/auth/sign-up/email", {
      method: "POST",
      body: JSON.stringify({
        name: "Concurrent Preference User",
        email: `concurrent-preferences-${randomUUID()}@example.com`,
        password: "correct horse battery staple",
      }),
    });
    const cookie = sessionCookie(signUpResponse);
    const request = (layout: "compact" | "split") =>
      authRequest("/trpc/preferences.update?batch=1", {
        method: "POST",
        headers: { cookie: cookie ?? "" },
        body: JSON.stringify({
          0: { revision: 0, layout },
        }),
      });

    const responses = await Promise.all([request("compact"), request("split")]);

    expect(responses.map((response) => response.status).sort()).toEqual([
      200, 409,
    ]);
  });

  it("keeps guest preferences behind the guest session boundary", async () => {
    const guestResponse = await authRequest("/api/auth/sign-in/anonymous", {
      method: "POST",
      body: JSON.stringify({}),
    });
    const cookie = sessionCookie(guestResponse);

    const preferenceResponse = await authRequest("/trpc/preferences.get", {
      headers: { cookie: cookie ?? "" },
    });
    expect(preferenceResponse.status).toBe(200);
    const updateResponse = await authRequest(
      "/trpc/preferences.update?batch=1",
      {
        method: "POST",
        headers: { cookie: cookie ?? "" },
        body: JSON.stringify({
          0: { revision: 0, layout: "split" },
        }),
      },
    );
    expect(updateResponse.status).toBe(200);

    await authRequest("/api/auth/sign-out", {
      method: "POST",
      headers: { cookie: cookie ?? "" },
    });

    const expiredResponse = await authRequest("/trpc/preferences.get", {
      headers: { cookie: cookie ?? "" },
    });
    expect(expiredResponse.status).toBe(401);

    const newGuestResponse = await authRequest("/api/auth/sign-in/anonymous", {
      method: "POST",
      body: JSON.stringify({}),
    });
    const newGuestCookie = sessionCookie(newGuestResponse);
    const newGuestPreferences = await authRequest("/trpc/preferences.get", {
      headers: { cookie: newGuestCookie ?? "" },
    });
    expect(await newGuestPreferences.json()).toMatchObject({
      result: { data: { layout: "standard", revision: 0 } },
    });
  });

  it("purges anonymous owners after 24 hours of inactivity", async () => {
    const ownerId = `expired-guest-${randomUUID()}`;
    await db.insert(user).values({
      id: ownerId,
      name: "Expired Guest",
      email: `${ownerId}@example.com`,
      isAnonymous: true,
      lastActiveAt: new Date(Date.now() - 25 * 60 * 60 * 1000),
    });

    await purgeExpiredGuests();
    expect(
      await db.query.user.findFirst({
        where: (fields, operators) => operators.eq(fields.id, ownerId),
      }),
    ).toBeUndefined();
  });
});

describe("manual refresh", () => {
  const rss = (title: string, guid: string) =>
    new TextEncoder().encode(
      `<rss><channel><title>${title}</title><link>https://example.com</link><item><guid>${guid}</guid><title>${guid}</title></item></channel></rss>`,
    );

  async function registerReader() {
    const email = `refresh-${randomUUID()}@example.com`;
    const signUp = await authRequest("/api/auth/sign-up/email", {
      method: "POST",
      body: JSON.stringify({
        name: "Refresh User",
        email,
        password: "correct horse battery staple",
      }),
    });
    return sessionCookie(signUp) ?? "";
  }

  async function subscribeTo(cookie: string, url: string, title: string) {
    vi.spyOn(feedFetchGateway, "fetch").mockResolvedValueOnce({
      ok: true,
      kind: "content",
      status: 200,
      finalUrl: url,
      canonicalUrl: null,
      body: rss(title, "seed"),
      contentType: "application/rss+xml",
      etag: null,
      lastModified: null,
      retryAfterMs: null,
    });
    const response = await authRequest("/trpc/ingestion.subscribe?batch=1", {
      method: "POST",
      headers: { cookie },
      body: JSON.stringify({ 0: { url } }),
    });
    expect(response.status).toBe(200);
    const row = await db.query.feed.findFirst({
      where: (fields, operators) => operators.eq(fields.canonicalUrl, url),
    });
    if (!row) throw new Error("Expected a feed");
    return row.id;
  }

  function refresh(cookie: string, feedIds: string[]) {
    return authRequest("/trpc/ingestion.refresh?batch=1", {
      method: "POST",
      headers: { cookie },
      body: JSON.stringify({ 0: { feedIds } }),
    });
  }

  it("fetches on request and reports what each feed did", async () => {
    const cookie = await registerReader();
    const url = `https://example.com/refresh-${randomUUID()}.xml`;
    const feedId = await subscribeTo(cookie, url, "Refresh Feed");

    vi.spyOn(feedFetchGateway, "fetch").mockResolvedValueOnce({
      ok: true,
      kind: "content",
      status: 200,
      finalUrl: url,
      canonicalUrl: null,
      body: rss("Refresh Feed", "second"),
      contentType: "application/rss+xml",
      etag: null,
      lastModified: null,
      retryAfterMs: null,
    });

    const response = await refresh(cookie, [feedId]);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject([
      {
        result: {
          data: { results: [{ feedId, outcome: "updated", newItemCount: 1 }] },
        },
      },
    ]);
  });

  it("calls an unchanged feed unchanged rather than updated", async () => {
    const cookie = await registerReader();
    const url = `https://example.com/unchanged-${randomUUID()}.xml`;
    const feedId = await subscribeTo(cookie, url, "Unchanged Feed");

    vi.spyOn(feedFetchGateway, "fetch").mockResolvedValueOnce({
      ok: true,
      kind: "not_modified",
      status: 304,
      finalUrl: url,
      canonicalUrl: null,
      etag: null,
      lastModified: null,
    });

    const response = await refresh(cookie, [feedId]);

    expect(await response.json()).toMatchObject([
      { result: { data: { results: [{ feedId, outcome: "unchanged" }] } } },
    ]);
  });

  it("coalesces onto a refresh another run already holds", async () => {
    const cookie = await registerReader();
    const url = `https://example.com/leased-${randomUUID()}.xml`;
    const feedId = await subscribeTo(cookie, url, "Leased Feed");
    // Take the lease the way the schedule does, rather than forging one.
    const claimed = await refreshRepository.claimDueFeeds({
      now: new Date(),
      limit: 1,
      leaseMs: 60_000,
      feedIds: [feedId],
    });
    expect(claimed).toHaveLength(1);
    const fetchSpy = vi.spyOn(feedFetchGateway, "fetch");
    fetchSpy.mockClear();

    const response = await refresh(cookie, [feedId]);

    expect(await response.json()).toMatchObject([
      { result: { data: { results: [{ feedId, outcome: "in_progress" }] } } },
    ]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  // The input schema accepts eight feeds per request, so the job has to claim
  // every one of them. Claiming fewer would report the rest as "already
  // refreshing", which is a lie the reader cannot check.
  it("claims every feed in a full request", async () => {
    const cookie = await registerReader();
    const feedIds: string[] = [];
    for (let index = 0; index < 5; index += 1) {
      const url = `https://example.com/batch-${randomUUID()}.xml`;
      feedIds.push(await subscribeTo(cookie, url, `Batch Feed ${index}`));
    }
    vi.spyOn(feedFetchGateway, "fetch").mockResolvedValue({
      ok: true,
      kind: "not_modified",
      status: 304,
      finalUrl: "https://example.com/batch.xml",
      canonicalUrl: null,
      etag: null,
      lastModified: null,
    });

    const response = await refresh(cookie, feedIds);
    const body = (await response.json()) as Array<{
      result: { data: { results: Array<{ outcome: string }> } };
    }>;

    const outcomes = body[0]?.result.data.results ?? [];
    expect(outcomes).toHaveLength(5);
    expect(outcomes.every((entry) => entry.outcome === "unchanged")).toBe(true);
  });

  async function readFeed(feedId: string) {
    const row = await db.query.feed.findFirst({
      where: (fields, operators) => operators.eq(fields.id, feedId),
    });
    if (!row) throw new Error("Expected a feed");
    return row;
  }

  async function itemTitles(feedId: string) {
    const rows = await db.query.feedItem.findMany({
      where: (fields, operators) => operators.eq(fields.feedId, feedId),
    });
    return rows.map((row) => row.title).sort();
  }

  function contentFor(url: string, title: string, guid: string) {
    return {
      ok: true as const,
      kind: "content" as const,
      status: 200,
      finalUrl: url,
      canonicalUrl: null,
      body: rss(title, guid),
      contentType: "application/rss+xml",
      etag: null,
      lastModified: null,
      retryAfterMs: null,
    };
  }

  it("keeps a failing feed's articles and last success, then recovers", async () => {
    const cookie = await registerReader();
    const url = `https://example.com/flaky-${randomUUID()}.xml`;
    const feedId = await subscribeTo(cookie, url, "Flaky Feed");
    const before = await readFeed(feedId);
    // Adding the feed fetched it, and that counts.
    expect(before.lastSuccessfulFetchAt).not.toBeNull();

    vi.spyOn(feedFetchGateway, "fetch").mockResolvedValueOnce({
      ok: false,
      code: "server_error",
      status: 503,
      url,
    });
    const failed = await refresh(cookie, [feedId]);

    expect(await failed.json()).toMatchObject([
      {
        result: {
          data: {
            results: [
              {
                feedId,
                outcome: "failed",
                errorCategory: "server_error",
                httpStatus: 503,
                permanent: false,
              },
            ],
          },
        },
      },
    ]);
    const broken = await readFeed(feedId);
    expect(broken.health).toBe("error");
    expect(broken.lastSuccessfulFetchAt).toEqual(before.lastSuccessfulFetchAt);
    expect(await itemTitles(feedId)).toEqual(["seed"]);

    vi.spyOn(feedFetchGateway, "fetch").mockResolvedValueOnce(
      contentFor(url, "Flaky Feed", "back"),
    );
    await refresh(cookie, [feedId]);

    const recovered = await readFeed(feedId);
    expect(recovered).toMatchObject({ health: "active", failureCount: 0 });
    expect(await itemTitles(feedId)).toEqual(["back", "seed"]);
  });

  it("keeps a permanently failing feed's articles through repeated failures", async () => {
    const cookie = await registerReader();
    const url = `https://example.com/gone-${randomUUID()}.xml`;
    const feedId = await subscribeTo(cookie, url, "Gone Feed");
    const gone = { ok: false, code: "not_found", status: 404, url } as const;
    vi.spyOn(feedFetchGateway, "fetch")
      .mockResolvedValueOnce(gone)
      .mockResolvedValueOnce(gone);

    await refresh(cookie, [feedId]);
    const second = await refresh(cookie, [feedId]);

    expect(await second.json()).toMatchObject([
      {
        result: {
          data: { results: [{ feedId, outcome: "failed", permanent: true }] },
        },
      },
    ]);
    const row = await readFeed(feedId);
    expect(row.failureCount).toBe(2);
    expect(row.likelyPermanentFailureAt).not.toBeNull();
    expect(row.lastSuccessfulFetchAt).not.toBeNull();
    expect(await itemTitles(feedId)).toEqual(["seed"]);
  });

  it("answers for a healthy feed even when its neighbour times out", async () => {
    const cookie = await registerReader();
    const slowUrl = `https://example.com/slow-${randomUUID()}.xml`;
    const healthyUrl = `https://example.com/healthy-${randomUUID()}.xml`;
    const slowId = await subscribeTo(cookie, slowUrl, "Slow Feed");
    const healthyId = await subscribeTo(cookie, healthyUrl, "Healthy Feed");
    const fetchByUrl = async ({ url }: { url: string }) =>
      url === slowUrl
        ? ({ ok: false, code: "timeout", url } as const)
        : contentFor(healthyUrl, "Healthy Feed", "fresh");
    vi.spyOn(feedFetchGateway, "fetch")
      .mockImplementationOnce(fetchByUrl)
      .mockImplementationOnce(fetchByUrl);

    const response = await refresh(cookie, [slowId, healthyId]);
    const body = (await response.json()) as Array<{
      result: { data: { results: Array<{ feedId: string; outcome: string }> } };
    }>;

    expect(body[0]?.result.data.results).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ feedId: slowId, outcome: "failed" }),
        expect.objectContaining({ feedId: healthyId, outcome: "updated" }),
      ]),
    );
    expect(await itemTitles(healthyId)).toEqual(["fresh", "seed"]);
  });

  it("refuses to refresh a feed the reader does not follow", async () => {
    const cookie = await registerReader();
    const strangerCookie = await registerReader();
    const url = `https://example.com/stranger-${randomUUID()}.xml`;
    const feedId = await subscribeTo(strangerCookie, url, "Stranger Feed");

    const response = await refresh(cookie, [feedId]);

    expect(await response.json()).toMatchObject([
      { error: { data: { code: "NOT_FOUND" } } },
    ]);
  });

  it("reports the feeds in scope and what has arrived since a marker", async () => {
    const cookie = await registerReader();
    const url = `https://example.com/status-${randomUUID()}.xml`;
    const feedId = await subscribeTo(cookie, url, "Status Feed");
    // The subscription's own first item arrived before this marker.
    const since = new Date();
    await db.insert(feedItem).values({
      feedId,
      identityKind: "guid",
      identityValue: `status-${randomUUID()}`,
      title: "Arrived later",
      receivedAt: new Date(since.getTime() + 60_000),
    });

    const response = await authRequest(
      `/trpc/ingestion.refreshStatus?input=${encodeURIComponent(
        JSON.stringify({ since: since.toISOString() }),
      )}`,
      { headers: { cookie } },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      result: { data: { feedIds: [feedId], newItemCount: 1 } },
    });
  });

  it("lets a guest refresh the curated feeds they were given", async () => {
    const guest = await authRequest("/api/guest", { method: "POST" });
    const cookie = sessionCookie(guest) ?? "";
    const status = await authRequest("/trpc/ingestion.refreshStatus", {
      headers: { cookie },
    });
    expect(status.status).toBe(200);
    const body = (await status.json()) as {
      result?: { data: { feedIds: string[] } };
    };
    const [feedId] = body.result?.data.feedIds ?? [];
    if (!feedId) throw new Error("Expected a seeded guest feed");

    vi.spyOn(feedFetchGateway, "fetch").mockResolvedValueOnce({
      ok: true,
      kind: "not_modified",
      status: 304,
      finalUrl: "https://example.com/guest.xml",
      canonicalUrl: null,
      etag: null,
      lastModified: null,
    });

    const response = await refresh(cookie, [feedId]);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject([
      { result: { data: { results: [{ feedId, outcome: "unchanged" }] } } },
    ]);
  });
});
