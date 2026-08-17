CREATE TYPE "public"."activity_event_type" AS ENUM('read', 'unread', 'reading_duration');--> statement-breakpoint
CREATE TYPE "public"."feed_fetch_outcome" AS ENUM('success', 'not_modified', 'retryable_error', 'permanent_error');--> statement-breakpoint
CREATE TYPE "public"."feed_health" AS ENUM('active', 'stale', 'error');--> statement-breakpoint
CREATE TYPE "public"."item_identity_kind" AS ENUM('guid', 'url', 'fingerprint');--> statement-breakpoint
CREATE TABLE "bookmark" (
	"owner_id" text NOT NULL,
	"item_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bookmark_owner_id_item_id_pk" PRIMARY KEY("owner_id","item_id")
);
--> statement-breakpoint
CREATE TABLE "category" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"name" text NOT NULL,
	"normalized_name" text NOT NULL,
	"position" integer NOT NULL,
	"pending_delete_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "category_owner_name_unique" UNIQUE("owner_id","normalized_name"),
	CONSTRAINT "category_owner_position_unique" UNIQUE("owner_id","position"),
	CONSTRAINT "category_owner_id_unique" UNIQUE("owner_id","id")
);
--> statement-breakpoint
CREATE TABLE "feed" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"canonical_url" text NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"site_url" text,
	"icon_url" text,
	"etag" text,
	"last_modified" text,
	"last_checked_at" timestamp with time zone,
	"last_successful_fetch_at" timestamp with time zone,
	"next_fetch_at" timestamp with time zone,
	"retry_at" timestamp with time zone,
	"failure_count" integer DEFAULT 0 NOT NULL,
	"health" "feed_health" DEFAULT 'active' NOT NULL,
	"lease_token" uuid,
	"lease_expires_at" timestamp with time zone,
	"likely_permanent_failure_at" timestamp with time zone,
	"orphaned_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "feed_canonical_url_unique" UNIQUE("canonical_url")
);
--> statement-breakpoint
CREATE TABLE "feed_fetch_attempt" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"feed_id" uuid NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	"outcome" "feed_fetch_outcome" NOT NULL,
	"http_status" integer,
	"duration_ms" integer,
	"response_bytes" integer,
	"parsed_count" integer,
	"inserted_count" integer,
	"updated_count" integer,
	"retry_at" timestamp with time zone,
	"next_fetch_at" timestamp with time zone,
	"correlation_id" uuid,
	"error_category" text
);
--> statement-breakpoint
CREATE TABLE "feed_item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"feed_id" uuid NOT NULL,
	"identity_kind" "item_identity_kind" NOT NULL,
	"identity_value" text NOT NULL,
	"title" text NOT NULL,
	"summary" text,
	"content_html" text,
	"author" text,
	"item_url" text,
	"published_at" timestamp with time zone,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"search_document" "tsvector" GENERATED ALWAYS AS (to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(summary, ''))) STORED,
	CONSTRAINT "feed_item_identity_unique" UNIQUE("feed_id","identity_kind","identity_value")
);
--> statement-breakpoint
CREATE TABLE "item_read_state" (
	"owner_id" text NOT NULL,
	"item_id" uuid NOT NULL,
	"is_read" boolean NOT NULL,
	"read_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "item_read_state_owner_id_item_id_pk" PRIMARY KEY("owner_id","item_id")
);
--> statement-breakpoint
CREATE TABLE "reading_activity" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"item_id" uuid NOT NULL,
	"feed_id" uuid NOT NULL,
	"category_id" uuid,
	"event_type" "activity_event_type" NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"duration_ms" integer,
	"idempotency_key" uuid NOT NULL,
	CONSTRAINT "reading_activity_owner_idempotency_unique" UNIQUE("owner_id","idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "subscription" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"feed_id" uuid NOT NULL,
	"category_id" uuid,
	"custom_title" text,
	"refresh_interval" integer DEFAULT 1800 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subscription_owner_feed_unique" UNIQUE("owner_id","feed_id")
);
--> statement-breakpoint
CREATE TABLE "user_preference" (
	"owner_id" text PRIMARY KEY NOT NULL,
	"layout" text DEFAULT 'comfortable' NOT NULL,
	"refresh_interval" integer DEFAULT 1800 NOT NULL,
	"timezone" text DEFAULT 'UTC' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
UPDATE "user" SET "is_anonymous" = false WHERE "is_anonymous" IS NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "last_active_at" timestamp with time zone;--> statement-breakpoint
UPDATE "user" SET "last_active_at" = COALESCE("updated_at" AT TIME ZONE 'UTC', "created_at" AT TIME ZONE 'UTC', now()) WHERE "last_active_at" IS NULL;--> statement-breakpoint
ALTER TABLE "user" ALTER COLUMN "is_anonymous" SET DEFAULT false;--> statement-breakpoint
ALTER TABLE "user" ALTER COLUMN "is_anonymous" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ALTER COLUMN "last_active_at" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "user" ALTER COLUMN "last_active_at" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "bookmark" ADD CONSTRAINT "bookmark_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookmark" ADD CONSTRAINT "bookmark_item_id_feed_item_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."feed_item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "category" ADD CONSTRAINT "category_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feed_fetch_attempt" ADD CONSTRAINT "feed_fetch_attempt_feed_id_feed_id_fk" FOREIGN KEY ("feed_id") REFERENCES "public"."feed"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feed_item" ADD CONSTRAINT "feed_item_feed_id_feed_id_fk" FOREIGN KEY ("feed_id") REFERENCES "public"."feed"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_read_state" ADD CONSTRAINT "item_read_state_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_read_state" ADD CONSTRAINT "item_read_state_item_id_feed_item_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."feed_item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reading_activity" ADD CONSTRAINT "reading_activity_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reading_activity" ADD CONSTRAINT "reading_activity_item_id_feed_item_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."feed_item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reading_activity" ADD CONSTRAINT "reading_activity_feed_id_feed_id_fk" FOREIGN KEY ("feed_id") REFERENCES "public"."feed"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reading_activity" ADD CONSTRAINT "reading_activity_category_id_category_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."category"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription" ADD CONSTRAINT "subscription_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription" ADD CONSTRAINT "subscription_feed_id_feed_id_fk" FOREIGN KEY ("feed_id") REFERENCES "public"."feed"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription" ADD CONSTRAINT "subscription_owner_category_fk" FOREIGN KEY ("owner_id","category_id") REFERENCES "public"."category"("owner_id","id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_preference" ADD CONSTRAINT "user_preference_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bookmark_owner_created_idx" ON "bookmark" USING btree ("owner_id","created_at","item_id");--> statement-breakpoint
CREATE INDEX "category_owner_position_idx" ON "category" USING btree ("owner_id","position");--> statement-breakpoint
CREATE INDEX "feed_due_idx" ON "feed" USING btree ("next_fetch_at");--> statement-breakpoint
CREATE INDEX "feed_lease_recovery_idx" ON "feed" USING btree ("lease_expires_at","next_fetch_at");--> statement-breakpoint
CREATE INDEX "feed_orphaned_idx" ON "feed" USING btree ("orphaned_at");--> statement-breakpoint
CREATE INDEX "feed_fetch_attempt_feed_started_idx" ON "feed_fetch_attempt" USING btree ("feed_id","started_at");--> statement-breakpoint
CREATE INDEX "feed_fetch_attempt_finished_idx" ON "feed_fetch_attempt" USING btree ("finished_at");--> statement-breakpoint
CREATE INDEX "feed_item_published_idx" ON "feed_item" USING btree ("feed_id","published_at","id");--> statement-breakpoint
CREATE INDEX "feed_item_received_idx" ON "feed_item" USING btree ("feed_id","received_at","id");--> statement-breakpoint
CREATE INDEX "feed_item_search_idx" ON "feed_item" USING gin ("search_document");--> statement-breakpoint
CREATE INDEX "item_read_state_owner_read_idx" ON "item_read_state" USING btree ("owner_id","is_read","updated_at");--> statement-breakpoint
CREATE INDEX "reading_activity_owner_occurred_idx" ON "reading_activity" USING btree ("owner_id","occurred_at","id");--> statement-breakpoint
CREATE INDEX "reading_activity_owner_feed_occurred_idx" ON "reading_activity" USING btree ("owner_id","feed_id","occurred_at");--> statement-breakpoint
CREATE INDEX "subscription_owner_category_feed_idx" ON "subscription" USING btree ("owner_id","category_id","feed_id");
