CREATE TABLE "privacy_admin_authenticators" (
	"user_id" text PRIMARY KEY NOT NULL,
	"encrypted_secret" text NOT NULL,
	"nonce" text NOT NULL,
	"key_version" integer DEFAULT 1 NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"last_accepted_step" bigint,
	"failed_attempts" integer DEFAULT 0 NOT NULL,
	"failure_window_started_at" timestamp with time zone,
	"locked_until" timestamp with time zone,
	"enrolled_at" timestamp with time zone,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "privacy_admin_authenticator_status_valid" CHECK ("privacy_admin_authenticators"."status" IN ('pending', 'active', 'revoked')),
	CONSTRAINT "privacy_admin_authenticator_key_version_valid" CHECK ("privacy_admin_authenticators"."key_version" > 0),
	CONSTRAINT "privacy_admin_authenticator_failures_nonnegative" CHECK ("privacy_admin_authenticators"."failed_attempts" >= 0)
);
--> statement-breakpoint
CREATE TABLE "privacy_admin_recovery_codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"code_hash" char(64) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"used_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "privacy_deletion_grants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"operation_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"target_user_id" text,
	"admin_user_id" text,
	"operation" text NOT NULL,
	"manifest_digest" char(64) NOT NULL,
	"token_hash" char(64) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	CONSTRAINT "privacy_deletion_grants_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "privacy_deletion_grants_type_valid" CHECK ("privacy_deletion_grants"."operation" = 'account_deletion'),
	CONSTRAINT "privacy_deletion_grants_digest_valid" CHECK ("privacy_deletion_grants"."manifest_digest" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "privacy_deletion_operations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL,
	"target_user_id" text,
	"admin_user_id" text,
	"operation" text DEFAULT 'account_deletion' NOT NULL,
	"status" text DEFAULT 'waiting' NOT NULL,
	"manifest_digest" char(64) NOT NULL,
	"wait_until" timestamp with time zone NOT NULL,
	"processing_started_at" timestamp with time zone,
	"google_revoked_at" timestamp with time zone,
	"storage_completed_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"failure_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "privacy_deletion_operations_type_valid" CHECK ("privacy_deletion_operations"."operation" = 'account_deletion'),
	CONSTRAINT "privacy_deletion_operations_status_valid" CHECK ("privacy_deletion_operations"."status" IN ('waiting', 'processing', 'blocked', 'completed', 'cancelled')),
	CONSTRAINT "privacy_deletion_operations_digest_valid" CHECK ("privacy_deletion_operations"."manifest_digest" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "privacy_admin_authenticators" ADD CONSTRAINT "privacy_admin_authenticators_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "privacy_admin_recovery_codes" ADD CONSTRAINT "privacy_admin_recovery_codes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "privacy_deletion_grants" ADD CONSTRAINT "privacy_deletion_grants_operation_id_privacy_deletion_operations_id_fk" FOREIGN KEY ("operation_id") REFERENCES "public"."privacy_deletion_operations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "privacy_deletion_grants" ADD CONSTRAINT "privacy_deletion_grants_request_id_privacy_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."privacy_requests"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "privacy_deletion_grants" ADD CONSTRAINT "privacy_deletion_grants_target_user_id_users_id_fk" FOREIGN KEY ("target_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "privacy_deletion_grants" ADD CONSTRAINT "privacy_deletion_grants_admin_user_id_users_id_fk" FOREIGN KEY ("admin_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "privacy_deletion_operations" ADD CONSTRAINT "privacy_deletion_operations_request_id_privacy_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."privacy_requests"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "privacy_deletion_operations" ADD CONSTRAINT "privacy_deletion_operations_target_user_id_users_id_fk" FOREIGN KEY ("target_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "privacy_deletion_operations" ADD CONSTRAINT "privacy_deletion_operations_admin_user_id_users_id_fk" FOREIGN KEY ("admin_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "privacy_admin_authenticator_status_idx" ON "privacy_admin_authenticators" USING btree ("status","locked_until");--> statement-breakpoint
CREATE UNIQUE INDEX "privacy_admin_recovery_codes_hash_uidx" ON "privacy_admin_recovery_codes" USING btree ("user_id","code_hash");--> statement-breakpoint
CREATE INDEX "privacy_admin_recovery_codes_user_unused_idx" ON "privacy_admin_recovery_codes" USING btree ("user_id","used_at");--> statement-breakpoint
CREATE INDEX "privacy_deletion_grants_operation_expiry_idx" ON "privacy_deletion_grants" USING btree ("operation_id","expires_at","consumed_at");--> statement-breakpoint
CREATE INDEX "privacy_deletion_operations_target_status_idx" ON "privacy_deletion_operations" USING btree ("target_user_id","status");--> statement-breakpoint
CREATE INDEX "privacy_deletion_operations_request_created_idx" ON "privacy_deletion_operations" USING btree ("request_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "privacy_deletion_operations_one_active_request_uidx" ON "privacy_deletion_operations" USING btree ("request_id") WHERE "privacy_deletion_operations"."status" IN ('waiting', 'processing', 'blocked');