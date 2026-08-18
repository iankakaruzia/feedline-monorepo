import { describe, expect, it, vi } from "vitest";

import { createResendEmailSender } from "./resend";

describe("Resend password reset email sender", () => {
  it("sends an accessible reset message with the configured sender", async () => {
    const send = vi.fn().mockResolvedValue({
      data: { id: "email_123" },
      error: null,
    });
    const sender = createResendEmailSender({
      apiKey: "re_test_key",
      from: "Feedline <auth@ikro.app>",
      client: { emails: { send } },
    });

    await sender.sendPasswordResetEmail({
      recipient: "reader@example.com",
      resetUrl: "https://app.example/reset-password?token=secret",
    });

    expect(send).toHaveBeenCalledWith({
      from: "Feedline <auth@ikro.app>",
      to: "reader@example.com",
      subject: "Reset your Feedline password",
      text: expect.stringContaining(
        "https://app.example/reset-password?token=secret",
      ),
      html: expect.stringContaining(
        'href="https://app.example/reset-password?token=secret"',
      ),
    });
  });

  it("throws when Resend rejects the message", async () => {
    const sender = createResendEmailSender({
      apiKey: "re_test_key",
      from: "Feedline <auth@ikro.app>",
      client: {
        emails: {
          send: vi.fn().mockResolvedValue({
            data: null,
            error: { message: "domain not verified" },
          }),
        },
      },
    });

    await expect(
      sender.sendPasswordResetEmail({
        recipient: "reader@example.com",
        resetUrl: "https://app.example/reset-password?token=secret",
      }),
    ).rejects.toThrow("domain not verified");
  });
});
