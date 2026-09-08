import { DEFAULT_REFRESH_INTERVAL_SECONDS } from "@feedline-monorepo/feed-ingestion";
import { relations, sql } from "drizzle-orm";
import {
  boolean,
  customType,
  foreignKey,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { user } from "./auth";

const instant = (name: string) => timestamp(name, { withTimezone: true });
const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });

export const feedHealth = pgEnum("feed_health", ["active", "stale", "error"]);
export const feedFetchOutcome = pgEnum("feed_fetch_outcome", [
  "success",
  "not_modified",
  "retryable_error",
  "permanent_error",
]);
export const itemIdentityKind = pgEnum("item_identity_kind", [
  "guid",
  "url",
  "fingerprint",
]);
export const activityEventType = pgEnum("activity_event_type", [
  "read",
  "unread",
  "reading_duration",
]);

export const feed = pgTable(
  "feed",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    canonicalUrl: text("canonical_url").notNull().unique(),
    title: text("title").notNull(),
    description: text("description"),
    siteUrl: text("site_url"),
    iconUrl: text("icon_url"),
    etag: text("etag"),
    lastModified: text("last_modified"),
    lastCheckedAt: instant("last_checked_at"),
    lastSuccessfulFetchAt: instant("last_successful_fetch_at"),
    nextFetchAt: instant("next_fetch_at"),
    retryAt: instant("retry_at"),
    failureCount: integer("failure_count").default(0).notNull(),
    health: feedHealth("health").default("active").notNull(),
    leaseToken: uuid("lease_token"),
    leaseExpiresAt: instant("lease_expires_at"),
    likelyPermanentFailureAt: instant("likely_permanent_failure_at"),
    orphanedAt: instant("orphaned_at"),
    createdAt: instant("created_at").defaultNow().notNull(),
    updatedAt: instant("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("feed_due_idx").on(table.nextFetchAt),
    index("feed_lease_recovery_idx").on(
      table.leaseExpiresAt,
      table.nextFetchAt,
    ),
    index("feed_orphaned_idx").on(table.orphanedAt),
  ],
);

export const feedItem = pgTable(
  "feed_item",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    feedId: uuid("feed_id")
      .notNull()
      .references(() => feed.id, { onDelete: "cascade" }),
    identityKind: itemIdentityKind("identity_kind").notNull(),
    identityValue: text("identity_value").notNull(),
    title: text("title").notNull(),
    summary: text("summary"),
    contentHtml: text("content_html"),
    author: text("author"),
    itemUrl: text("item_url"),
    publishedAt: instant("published_at"),
    receivedAt: instant("received_at").defaultNow().notNull(),
    searchVector: tsvector("search_vector").generatedAlwaysAs(
      sql`setweight(to_tsvector('public.feedline_search', coalesce(title, '')), 'A') || setweight(to_tsvector('public.feedline_search', coalesce(summary, '')), 'B')`,
    ),
  },
  (table) => [
    unique("feed_item_identity_unique").on(
      table.feedId,
      table.identityKind,
      table.identityValue,
    ),
    unique("feed_item_id_feed_unique").on(table.id, table.feedId),
    index("feed_item_feed_url_idx").on(table.feedId, table.itemUrl),
    index("feed_item_published_idx").on(
      table.feedId,
      table.publishedAt.desc().nullsLast(),
      table.id.desc(),
    ),
    index("feed_item_received_idx").on(
      table.feedId,
      table.receivedAt.desc(),
      table.id.desc(),
    ),
    index("feed_item_search_vector_idx").using("gin", table.searchVector),
  ],
);

export const feedFetchAttempt = pgTable(
  "feed_fetch_attempt",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    feedId: uuid("feed_id")
      .notNull()
      .references(() => feed.id, { onDelete: "cascade" }),
    startedAt: instant("started_at").notNull(),
    finishedAt: instant("finished_at"),
    outcome: feedFetchOutcome("outcome").notNull(),
    httpStatus: integer("http_status"),
    durationMs: integer("duration_ms"),
    responseBytes: integer("response_bytes"),
    parsedCount: integer("parsed_count"),
    insertedCount: integer("inserted_count"),
    updatedCount: integer("updated_count"),
    retryAt: instant("retry_at"),
    nextFetchAt: instant("next_fetch_at"),
    correlationId: uuid("correlation_id"),
    errorCategory: text("error_category"),
  },
  (table) => [
    index("feed_fetch_attempt_feed_started_idx").on(
      table.feedId,
      table.startedAt,
    ),
    index("feed_fetch_attempt_finished_idx").on(table.finishedAt),
  ],
);

