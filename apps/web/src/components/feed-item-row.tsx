import type { AppRouter } from "@feedline-monorepo/api/routers/index";
import { Link } from "@tanstack/react-router";
import type { inferRouterOutputs } from "@trpc/server";
import { Bookmark, Check, Globe2, Undo2 } from "lucide-react";
import { HighlightedText } from "@/components/highlighted-text";
import { getBookmarkLabel } from "@/lib/bookmarks";
import {
  type FeedItemDestination,
  formatFeedDate,
  getExcerpt,
  getFeedItemLink,
  getSourceTitle,
} from "@/lib/feed-items";
import type { FeedRowVariant } from "@/lib/layout-preference";
import {
  ITEM_ROW_CURSOR_CLASSES,
  itemRowProps,
} from "@/lib/use-item-shortcuts";

type FeedItem =
  inferRouterOutputs<AppRouter>["ingestion"]["items"]["items"][number];

export const ROW_INTRINSIC_SIZE: Record<FeedRowVariant, string> = {
  standard: "0 148px",
  compact: "0 56px",
};

/**
 * Server-delimited text with matched terms marked. Present on search results and on
 * saved items while a search is active; absent on the plain item list, which falls
 * back to the item's own title and summary.
 */
export type RowHighlight = {
  titleHighlight: string;
  summaryHighlight: string;
};

export type FeedItemRowProps = {
  item: FeedItem;
  destination: FeedItemDestination;
  index: number;
  variant: FeedRowVariant;
  isSelected?: boolean;
  iconFailed: boolean;
  highlight?: RowHighlight;
  onIconError: () => void;
  onReadStateChange: (isRead: boolean) => void;
  onBookmarkChange: (isBookmarked: boolean) => void;
};

export function FeedItemRow(props: FeedItemRowProps) {
  return props.variant === "compact" ? (
    <CompactRow {...props} />
  ) : (
    <StandardRow {...props} />
  );
}

export function UnreadDot({ isRead }: { isRead: boolean }) {
  return (
    <span aria-hidden="true" className="flex w-2 shrink-0 justify-center pt-2">
      {isRead ? null : (
        <span className="size-2 rounded-full bg-unread-indicator" />
      )}
    </span>
  );
}

export function SourceIcon({
  item,
  index,
  iconFailed,
  onIconError,
  size,
}: {
  item: Pick<FeedItem, "iconUrl">;
  index: number;
  iconFailed: boolean;
  onIconError: () => void;
  size: number;
}) {
  if (!item.iconUrl || iconFailed) {
    return (
      <Globe2
        aria-hidden="true"
        className="text-muted-foreground"
        size={size}
      />
    );
  }
  return (
    <img
      alt=""
      className="rounded object-contain"
      height={size}
      loading={index < 10 ? "eager" : "lazy"}
      onError={onIconError}
      src={item.iconUrl}
      width={size}
    />
  );
}

/**
 * The save toggle. A pressed toggle button rather than two swapped buttons, so a
 * screen reader hears the state change on the control the reader just activated
 * instead of having to find a replacement.
 */
export function BookmarkButton({
  title,
  isBookmarked,
  onChange,
  className = "",
  showLabel = false,
  size = 16,
}: {
  title: string;
  isBookmarked: boolean;
  onChange: (isBookmarked: boolean) => void;
  className?: string;
  showLabel?: boolean;
  size?: number;
}) {
  return (
    <button
      aria-label={getBookmarkLabel(title, isBookmarked, {
        hasVisibleText: showLabel,
      })}
      aria-pressed={isBookmarked}
      data-item-save=""
      className={
        className ||
        `inline-flex size-11 shrink-0 items-center justify-center rounded-md hover:bg-muted ${
          isBookmarked
            ? "text-primary"
            : "text-muted-foreground hover:text-foreground"
        }`
      }
      onClick={() => onChange(!isBookmarked)}
      type="button"
    >
      <Bookmark
        aria-hidden="true"
        className={isBookmarked ? "fill-current" : undefined}
        size={size}
      />
      {showLabel ? <span>{isBookmarked ? "Saved" : "Save"}</span> : null}
    </button>
  );
}

