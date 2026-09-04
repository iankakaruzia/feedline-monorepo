import type { AppRouter } from "@feedline-monorepo/api/routers/index";
import type { inferRouterOutputs } from "@trpc/server";
import {
  ItemTitle,
  LINK_CLASSES,
  SourceIcon,
  UnreadDot,
} from "@/components/feed-item-row";
import { HighlightedText } from "@/components/highlighted-text";
import { formatFeedDate, getSourceTitle } from "@/lib/feed-items";
import { stripHighlight } from "@/lib/search-highlight";

export type SearchResult =
  inferRouterOutputs<AppRouter>["ingestion"]["searchItems"]["items"][number];

export const SEARCH_ROW_INTRINSIC_SIZE = "0 148px";

/**
 * One search hit, laid out like a standard feed row so results read the same way the
 * list does, with matched terms marked in the title and the excerpt.
 */
export function SearchResultRow({
  item,
  index,
  iconFailed,
  onIconError,
  onReadStateChange,
}: {
  item: SearchResult;
  index: number;
  iconFailed: boolean;
  onIconError: () => void;
  onReadStateChange: (isRead: boolean) => void;
}) {
  const date = formatFeedDate(item.publishedAt ?? item.receivedAt);
  const sourceTitle = getSourceTitle(null, item.sourceTitle);
  const title = item.title || "Untitled item";
  const excerpt = stripHighlight(item.summaryHighlight);

  return (
    <li
      className={`grid grid-cols-[0.5rem_1.75rem_minmax(0,1fr)] gap-3 py-5 sm:grid-cols-[0.5rem_7rem_minmax(0,1fr)_auto] sm:gap-5 ${item.isRead ? "text-muted-foreground" : ""}`}
      data-item-id={item.id}
      style={{
        contentVisibility: "auto",
        containIntrinsicSize: SEARCH_ROW_INTRINSIC_SIZE,
      }}
    >
      <UnreadDot isRead={item.isRead} />
      <div className="flex items-start justify-center pt-1 sm:justify-start">
        <SourceIcon
          iconFailed={iconFailed}
          index={index}
          item={item}
          onIconError={onIconError}
          size={20}
        />
      </div>
      <div className="min-w-0">
        <p className="truncate font-medium text-primary text-xs uppercase tracking-[0.12em]">
          {sourceTitle}
        </p>
        <h2 className="mt-2 text-base leading-snug sm:text-lg" title={title}>
          <ItemTitle
            className={`${LINK_CLASSES} ${item.isRead ? "font-normal" : "font-medium text-foreground"}`}
            destination={{}}
            isSelected={false}
            item={item}
            onReadStateChange={onReadStateChange}
          >
            <HighlightedText value={item.titleHighlight || title} />
          </ItemTitle>
        </h2>
        {excerpt ? (
          <p className="mt-2 line-clamp-2 text-sm leading-relaxed">
            <HighlightedText value={item.summaryHighlight} />
          </p>
        ) : null}
        <span className="sr-only">{item.isRead ? "Read" : "Unread"}</span>
        <button
          aria-label={
            item.isRead ? `Mark ${title} as unread` : `Mark ${title} as read`
          }
          className="mt-3 inline-flex min-h-11 items-center rounded-md border px-3 font-medium text-xs hover:bg-muted"
          onClick={() => onReadStateChange(!item.isRead)}
          type="button"
        >
          {item.isRead ? "Mark unread" : "Mark read"}
        </button>
      </div>
      <time
        className="col-start-3 text-muted-foreground text-xs tabular-nums sm:col-start-auto sm:pt-1 sm:text-right"
        dateTime={new Date(item.publishedAt ?? item.receivedAt).toISOString()}
        title={date.full}
      >
        <span className="sr-only">{date.full}</span>
        {date.relative}
      </time>
    </li>
  );
}
