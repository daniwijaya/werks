CREATE TABLE "community_post_audit_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"post_id" uuid NOT NULL,
	"actor_user_id" text,
	"event_type" text NOT NULL,
	"metadata" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "community_posts" ADD COLUMN "content_fingerprint" text;--> statement-breakpoint
ALTER TABLE "community_posts" ADD COLUMN "moderation_attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "community_posts" ADD COLUMN "moderation_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "community_posts" ADD COLUMN "moderated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "community_posts" ADD COLUMN "moderation_policy_version" text;--> statement-breakpoint
ALTER TABLE "community_posts" ADD COLUMN "moderation_metadata" jsonb;--> statement-breakpoint
ALTER TABLE "community_post_audit_events" ADD CONSTRAINT "community_post_audit_events_post_id_community_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."community_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "community_post_audit_events_post_created_idx" ON "community_post_audit_events" USING btree ("post_id","created_at");--> statement-breakpoint
CREATE INDEX "community_posts_author_fingerprint_idx" ON "community_posts" USING btree ("author_id","content_fingerprint","created_at");