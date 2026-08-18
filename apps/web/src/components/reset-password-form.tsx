import { Button } from "@feedline-monorepo/ui/components/button";
import { Input } from "@feedline-monorepo/ui/components/input";
import { Label } from "@feedline-monorepo/ui/components/label";
import { useForm } from "@tanstack/react-form";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import z from "zod";

import { authClient } from "@/lib/auth-client";
import { getAuthErrorMessage } from "@/lib/auth-errors";

export default function ResetPasswordForm({ token }: { token?: string }) {
  const [serverError, setServerError] = useState<string | null>(null);
  const [completed, setCompleted] = useState(false);

  const form = useForm({
    defaultValues: { password: "", confirmPassword: "" },
    onSubmit: async ({ value }) => {
      setServerError(null);

      await authClient.resetPassword(
        { newPassword: value.password, token: token ?? "" },
        {
          onSuccess: () => setCompleted(true),
          onError: (error) => setServerError(getAuthErrorMessage(error)),
        },
      );
    },
    validators: {
      onSubmit: z
        .object({
          password: z.string().min(8, "Password must be at least 8 characters"),
          confirmPassword: z.string(),
        })
        .refine((value) => value.password === value.confirmPassword, {
          message: "Passwords do not match",
          path: ["confirmPassword"],
        }),
    },
  });

  if (!token) {
    return (
      <div className="mx-auto mt-10 w-full max-w-md space-y-4 p-6">
        <h1 className="font-bold text-3xl">This reset link is not valid</h1>
        <p className="text-muted-foreground text-sm">
          Request a new password reset link and try again.
        </p>
        <Link to="/forgot-password" className="text-primary text-sm underline">
          Request a new link
        </Link>
      </div>
    );
  }

  if (completed) {
    return (
      <div className="mx-auto mt-10 w-full max-w-md space-y-4 p-6">
        <h1 className="font-bold text-3xl">Password updated</h1>
        <p className="text-muted-foreground text-sm">
          Your password has been reset. Sign in with your new password.
        </p>
        <Link to="/login" className="text-primary text-sm underline">
          Go to sign in
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto mt-10 w-full max-w-md p-6">
      <h1 className="mb-2 font-bold text-3xl">Choose a new password</h1>
      <p className="mb-6 text-muted-foreground text-sm">
        Use at least 8 characters. This reset link can only be used once.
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

        <form.Field name="password">
          {(field) => (
            <div className="space-y-2">
              <Label htmlFor={field.name}>New password</Label>
              <Input
                id={field.name}
                name={field.name}
                type="password"
                autoComplete="new-password"
                aria-invalid={field.state.meta.errors.length > 0}
                aria-describedby={`${field.name}-error password-guidance`}
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(event) => field.handleChange(event.target.value)}
              />
              <p
                id="password-guidance"
                className="text-muted-foreground text-sm"
              >
                Use at least 8 characters.
              </p>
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

        <form.Field name="confirmPassword">
          {(field) => (
            <div className="space-y-2">
              <Label htmlFor={field.name}>Confirm new password</Label>
              <Input
                id={field.name}
                name={field.name}
                type="password"
                autoComplete="new-password"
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
              {isSubmitting ? "Updating..." : "Update password"}
            </Button>
          )}
        </form.Subscribe>
      </form>
    </div>
  );
}
