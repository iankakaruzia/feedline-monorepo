CREATE TABLE "reader_visit" (
	"owner_id" text PRIMARY KEY NOT NULL,
	"last_active_at" timestamp with time zone NOT NULL,
	"previous_visit_ended_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "reader_visit" ADD CONSTRAINT "reader_visit_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;