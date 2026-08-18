import { Button } from "@feedline-monorepo/ui/components/button";
import { Input } from "@feedline-monorepo/ui/components/input";
import { Label } from "@feedline-monorepo/ui/components/label";
import { useForm } from "@tanstack/react-form";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import z from "zod";

import { authClient } from "@/lib/auth-client";
import { getAuthErrorMessage } from "@/lib/auth-errors";

export default function RequestPasswordResetForm() {
  const [submitted, setSubmitted] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const form = useForm({
    defaultValues: { email: "" },
    onSubmit: async ({ value }) => {
      setServerError(null);

      await authClient.requestPasswordReset(
        {
          email: value.email,
          redirectTo: `${window.location.origin}/reset-password`,
        },
        {
          onSuccess: () => setSubmitted(true),
          onError: (error) => setServerError(getAuthErrorMessage(error)),
        },
      );
    },
    validators: {
      onSubmit: z.object({ email: z.email("Invalid email address") }),
    },
  });

  if (submitted) {
    return (
      <div className="mx-auto mt-10 w-full max-w-md space-y-4 p-6">
        <h1 className="font-bold text-3xl">Check your email</h1>
        <p className="text-muted-foreground text-sm">
          If an account matches that email, reset instructions are on the way.
          The link expires in one hour and can only be used once.
        </p>
        <Link to="/login" className="text-primary text-sm underline">
          Return to sign in
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto mt-10 w-full max-w-md p-6">
      <h1 className="mb-2 font-bold text-3xl">Reset your password</h1>
      <p className="mb-6 text-muted-foreground text-sm">
        Enter your email and we will send instructions if an account matches it.
      </p>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation();
          form.handleSubmit();
        }}
        className="space-y-4"
      >
        {serverError ? (
          <div
            role="alert"
            aria-live="polite"
            className="text-destructive text-sm"
          >
            {serverError}
          </div>
        ) : null}

        <form.Field name="email">
          {(field) => (
            <div className="space-y-2">
              <Label htmlFor={field.name}>Email</Label>
              <Input
                id={field.name}
                name={field.name}
                type="email"
                autoComplete="email"
                aria-invalid={field.state.meta.errors.length > 0}
                aria-describedby={`${field.name}-error`}
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(event) => field.handleChange(event.target.value)}
              />
              <div id={`${field.name}-error`} aria-live="polite">
                {field.state.meta.errors.map((error) => (
                  <p key={error?.message} className="text-destructive text-sm">
                    {error?.message}
                  </p>
                ))}
              </div>
            </div>
          )}
        </form.Field>

        <form.Subscribe
          selector={(state) => ({
            canSubmit: state.canSubmit,
            isSubmitting: state.isSubmitting,
          })}
        >
          {({ canSubmit, isSubmitting }) => (
            <Button
              type="submit"
              className="w-full"
              disabled={!canSubmit || isSubmitting}
            >
              {isSubmitting ? "Sending..." : "Send reset instructions"}
            </Button>
          )}
        </form.Subscribe>
      </form>

      <div className="mt-4 text-center">
        <Link to="/login" className="text-primary text-sm underline">
          Return to sign in
        </Link>
      </div>
    </div>
  );
}
