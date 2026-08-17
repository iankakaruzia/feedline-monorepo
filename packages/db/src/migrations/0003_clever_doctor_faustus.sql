DROP INDEX "bookmark_owner_created_idx";
--> statement-breakpoint
DROP INDEX "feed_item_published_idx";
--> statement-breakpoint
DROP INDEX "feed_item_received_idx";
--> statement-breakpoint
DROP INDEX "reading_activity_owner_occurred_idx";
--> statement-breakpoint
DROP INDEX "reading_activity_owner_feed_occurred_idx";
--> statement-breakpoint
CREATE INDEX "bookmark_owner_created_idx" ON "bookmark" USING btree ("owner_id","created_at" DESC NULLS LAST,"item_id" DESC NULLS LAST);
--> statement-breakpoint
CREATE INDEX "feed_item_published_idx" ON "feed_item" USING btree ("feed_id","published_at" DESC NULLS LAST,"id" DESC NULLS LAST);
--> statement-breakpoint
CREATE INDEX "feed_item_received_idx" ON "feed_item" USING btree ("feed_id","received_at" DESC NULLS LAST,"id" DESC NULLS LAST);
--> statement-breakpoint
CREATE INDEX "reading_activity_owner_occurred_idx" ON "reading_activity" USING btree ("owner_id","occurred_at" DESC NULLS LAST,"id" DESC NULLS LAST);
--> statement-breakpoint
CREATE INDEX "reading_activity_owner_feed_occurred_idx" ON "reading_activity" USING btree ("owner_id","feed_id","occurred_at" DESC NULLS LAST);
--> statement-breakpoint
