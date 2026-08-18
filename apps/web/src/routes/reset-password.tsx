import { createFileRoute } from "@tanstack/react-router";
import z from "zod";

import ResetPasswordForm from "@/components/reset-password-form";

export const Route = createFileRoute("/reset-password")({
  validateSearch: z.object({
    token: z.string().optional(),
    error: z.string().optional(),
  }),
  component: RouteComponent,
});

function RouteComponent() {
  const { token, error } = Route.useSearch();

  if (error === "INVALID_TOKEN") {
    return <ResetPasswordForm />;
  }

  return <ResetPasswordForm token={token} />;
}
