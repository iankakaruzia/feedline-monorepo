import { createFileRoute } from "@tanstack/react-router";

import RequestPasswordResetForm from "@/components/request-password-reset-form";

export const Route = createFileRoute("/forgot-password")({
  component: RequestPasswordResetForm,
});