/**
 * The item's title as a link to wherever the item can be read. `children` replaces
 * the plain title text when the caller has richer content to render, such as a search
 * result's highlighted terms.
 */
export function ItemTitle({
  item,
  destination,
  isSelected,
  className,
  onReadStateChange,
  children,
}: {
  item: Pick<FeedItem, "id" | "title" | "isRead" | "hasContent" | "itemUrl">;
  destination: FeedItemDestination;
  isSelected: boolean;
  className: string;
  onReadStateChange: (isRead: boolean) => void;
  children?: React.ReactNode;
}) {
  const title = children ?? (item.title || "Untitled item");
  const itemLink = getFeedItemLink(item);
  const markRead = () => {
    if (!item.isRead) onReadStateChange(true);
  };

  if (itemLink.type === "internal") {
    return (
      <Link
        aria-current={isSelected ? "true" : undefined}
        className={className}
        data-item-open=""
        onClick={markRead}
        params={{ itemId: itemLink.itemId }}
        search={{
          category: destination.categoryId,
          feed: destination.feedId,
          uncategorized: destination.uncategorized,
        }}
        to={itemLink.to}
      >
        {title}
      </Link>
    );
  }

  if (itemLink.href) {
    return (
      <a
        className={className}
        data-item-open=""
        href={itemLink.href}
        rel="noopener noreferrer"
        onClick={markRead}
        target="_blank"
      >
        {title}
      </a>
    );
  }

  return <span className={className}>{title}</span>;
}

function readStateLabel(item: FeedItem) {
  const title = item.title || "Untitled item";
  return item.isRead ? `Mark ${title} as unread` : `Mark ${title} as read`;
}

export const LINK_CLASSES =
  "underline decoration-transparent underline-offset-4 transition-[color,text-decoration-color] hover:text-primary hover:decoration-current";

/** The title node: marked terms while searching, plain text otherwise. */
function titleContent(item: FeedItem, highlight: RowHighlight | undefined) {
  const fallback = item.title || "Untitled item";
  if (!highlight) return fallback;
  return <HighlightedText value={highlight.titleHighlight || fallback} />;
}

