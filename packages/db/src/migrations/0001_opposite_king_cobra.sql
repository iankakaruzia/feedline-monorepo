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
ALTER TABLE "user" ADD COLUMN "last_active_at" timestamp with time zone;--> statement-breakpoint
