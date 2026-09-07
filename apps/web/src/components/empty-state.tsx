import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
} from "@feedline-monorepo/ui/components/empty";
import { cn } from "@feedline-monorepo/ui/lib/utils";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/**
 * The one empty state in the app.
 *
 * Every empty screen answers two questions: why there is nothing here, and
 * what to do about it. The description carries the reason and the actions
 * carry the answer, so neither is optional by accident.
 *
 * The title is a real heading rather than the shared EmptyTitle, which renders
 * a div: these sit inside labelled regions where the outline has to hold up.
 * `headingLevel` picks the right depth — the dashboard's is the only heading in
 * its region, while the reader pane's sits under one.
 */
export function EmptyState({
  actions,
  className,
  description,
  headingLevel = 2,
  icon: Icon,
  title,
}: {
  actions?: ReactNode;
  className?: string;
  description: ReactNode;
  headingLevel?: 2 | 3;
  icon: LucideIcon;
  title: string;
}) {
  const Heading = headingLevel === 2 ? "h2" : "h3";

  return (
    <Empty className={cn("rounded-lg border border-dashed", className)}>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Icon aria-hidden="true" />
        </EmptyMedia>
        <Heading className="cn-font-heading font-medium text-lg tracking-tight">
          {title}
        </Heading>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      {actions ? (
        <EmptyContent>
          <div className="flex flex-wrap items-center justify-center gap-3">
            {actions}
          </div>
        </EmptyContent>
      ) : null}
    </Empty>
  );
}
