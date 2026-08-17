ALTER TABLE "subscription" DROP CONSTRAINT "subscription_owner_category_fk";
--> statement-breakpoint
ALTER TABLE "feed_item" ADD CONSTRAINT "feed_item_id_feed_unique" UNIQUE("id","feed_id");
--> statement-breakpoint
ALTER TABLE "reading_activity" ADD CONSTRAINT "reading_activity_item_feed_fk" FOREIGN KEY ("item_id","feed_id") REFERENCES "public"."feed_item"("id","feed_id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "reading_activity" ADD CONSTRAINT "reading_activity_owner_category_fk" FOREIGN KEY ("owner_id","category_id") REFERENCES "public"."category"("owner_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "subscription" ADD CONSTRAINT "subscription_category_id_category_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."category"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "subscription" ADD CONSTRAINT "subscription_owner_category_fk" FOREIGN KEY ("owner_id","category_id") REFERENCES "public"."category"("owner_id","id") ON DELETE no action ON UPDATE no action;
