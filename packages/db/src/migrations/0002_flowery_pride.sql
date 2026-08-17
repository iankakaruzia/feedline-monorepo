UPDATE "user" SET "is_anonymous" = false WHERE "is_anonymous" IS NULL;
--> statement-breakpoint
UPDATE "user" SET "last_active_at" = COALESCE("updated_at" AT TIME ZONE 'UTC', "created_at" AT TIME ZONE 'UTC', now()) WHERE "last_active_at" IS NULL;
--> statement-breakpoint
CREATE INDEX "user_guest_expiry_idx" ON "user" USING btree ("last_active_at") WHERE "user"."is_anonymous" = true;
