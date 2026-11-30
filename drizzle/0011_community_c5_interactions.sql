CREATE TYPE "public"."community_report_status" AS ENUM('pending', 'completed', 'retry_pending');--> statement-breakpoint
CREATE TABLE "community_post_appreciations" (
	"post_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_post_appreciations_pk" PRIMARY KEY("post_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "community_post_bookmarks" (
	"post_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_post_bookmarks_pk" PRIMARY KEY("post_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "community_post_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"post_id" uuid NOT NULL,
	"reporter_user_id" text NOT NULL,
	"reason" text NOT NULL,
	"explanation" text,
	"status" "community_report_status" DEFAULT 'pending' NOT NULL,
	"decision" text,
	"decision_metadata" jsonb,
	"attempts" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reassessed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "community_post_appreciations" ADD CONSTRAINT "community_post_appreciations_post_id_community_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."community_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_post_appreciations" ADD CONSTRAINT "community_post_appreciations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_post_bookmarks" ADD CONSTRAINT "community_post_bookmarks_post_id_community_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."community_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_post_bookmarks" ADD CONSTRAINT "community_post_bookmarks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_post_reports" ADD CONSTRAINT "community_post_reports_post_id_community_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."community_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_post_reports" ADD CONSTRAINT "community_post_reports_reporter_user_id_users_id_fk" FOREIGN KEY ("reporter_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "community_post_appreciations_post_idx" ON "community_post_appreciations" USING btree ("post_id");--> statement-breakpoint
CREATE INDEX "community_post_bookmarks_user_created_idx" ON "community_post_bookmarks" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "community_post_reports_post_reporter_uidx" ON "community_post_reports" USING btree ("post_id","reporter_user_id");--> statement-breakpoint
CREATE INDEX "community_post_reports_reporter_created_idx" ON "community_post_reports" USING btree ("reporter_user_id","created_at");--> statement-breakpoint
CREATE INDEX "community_post_reports_status_created_idx" ON "community_post_reports" USING btree ("status","created_at");