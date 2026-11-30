CREATE TABLE "privacy_admin_auth_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_user_id" text,
	"request_id" uuid,
	"operation_id" uuid,
	"event_type" text NOT NULL,
	"reason_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "privacy_admin_auth_events_type_valid" CHECK ("privacy_admin_auth_events"."event_type" IN ('authenticator_enrollment_completed', 'authenticator_recovery_used', 'deletion_waiting_period_started', 'deletion_grant_consumed', 'deletion_stage_blocked', 'deletion_completed')),
	CONSTRAINT "privacy_admin_auth_events_reason_length" CHECK ("privacy_admin_auth_events"."reason_code" IS NULL OR char_length("privacy_admin_auth_events"."reason_code") <= 80)
);
--> statement-breakpoint
ALTER TABLE "privacy_admin_auth_events" ADD CONSTRAINT "privacy_admin_auth_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "privacy_admin_auth_events" ADD CONSTRAINT "privacy_admin_auth_events_request_id_privacy_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."privacy_requests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "privacy_admin_auth_events" ADD CONSTRAINT "privacy_admin_auth_events_operation_id_privacy_deletion_operations_id_fk" FOREIGN KEY ("operation_id") REFERENCES "public"."privacy_deletion_operations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "privacy_admin_auth_events_actor_created_idx" ON "privacy_admin_auth_events" USING btree ("actor_user_id","created_at");--> statement-breakpoint
CREATE INDEX "privacy_admin_auth_events_operation_created_idx" ON "privacy_admin_auth_events" USING btree ("operation_id","created_at");