export const category = pgTable(
  "category",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    normalizedName: text("normalized_name").notNull(),
    position: integer("position").notNull(),
    pendingDeleteAt: instant("pending_delete_at"),
    createdAt: instant("created_at").defaultNow().notNull(),
    updatedAt: instant("updated_at").defaultNow().notNull(),
  },
  (table) => [
    unique("category_owner_name_unique").on(
      table.ownerId,
      table.normalizedName,
    ),
    unique("category_owner_position_unique").on(table.ownerId, table.position),
    unique("category_owner_id_unique").on(table.ownerId, table.id),
    index("category_owner_position_idx").on(table.ownerId, table.position),
    index("category_pending_delete_idx")
      .on(table.pendingDeleteAt)
      .where(sql`${table.pendingDeleteAt} is not null`),
  ],
);

export const subscription = pgTable(
  "subscription",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    feedId: uuid("feed_id")
      .notNull()
      .references(() => feed.id, { onDelete: "restrict" }),
    categoryId: uuid("category_id").references(() => category.id, {
      onDelete: "set null",
    }),
    customTitle: text("custom_title"),
    createdAt: instant("created_at").defaultNow().notNull(),
    updatedAt: instant("updated_at").defaultNow().notNull(),
  },
  (table) => [
    unique("subscription_owner_feed_unique").on(table.ownerId, table.feedId),
    index("subscription_owner_category_feed_idx").on(
      table.ownerId,
      table.categoryId,
      table.feedId,
    ),
    foreignKey({
      columns: [table.ownerId, table.categoryId],
      foreignColumns: [category.ownerId, category.id],
      name: "subscription_owner_category_fk",
      // Drizzle cannot express PostgreSQL's column-specific SET NULL action
      // for a composite FK. The nullable scalar FK above handles category
      // deletion; migration 0007 applies SET NULL to category_id only while
      // this composite FK preserves owner/category isolation.
    }),
  ],
);

export const itemReadState = pgTable(
  "item_read_state",
  {
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => feedItem.id, { onDelete: "cascade" }),
    isRead: boolean("is_read").notNull(),
    readAt: instant("read_at"),
    operationId: uuid("operation_id"),
    updatedAt: instant("updated_at").defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.ownerId, table.itemId] }),
    index("item_read_state_owner_read_idx").on(
      table.ownerId,
      table.isRead,
      table.updatedAt,
    ),
  ],
);

export const bookmark = pgTable(
  "bookmark",
  {
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => feedItem.id, { onDelete: "cascade" }),
    createdAt: instant("created_at").defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.ownerId, table.itemId] }),
    index("bookmark_owner_created_idx").on(
      table.ownerId,
      table.createdAt.desc(),
      table.itemId.desc(),
    ),
  ],
);

