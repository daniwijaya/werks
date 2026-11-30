CREATE TYPE "public"."community_account_restriction_type" AS ENUM('suspended', 'banned');--> statement-breakpoint
CREATE TABLE "community_account_restrictions" (
	"user_id" text PRIMARY KEY NOT NULL,
	"restriction_type" "community_account_restriction_type" NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"starts_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	"reason_code" text NOT NULL,
	"imposed_by_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_account_restrictions_expiration_valid" CHECK (("community_account_restrictions"."restriction_type" = 'banned' AND "community_account_restrictions"."expires_at" IS NULL) OR ("community_account_restrictions"."restriction_type" = 'suspended' AND "community_account_restrictions"."expires_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "community_moderation_events" ADD COLUMN "subject_user_id" text;--> statement-breakpoint
ALTER TABLE "community_account_restrictions" ADD CONSTRAINT "community_account_restrictions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_account_restrictions" ADD CONSTRAINT "community_account_restrictions_imposed_by_user_id_users_id_fk" FOREIGN KEY ("imposed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "community_account_restrictions_status_expiry_idx" ON "community_account_restrictions" USING btree ("active","restriction_type","expires_at");--> statement-breakpoint
ALTER TABLE "community_moderation_events" ADD CONSTRAINT "community_moderation_events_subject_user_id_users_id_fk" FOREIGN KEY ("subject_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "community_moderation_events_subject_created_idx" ON "community_moderation_events" USING btree ("subject_user_id","created_at");