ALTER TABLE "user_preference" ALTER COLUMN "layout" SET DEFAULT 'standard';--> statement-breakpoint
UPDATE "user_preference" SET "layout" = 'standard' WHERE "layout" = 'comfortable';
