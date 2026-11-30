CREATE TABLE "privacy_request_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL,
	"actor_user_id" text,
	"action" text NOT NULL,
	"reason_code" text,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "privacy_request_events_action_length" CHECK (char_length("privacy_request_events"."action") BETWEEN 1 AND 80),
	CONSTRAINT "privacy_request_events_note_length" CHECK ("privacy_request_events"."note" IS NULL OR char_length("privacy_request_events"."note") <= 500)
);
--> statement-breakpoint
CREATE TABLE "privacy_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" text NOT NULL,
	"request_type" text NOT NULL,
	"status" text DEFAULT 'new' NOT NULL,
	"identity_verification_status" text DEFAULT 'pending' NOT NULL,
	"requester_user_id" text,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"verified_at" timestamp with time zone,
	"response_due_at" timestamp with time zone,
	"resolved_at" timestamp with time zone,
	"resolution_code" text,
	"resolution_summary" text,
	"created_by_user_id" text,
	"updated_by_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "privacy_requests_reference_unique" UNIQUE("reference"),
	CONSTRAINT "privacy_requests_type_valid" CHECK ("privacy_requests"."request_type" IN ('access', 'export', 'correction', 'deletion', 'complaint', 'other')),
	CONSTRAINT "privacy_requests_status_valid" CHECK ("privacy_requests"."status" IN ('new', 'pending_verification', 'in_progress', 'awaiting_user', 'completed', 'rejected', 'partially_completed')),
	CONSTRAINT "privacy_requests_verification_valid" CHECK ("privacy_requests"."identity_verification_status" IN ('pending', 'verified', 'failed', 'not_required')),
	CONSTRAINT "privacy_requests_resolution_summary_length" CHECK ("privacy_requests"."resolution_summary" IS NULL OR char_length("privacy_requests"."resolution_summary") <= 500)
);
--> statement-breakpoint
ALTER TABLE "privacy_request_events" ADD CONSTRAINT "privacy_request_events_request_id_privacy_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."privacy_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "privacy_request_events" ADD CONSTRAINT "privacy_request_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "privacy_requests" ADD CONSTRAINT "privacy_requests_requester_user_id_users_id_fk" FOREIGN KEY ("requester_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "privacy_requests" ADD CONSTRAINT "privacy_requests_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "privacy_requests" ADD CONSTRAINT "privacy_requests_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "privacy_request_events_request_created_idx" ON "privacy_request_events" USING btree ("request_id","created_at");--> statement-breakpoint
CREATE INDEX "privacy_requests_status_received_idx" ON "privacy_requests" USING btree ("status","received_at");--> statement-breakpoint
CREATE INDEX "privacy_requests_requester_idx" ON "privacy_requests" USING btree ("requester_user_id");