function StandardRow({
  item,
  destination,
  index,
  isSelected = false,
  iconFailed,
  highlight,
  onIconError,
  onReadStateChange,
  onBookmarkChange,
}: FeedItemRowProps) {
  const date = formatFeedDate(item.publishedAt ?? item.receivedAt);
  const sourceTitle = getSourceTitle(null, item.sourceTitle);
  const excerpt = highlight ? highlight.summaryHighlight : null;

  return (
    <li
      {...itemRowProps(item.id)}
      className={`grid grid-cols-[0.5rem_1.75rem_minmax(0,1fr)] gap-3 py-5 sm:grid-cols-[0.5rem_7rem_minmax(0,1fr)_auto] sm:gap-5 ${ITEM_ROW_CURSOR_CLASSES} ${item.isRead ? "text-muted-foreground" : ""}`}
      style={{
        contentVisibility: "auto",
        containIntrinsicSize: ROW_INTRINSIC_SIZE.standard,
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
        <h2 className="mt-2 text-base leading-snug sm:text-lg">
          <ItemTitle
            className={`${LINK_CLASSES} ${item.isRead ? "font-normal" : "font-medium text-foreground"}`}
            destination={destination}
            isSelected={isSelected}
            item={item}
            onReadStateChange={onReadStateChange}
          >
            {titleContent(item, highlight)}
          </ItemTitle>
        </h2>
        {highlight ? (
          excerpt ? (
            <p className="mt-2 line-clamp-2 text-sm leading-relaxed">
              <HighlightedText value={excerpt} />
            </p>
          ) : null
        ) : (
          <p className="mt-2 line-clamp-2 text-sm leading-relaxed">
            {getExcerpt(item.summary)}
          </p>
        )}
        <span className="sr-only">{item.isRead ? "Read" : "Unread"}</span>
        <span className="sr-only">
          {item.isBookmarked ? "Saved" : "Not saved"}
        </span>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            aria-label={readStateLabel(item)}
            data-item-read=""
            className="inline-flex min-h-11 items-center rounded-md border px-3 font-medium text-xs hover:bg-muted"
            onClick={() => onReadStateChange(!item.isRead)}
            type="button"
          >
            {item.isRead ? "Mark unread" : "Mark read"}
          </button>
          <BookmarkButton
            isBookmarked={item.isBookmarked}
            onChange={onBookmarkChange}
            title={item.title}
          />
        </div>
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

function CompactRow({
  item,
  destination,
  index,
  isSelected = false,
  iconFailed,
  highlight,
  onIconError,
  onReadStateChange,
  onBookmarkChange,
}: FeedItemRowProps) {
  const date = formatFeedDate(item.publishedAt ?? item.receivedAt);
  const sourceTitle = getSourceTitle(null, item.sourceTitle);

  return (
    <li
      {...itemRowProps(item.id)}
      className={`relative flex min-h-11 items-start @lg:items-center gap-2.5 py-2 pl-3 ${ITEM_ROW_CURSOR_CLASSES} ${isSelected ? "bg-accent" : ""} ${item.isRead ? "text-muted-foreground" : ""}`}
      style={{
        contentVisibility: "auto",
        containIntrinsicSize: ROW_INTRINSIC_SIZE.compact,
      }}
    >
      {isSelected ? (
        <span
          aria-hidden="true"
          className="absolute inset-y-0 left-0 w-0.5 bg-primary"
        />
      ) : null}
      <UnreadDot isRead={item.isRead} />
      <span className="flex shrink-0 items-center @lg:pt-0 pt-1.5">
        <SourceIcon
          iconFailed={iconFailed}
          index={index}
          item={item}
          onIconError={onIconError}
          size={16}
        />
      </span>
      <div className="flex min-w-0 flex-1 @lg:flex-row flex-col @lg:items-baseline @lg:gap-3 gap-0.5">
        <p className="@lg:w-28 @lg:shrink-0 truncate font-medium text-primary text-xs uppercase tracking-[0.12em]">
          {sourceTitle}
        </p>
        <h2 className="min-w-0 @lg:flex-1 truncate text-sm leading-snug">
          <ItemTitle
            className={`${LINK_CLASSES} ${item.isRead ? "font-normal" : "font-medium text-foreground"}`}
            destination={destination}
            isSelected={isSelected}
            item={item}
            onReadStateChange={onReadStateChange}
          >
            {titleContent(item, highlight)}
          </ItemTitle>
        </h2>
        <span className="sr-only">{item.isRead ? "Read" : "Unread"}</span>
        <span className="sr-only">
          {item.isBookmarked ? "Saved" : "Not saved"}
        </span>
      </div>
      <time
        className="shrink-0 @lg:pt-0 pt-1.5 text-muted-foreground text-xs tabular-nums"
        dateTime={new Date(item.publishedAt ?? item.receivedAt).toISOString()}
        title={date.full}
      >
        <span className="sr-only">{date.full}</span>
        {date.relative}
      </time>
      <BookmarkButton
        isBookmarked={item.isBookmarked}
        onChange={onBookmarkChange}
        title={item.title}
      />
      <button
        aria-label={readStateLabel(item)}
        data-item-read=""
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
        onClick={() => onReadStateChange(!item.isRead)}
        type="button"
      >
        {item.isRead ? (
          <Undo2 aria-hidden="true" size={16} />
        ) : (
          <Check aria-hidden="true" size={16} />
        )}
      </button>
    </li>
  );
}
