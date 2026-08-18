import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import z from "zod";

import SignInForm from "@/components/sign-in-form";
import SignUpForm from "@/components/sign-up-form";

export const Route = createFileRoute("/login")({
  validateSearch: z.object({
    returnTo: z.preprocess(
      (value) => (typeof value === "string" ? value : undefined),
      z.string().optional(),
    ),
  }),
  component: RouteComponent,
});

function RouteComponent() {
  const { returnTo } = Route.useSearch();
  const [showSignIn, setShowSignIn] = useState(true);

  return showSignIn ? (
    <SignInForm
      returnTo={returnTo}
      onSwitchToSignUp={() => setShowSignIn(false)}
    />
  ) : (
    <SignUpForm
      returnTo={returnTo}
      onSwitchToSignIn={() => setShowSignIn(true)}
    />
  );
}
