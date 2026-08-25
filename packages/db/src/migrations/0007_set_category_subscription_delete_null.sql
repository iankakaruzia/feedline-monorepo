ALTER TABLE "subscription" DROP CONSTRAINT "subscription_owner_category_fk";
--> statement-breakpoint
ALTER TABLE "subscription" ADD CONSTRAINT "subscription_owner_category_fk" FOREIGN KEY ("owner_id", "category_id") REFERENCES "public"."category"("owner_id", "id") ON DELETE SET NULL ("category_id") NOT VALID;
