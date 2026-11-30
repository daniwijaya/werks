CREATE TYPE "public"."community_moderation_status" AS ENUM('unreviewed', 'pending', 'approved', 'revision_required', 'rejected', 'failed');--> statement-breakpoint
CREATE TYPE "public"."community_post_status" AS ENUM('draft', 'pending_moderation', 'published', 'revision_required', 'rejected', 'expired', 'removed');--> statement-breakpoint
CREATE TYPE "public"."community_upload_status" AS ENUM('pending', 'validated', 'attached', 'expired');--> statement-breakpoint
CREATE TABLE "accounts" (
	"userId" text NOT NULL,
	"type" text NOT NULL,
	"provider" text NOT NULL,
	"providerAccountId" text NOT NULL,
	"refresh_token" text,
	"access_token" text,
	"expires_at" integer,
	"token_type" text,
	"scope" text,
	"id_token" text,
	"session_state" text,
	CONSTRAINT "accounts_provider_account_pk" PRIMARY KEY("provider","providerAccountId")
);
--> statement-breakpoint
CREATE TABLE "community_post_attachments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"post_id" uuid NOT NULL,
	"object_key" text NOT NULL,
	"content_type" text NOT NULL,
	"byte_size" integer NOT NULL,
	"width" integer,
	"height" integer,
	"visibility" text DEFAULT 'quarantined' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_post_attachments_object_key_unique" UNIQUE("object_key"),
	CONSTRAINT "community_post_attachments_size_valid" CHECK ("community_post_attachments"."byte_size" BETWEEN 1 AND 5242880),
	CONSTRAINT "community_post_attachments_type_valid" CHECK ("community_post_attachments"."content_type" IN ('image/jpeg', 'image/png', 'image/webp')),
	CONSTRAINT "community_post_attachments_visibility_valid" CHECK ("community_post_attachments"."visibility" IN ('quarantined', 'approved'))
);
--> statement-breakpoint
CREATE TABLE "community_posts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"author_id" text NOT NULL,
	"content" text DEFAULT '' NOT NULL,
	"external_url" text,
	"external_link_text" text,
	"category" text,
	"status" "community_post_status" DEFAULT 'draft' NOT NULL,
	"moderation_status" "community_moderation_status" DEFAULT 'unreviewed' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "community_posts_content_limit" CHECK (char_length("community_posts"."content") <= 1000),
	CONSTRAINT "community_posts_category_valid" CHECK ("community_posts"."category" IS NULL OR "community_posts"."category" IN ('Product Design', 'UI/UX Design', 'UX Research', 'Graphic Design', 'Brand Design', 'Motion Design', 'Illustration', 'Others')),
	CONSTRAINT "community_posts_external_url_protocol" CHECK ("community_posts"."external_url" IS NULL OR "community_posts"."external_url" ~ '^https?://')
);
--> statement-breakpoint
CREATE TABLE "community_uploads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" text NOT NULL,
	"object_key" text NOT NULL,
	"processed_object_key" text,
	"declared_content_type" text NOT NULL,
	"processed_content_type" text,
	"expected_size" integer NOT NULL,
	"processed_size" integer,
	"width" integer,
	"height" integer,
	"status" "community_upload_status" DEFAULT 'pending' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_uploads_object_key_unique" UNIQUE("object_key"),
	CONSTRAINT "community_uploads_processed_object_key_unique" UNIQUE("processed_object_key"),
	CONSTRAINT "community_uploads_size_valid" CHECK ("community_uploads"."expected_size" BETWEEN 1 AND 5242880),
	CONSTRAINT "community_uploads_type_valid" CHECK ("community_uploads"."declared_content_type" IN ('image/jpeg', 'image/png', 'image/webp'))
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"sessionToken" text PRIMARY KEY NOT NULL,
	"userId" text NOT NULL,
	"expires" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text,
	"email" text,
	"emailVerified" timestamp with time zone,
	"image" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_post_attachments" ADD CONSTRAINT "community_post_attachments_post_id_community_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."community_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_posts" ADD CONSTRAINT "community_posts_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_uploads" ADD CONSTRAINT "community_uploads_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "community_post_attachments_post_idx" ON "community_post_attachments" USING btree ("post_id");--> statement-breakpoint
CREATE INDEX "community_posts_author_created_idx" ON "community_posts" USING btree ("author_id","created_at");--> statement-breakpoint
CREATE INDEX "community_posts_public_timeline_idx" ON "community_posts" USING btree ("published_at","id");--> statement-breakpoint
CREATE INDEX "community_uploads_owner_created_idx" ON "community_uploads" USING btree ("owner_user_id","created_at");--> statement-breakpoint
CREATE INDEX "community_uploads_expiry_idx" ON "community_uploads" USING btree ("status","expires_at");--> statement-breakpoint
CREATE INDEX "sessions_user_id_idx" ON "sessions" USING btree ("userId");