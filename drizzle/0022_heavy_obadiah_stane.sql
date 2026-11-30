ALTER TABLE "privacy_admin_auth_events" DROP CONSTRAINT "privacy_admin_auth_events_type_valid";--> statement-breakpoint
ALTER TABLE "privacy_deletion_operations" ADD COLUMN "google_revocation_status" text;--> statement-breakpoint
ALTER TABLE "privacy_deletion_operations" ADD COLUMN "google_revocation_http_status" integer;--> statement-breakpoint
ALTER TABLE "privacy_deletion_operations" ADD COLUMN "google_revocation_error_code" text;--> statement-breakpoint
ALTER TABLE "privacy_deletion_operations" ADD COLUMN "google_manual_reviewed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "privacy_deletion_operations" ADD COLUMN "google_revocation_unverified_accepted_at" timestamp with time zone;--> statement-breakpoint
UPDATE "privacy_deletion_operations"
SET "google_revocation_status" = CASE
	WHEN "google_revoked_at" IS NOT NULL THEN 'provider_confirmed'
	WHEN "failure_code" = 'oauth_revocation_failed' THEN 'ambiguous_response'
	ELSE NULL
END
WHERE "google_revocation_status" IS NULL
	AND ("google_revoked_at" IS NOT NULL OR "failure_code" = 'oauth_revocation_failed');--> statement-breakpoint
ALTER TABLE "privacy_admin_auth_events" ADD CONSTRAINT "privacy_admin_auth_events_type_valid" CHECK ("privacy_admin_auth_events"."event_type" IN ('authenticator_enrollment_completed', 'authenticator_recovery_used', 'authenticator_verification_succeeded', 'authenticator_verification_failed', 'authenticator_lockout_started', 'deletion_waiting_period_started', 'deletion_grant_consumed', 'deletion_stage_blocked', 'deletion_oauth_manual_review_approved', 'deletion_oauth_unverified_exception_approved', 'deletion_completed'));--> statement-breakpoint
ALTER TABLE "privacy_deletion_operations" ADD CONSTRAINT "privacy_deletion_operations_google_status_valid" CHECK ("privacy_deletion_operations"."google_revocation_status" IS NULL OR "privacy_deletion_operations"."google_revocation_status" IN ('provider_confirmed', 'credential_expired', 'credential_missing', 'invalid_token', 'provider_rejected', 'ambiguous_response', 'network_failure'));--> statement-breakpoint
ALTER TABLE "privacy_deletion_operations" ADD CONSTRAINT "privacy_deletion_operations_google_http_status_valid" CHECK ("privacy_deletion_operations"."google_revocation_http_status" IS NULL OR "privacy_deletion_operations"."google_revocation_http_status" BETWEEN 100 AND 599);--> statement-breakpoint
ALTER TABLE "privacy_deletion_operations" ADD CONSTRAINT "privacy_deletion_operations_google_error_code_valid" CHECK ("privacy_deletion_operations"."google_revocation_error_code" IS NULL OR "privacy_deletion_operations"."google_revocation_error_code" IN ('invalid_token', 'invalid_request', 'invalid_grant', 'invalid_client', 'unauthorized_client', 'unsupported_grant_type', 'invalid_scope', 'access_denied'));--> statement-breakpoint
ALTER TABLE "privacy_deletion_operations" ADD CONSTRAINT "privacy_deletion_operations_google_manual_checkpoint_valid" CHECK ("privacy_deletion_operations"."google_manual_reviewed_at" IS NULL OR "privacy_deletion_operations"."google_revoked_at" IS NULL);--> statement-breakpoint
ALTER TABLE "privacy_deletion_operations" ADD CONSTRAINT "privacy_deletion_operations_google_unverified_checkpoint_valid" CHECK ("privacy_deletion_operations"."google_revocation_unverified_accepted_at" IS NULL OR ("privacy_deletion_operations"."google_revocation_status" IS NOT NULL AND "privacy_deletion_operations"."google_revoked_at" IS NULL AND "privacy_deletion_operations"."google_manual_reviewed_at" IS NULL));--> statement-breakpoint
ALTER TABLE "privacy_deletion_operations" ADD CONSTRAINT "privacy_deletion_operations_google_provider_checkpoint_valid" CHECK ("privacy_deletion_operations"."google_revocation_status" <> 'provider_confirmed' OR "privacy_deletion_operations"."google_revoked_at" IS NOT NULL);
