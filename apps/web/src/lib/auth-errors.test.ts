import { describe, expect, it } from "vitest";

import { getAuthErrorMessage } from "./auth-errors";

describe("getAuthErrorMessage", () => {
  it("maps invalid credentials to a safe recoverable message", () => {
    expect(
      getAuthErrorMessage({
        error: {
          code: "INVALID_EMAIL_OR_PASSWORD",
          message: "Invalid email or password",
        },
      }),
    ).toBe("Invalid email or password. Check your details and try again.");
  });

  it("maps duplicate email to a generic registration failure", () => {
    expect(
      getAuthErrorMessage({
        error: {
          code: "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL",
          message: "User already exists",
        },
      }),
    ).toBe(
      "We couldn't complete that request. Please check your details and try again.",
    );
  });

  it("maps rate limits using the retry-after response header", () => {
    expect(
      getAuthErrorMessage({
        error: { status: 429, statusText: "Too Many Requests" },
        response: new Response(null, {
          status: 429,
          headers: { "X-Retry-After": "30" },
        }),
      }),
    ).toBe("Too many attempts. Please try again in about 30 seconds.");
  });

  it("maps unavailable services without showing implementation details", () => {
    expect(
      getAuthErrorMessage({
        error: { status: 503, message: "connect ECONNREFUSED database" },
      }),
    ).toBe(
      "The authentication service is temporarily unavailable. Please try again.",
    );
  });
});
