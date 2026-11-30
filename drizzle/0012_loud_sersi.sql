CREATE TYPE "public"."community_report_priority" AS ENUM('low', 'normal', 'high', 'urgent');--> statement-breakpoint
CREATE TYPE "public"."community_report_review_status" AS ENUM('new', 'in_review', 'resolved', 'dismissed');--> statement-breakpoint
CREATE TYPE "public"."community_report_severity" AS ENUM('low', 'medium', 'high', 'critical');--> statement-breakpoint
CREATE TABLE "community_moderation_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"report_id" uuid,
	"post_id" uuid,
	"actor_user_id" text,
	"actor_type" text NOT NULL,
	"action" text NOT NULL,
	"reason_code" text,
	"previous_status" text,
	"new_status" text,
	"note" text,
	"metadata" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "community_post_reports" DROP CONSTRAINT "community_post_reports_reporter_user_id_users_id_fk";
--> statement-breakpoint
DROP INDEX "community_post_reports_post_reporter_uidx";--> statement-breakpoint
ALTER TABLE "community_post_reports" ALTER COLUMN "reporter_user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "community_post_reports" ADD COLUMN "anonymous_reporter_hash" text;--> statement-breakpoint
ALTER TABLE "community_post_reports" ADD COLUMN "public_reference" text;--> statement-breakpoint
UPDATE "community_post_reports" SET "public_reference" = 'WRK-' || upper(replace("id"::text, '-', '')) WHERE "public_reference" IS NULL;--> statement-breakpoint
ALTER TABLE "community_post_reports" ALTER COLUMN "public_reference" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "community_post_reports" ADD COLUMN "review_status" "community_report_review_status" DEFAULT 'new' NOT NULL;--> statement-breakpoint
ALTER TABLE "community_post_reports" ADD COLUMN "severity" "community_report_severity" DEFAULT 'medium' NOT NULL;--> statement-breakpoint
ALTER TABLE "community_post_reports" ADD COLUMN "priority" "community_report_priority" DEFAULT 'normal' NOT NULL;--> statement-breakpoint
ALTER TABLE "community_post_reports" ADD COLUMN "assigned_admin_user_id" text;--> statement-breakpoint
ALTER TABLE "community_post_reports" ADD COLUMN "resolved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "community_post_reports" ADD COLUMN "resolution_code" text;--> statement-breakpoint
ALTER TABLE "community_moderation_events" ADD CONSTRAINT "community_moderation_events_report_id_community_post_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."community_post_reports"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_moderation_events" ADD CONSTRAINT "community_moderation_events_post_id_community_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."community_posts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_moderation_events" ADD CONSTRAINT "community_moderation_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "community_moderation_events_report_created_idx" ON "community_moderation_events" USING btree ("report_id","created_at");--> statement-breakpoint
CREATE INDEX "community_moderation_events_post_created_idx" ON "community_moderation_events" USING btree ("post_id","created_at");--> statement-breakpoint
CREATE INDEX "community_moderation_events_actor_created_idx" ON "community_moderation_events" USING btree ("actor_user_id","created_at");--> statement-breakpoint
ALTER TABLE "community_post_reports" ADD CONSTRAINT "community_post_reports_assigned_admin_user_id_users_id_fk" FOREIGN KEY ("assigned_admin_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_post_reports" ADD CONSTRAINT "community_post_reports_reporter_user_id_users_id_fk" FOREIGN KEY ("reporter_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "community_post_reports_post_anon_uidx" ON "community_post_reports" USING btree ("post_id","anonymous_reporter_hash") WHERE "community_post_reports"."anonymous_reporter_hash" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "community_post_reports_review_priority_created_idx" ON "community_post_reports" USING btree ("review_status","priority","created_at");--> statement-breakpoint
CREATE INDEX "community_post_reports_reference_idx" ON "community_post_reports" USING btree ("public_reference");--> statement-breakpoint
CREATE UNIQUE INDEX "community_post_reports_post_reporter_uidx" ON "community_post_reports" USING btree ("post_id","reporter_user_id") WHERE "community_post_reports"."reporter_user_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "community_post_reports" ADD CONSTRAINT "community_post_reports_public_reference_unique" UNIQUE("public_reference");
