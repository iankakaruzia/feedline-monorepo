import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { useId } from "react";

import { FeedItemRow } from "@/components/feed-item-row";
import { describeSectionCount } from "@/lib/digest";
import type { FeedItemDestination } from "@/lib/feed-items";
import type { FeedRowVariant } from "@/lib/layout-preference";

type DigestItem = Parameters<typeof FeedItemRow>[0]["item"];

export type DigestSectionData = {
  categoryId: string | null;
  name: string;
  newItemCount: number;
  items: DigestItem[];
};

/**
 * One category's share of the digest.
 *
 * The header carries both numbers on purpose: what the section shows, and how
 * much it was drawn from. The second is what makes the link out honest — the
 * rest of the category is one click away, not hidden.
 */
export function DigestSection({
  section,
  variant,
  failedIcons,
  onIconError,
  onReadStateChange,
  onBookmarkChange,
}: {
  section: DigestSectionData;
  variant: FeedRowVariant;
  failedIcons: Set<string>;
  onIconError: (itemId: string) => void;
  onReadStateChange: (itemId: string, isRead: boolean) => void;
  onBookmarkChange: (itemId: string, isBookmarked: boolean) => void;
}) {
  const headingId = useId();
  // Reading on from a digest row stays inside the category it came from, so
  // next and previous walk the same list the link below opens. Uncategorized
  // is an absence rather than a category and the reading list has no
  // destination for it, so it falls back to All Items — the narrowest scope
  // that contains every one of those articles.
  const destination: FeedItemDestination = section.categoryId
    ? { categoryId: section.categoryId }
    : {};

  return (
    <section aria-labelledby={headingId}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="font-medium text-lg tracking-tight" id={headingId}>
          {section.name}
        </h2>
        <p className="flex items-center gap-3 text-muted-foreground text-sm">
          <span className="tabular-nums">
            {describeSectionCount(section.items.length, section.newItemCount)}
          </span>
          <Link
            className="inline-flex items-center gap-1 font-medium text-foreground underline underline-offset-4 hover:text-primary"
            search={section.categoryId ? { category: section.categoryId } : {}}
            to="/dashboard"
          >
            {section.categoryId ? (
              <>
                See all
                <span className="sr-only">
                  {" "}
                  {section.newItemCount} in {section.name}
                </span>
              </>
            ) : (
              // "See all" would be a promise this link cannot keep, so it says
              // where it actually goes.
              "Browse all items"
            )}
            <ArrowRight aria-hidden="true" size={14} />
          </Link>
        </p>
      </div>

      <ul className="@container mt-3 divide-y divide-border border-y">
        {section.items.map((item, index) => (
          <FeedItemRow
            destination={destination}
            iconFailed={failedIcons.has(item.id)}
            index={index}
            item={item}
            key={item.id}
            onBookmarkChange={(isBookmarked) =>
              onBookmarkChange(item.id, isBookmarked)
            }
            onIconError={() => onIconError(item.id)}
            onReadStateChange={(isRead) => onReadStateChange(item.id, isRead)}
            variant={variant}
          />
        ))}
      </ul>
    </section>
  );
}
