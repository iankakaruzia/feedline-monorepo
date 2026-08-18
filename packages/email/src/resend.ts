import { Resend } from "resend";

import type { PasswordResetEmail, TransactionalEmail } from "./index";

type ResendClient = {
  emails: Pick<Resend["emails"], "send">;
};

type ResendEmailSenderOptions = {
  apiKey: string;
  from: string;
  client?: ResendClient;
};

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function createResendEmailSender({
  apiKey,
  from,
  client = new Resend(apiKey),
}: ResendEmailSenderOptions): TransactionalEmail {
  return {
    async sendPasswordResetEmail({ recipient, resetUrl }: PasswordResetEmail) {
      const safeResetUrl = escapeHtml(resetUrl);
      const { error } = await client.emails.send({
        from,
        to: recipient,
        subject: "Reset your Feedline password",
        text: `Reset your Feedline password by opening this link:\n\n${resetUrl}\n\nThis link expires in one hour and can only be used once.`,
        html: `<html><body><h1>Reset your Feedline password</h1><p>Use the link below to choose a new password. This link expires in one hour and can only be used once.</p><p><a href="${safeResetUrl}">Reset your password</a></p><p>If you did not request this, you can ignore this email.</p></body></html>`,
      });

      if (error) {
        throw new Error(error.message);
      }
    },
  };
}
