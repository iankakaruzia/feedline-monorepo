CREATE INDEX "user_guest_expiry_idx" ON "user" USING btree ("last_active_at") WHERE "user"."is_anonymous" = true;
