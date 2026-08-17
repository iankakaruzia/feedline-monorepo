CREATE INDEX "bookmark_owner_created_idx" ON "bookmark" USING btree ("owner_id","created_at" DESC NULLS LAST,"item_id" DESC NULLS LAST);
--> statement-breakpoint
CREATE INDEX "category_owner_position_idx" ON "category" USING btree ("owner_id","position");
--> statement-breakpoint
CREATE INDEX "feed_due_idx" ON "feed" USING btree ("next_fetch_at");
--> statement-breakpoint
CREATE INDEX "feed_lease_recovery_idx" ON "feed" USING btree ("lease_expires_at","next_fetch_at");
--> statement-breakpoint
CREATE INDEX "feed_orphaned_idx" ON "feed" USING btree ("orphaned_at");
--> statement-breakpoint
CREATE INDEX "feed_fetch_attempt_feed_started_idx" ON "feed_fetch_attempt" USING btree ("feed_id","started_at");
--> statement-breakpoint
CREATE INDEX "feed_fetch_attempt_finished_idx" ON "feed_fetch_attempt" USING btree ("finished_at");
--> statement-breakpoint
CREATE INDEX "feed_item_published_idx" ON "feed_item" USING btree ("feed_id","published_at" DESC NULLS LAST,"id" DESC NULLS LAST);
--> statement-breakpoint
CREATE INDEX "feed_item_received_idx" ON "feed_item" USING btree ("feed_id","received_at" DESC NULLS LAST,"id" DESC NULLS LAST);
--> statement-breakpoint
CREATE INDEX "feed_item_search_idx" ON "feed_item" USING gin ("search_document");
--> statement-breakpoint
CREATE INDEX "item_read_state_owner_read_idx" ON "item_read_state" USING btree ("owner_id","is_read","updated_at");
--> statement-breakpoint
CREATE INDEX "reading_activity_owner_occurred_idx" ON "reading_activity" USING btree ("owner_id","occurred_at" DESC NULLS LAST,"id" DESC NULLS LAST);
--> statement-breakpoint
CREATE INDEX "reading_activity_owner_feed_occurred_idx" ON "reading_activity" USING btree ("owner_id","feed_id","occurred_at" DESC NULLS LAST);
--> statement-breakpoint
CREATE INDEX "subscription_owner_category_feed_idx" ON "subscription" USING btree ("owner_id","category_id","feed_id");
