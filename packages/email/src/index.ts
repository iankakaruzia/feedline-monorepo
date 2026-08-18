export type PasswordResetEmail = {
  recipient: string;
  resetUrl: string;
};

export interface TransactionalEmail {
  sendPasswordResetEmail(message: PasswordResetEmail): Promise<void>;
}

export { createResendEmailSender } from "./resend";
