type AuthErrorContext = {
  error?: {
    code?: string;
    message?: string;
    status?: number;
    statusText?: string;
  };
  response?: Response;
};

export function getAuthErrorMessage({ error, response }: AuthErrorContext) {
  const status = error?.status ?? response?.status;

  if (error?.code === "INVALID_EMAIL_OR_PASSWORD") {
    return "Invalid email or password. Check your details and try again.";
  }

  if (error?.code === "INVALID_TOKEN") {
    return "This reset link is invalid or has expired. Request a new one and try again.";
  }

  if (error?.code === "PASSWORD_TOO_SHORT") {
    return "Password must be at least 8 characters.";
  }

  if (
    error?.code === "USER_ALREADY_EXISTS" ||
    error?.code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL"
  ) {
    return "We couldn't complete that request. Please check your details and try again.";
  }

  if (status === 429) {
    const retryAfter = response?.headers.get("X-Retry-After");
    const seconds = retryAfter && Number.parseInt(retryAfter, 10);

    return seconds && Number.isFinite(seconds)
      ? `Too many attempts. Please try again in about ${seconds} seconds.`
      : "Too many attempts. Please wait a moment and try again.";
  }

  if (status && status >= 500) {
    return "The authentication service is temporarily unavailable. Please try again.";
  }

  return "We couldn't complete that request. Please check your details and try again.";
}