export const userPreference = pgTable("user_preference", {
  ownerId: text("owner_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  layout: text("layout").default("standard").notNull(),
  refreshInterval: integer("refresh_interval")
    .default(DEFAULT_REFRESH_INTERVAL_SECONDS)
    .notNull(),
  timezone: text("timezone").default("UTC").notNull(),
  revision: integer("revision").default(0).notNull(),
  onboardingCompletedAt: instant("onboarding_completed_at"),
  createdAt: instant("created_at").defaultNow().notNull(),
  updatedAt: instant("updated_at").defaultNow().notNull(),
});

/**
 * When a reader was last here, and when the visit before this one ended.
 *
 * `lastActiveAt` advances while they are using Feedline. `previousVisitEndedAt`
 * is frozen for the length of a visit, which is what lets the digest describe
 * the same window on a reload as it did on arrival.
 *
 * Kept out of `user_preference` on purpose: that row is guarded by `revision`
 * and taken `for update` by `preferences.update`, and a write that happens on
 * every request has no business contending with an optimistic-concurrency
 * protocol.
 */
export const readerVisit = pgTable("reader_visit", {
  ownerId: text("owner_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  lastActiveAt: instant("last_active_at").notNull(),
  previousVisitEndedAt: instant("previous_visit_ended_at"),
  updatedAt: instant("updated_at").defaultNow().notNull(),
});

export const readingActivity = pgTable(
  "reading_activity",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => feedItem.id, { onDelete: "cascade" }),
    feedId: uuid("feed_id")
      .notNull()
      .references(() => feed.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id").references(() => category.id, {
      onDelete: "set null",
    }),
    eventType: activityEventType("event_type").notNull(),
    occurredAt: instant("occurred_at").notNull(),
    receivedAt: instant("received_at").defaultNow().notNull(),
    durationMs: integer("duration_ms"),
    idempotencyKey: uuid("idempotency_key").notNull(),
  },
  (table) => [
    unique("reading_activity_owner_idempotency_unique").on(
      table.ownerId,
      table.idempotencyKey,
    ),
    index("reading_activity_owner_occurred_idx").on(
      table.ownerId,
      table.occurredAt.desc(),
      table.id.desc(),
    ),
    index("reading_activity_owner_feed_occurred_idx").on(
      table.ownerId,
      table.feedId,
      table.occurredAt.desc(),
    ),
    foreignKey({
      columns: [table.itemId, table.feedId],
      foreignColumns: [feedItem.id, feedItem.feedId],
      name: "reading_activity_item_feed_fk",
    }),
    foreignKey({
      columns: [table.ownerId, table.categoryId],
      foreignColumns: [category.ownerId, category.id],
      name: "reading_activity_owner_category_fk",
    }),
  ],
);

export const feedRelations = relations(feed, ({ many }) => ({
  items: many(feedItem),
  subscriptions: many(subscription),
  fetchAttempts: many(feedFetchAttempt),
  activities: many(readingActivity),
}));

export const feedItemRelations = relations(feedItem, ({ one, many }) => ({
  feed: one(feed, { fields: [feedItem.feedId], references: [feed.id] }),
  readStates: many(itemReadState),
  bookmarks: many(bookmark),
  activities: many(readingActivity),
}));

export const categoryRelations = relations(category, ({ one, many }) => ({
  owner: one(user, { fields: [category.ownerId], references: [user.id] }),
  subscriptions: many(subscription),
  activities: many(readingActivity),
}));

export const subscriptionRelations = relations(subscription, ({ one }) => ({
  owner: one(user, { fields: [subscription.ownerId], references: [user.id] }),
  feed: one(feed, { fields: [subscription.feedId], references: [feed.id] }),
  category: one(category, {
    fields: [subscription.ownerId, subscription.categoryId],
    references: [category.ownerId, category.id],
  }),
}));

export const itemReadStateRelations = relations(itemReadState, ({ one }) => ({
  owner: one(user, { fields: [itemReadState.ownerId], references: [user.id] }),
  item: one(feedItem, {
    fields: [itemReadState.itemId],
    references: [feedItem.id],
  }),
}));

export const bookmarkRelations = relations(bookmark, ({ one }) => ({
  owner: one(user, { fields: [bookmark.ownerId], references: [user.id] }),
  item: one(feedItem, { fields: [bookmark.itemId], references: [feedItem.id] }),
}));

export const userPreferenceRelations = relations(userPreference, ({ one }) => ({
  owner: one(user, { fields: [userPreference.ownerId], references: [user.id] }),
}));

export const readerVisitRelations = relations(readerVisit, ({ one }) => ({
  owner: one(user, { fields: [readerVisit.ownerId], references: [user.id] }),
}));

export const readingActivityRelations = relations(
  readingActivity,
  ({ one }) => ({
    owner: one(user, {
      fields: [readingActivity.ownerId],
      references: [user.id],
    }),
    item: one(feedItem, {
      fields: [readingActivity.itemId],
      references: [feedItem.id],
    }),
    feed: one(feed, {
      fields: [readingActivity.feedId],
      references: [feed.id],
    }),
    category: one(category, {
      fields: [readingActivity.categoryId],
      references: [category.id],
    }),
  }),
);
