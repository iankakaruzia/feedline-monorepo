import { describe, expect, it } from "vitest";

import { buildSignUpPayload } from "./sign-up";

describe("sign up payload", () => {
  it("trims surrounding whitespace from the submitted name", () => {
    expect(
      buildSignUpPayload({
        email: "ada@example.com",
        password: "correct horse battery",
        name: "  Ada  ",
      }),
    ).toEqual({
      email: "ada@example.com",
      password: "correct horse battery",
      name: "Ada",
    });
  });

  it("leaves the email and password untouched", () => {
    expect(
      buildSignUpPayload({
        email: "ada@example.com",
        password: "  padded password  ",
        name: "Ada",
      }),
    ).toEqual({
      email: "ada@example.com",
      password: "  padded password  ",
      name: "Ada",
    });
  });
});
