import { createFileRoute, Outlet } from "@tanstack/react-router";
import { z } from "zod";

export const Route = createFileRoute("/_auth/dashboard")({
  validateSearch: z
    .object({
      category: z.uuid().optional(),
      feed: z.uuid().optional(),
    })
    .refine(({ category, feed }) => !(category && feed), {
      message: "Choose a category or feed, not both",
    }),
  component: () => <Outlet />,
});
