ALTER TABLE "privacy_admin_auth_events"
	DROP CONSTRAINT "privacy_admin_auth_events_type_valid";
--> statement-breakpoint
ALTER TABLE "privacy_admin_auth_events"
	ADD CONSTRAINT "privacy_admin_auth_events_type_valid"
	CHECK ("event_type" IN (
		'authenticator_enrollment_completed',
		'authenticator_recovery_used',
		'authenticator_verification_succeeded',
		'authenticator_verification_failed',
		'authenticator_lockout_started',
		'deletion_waiting_period_started',
		'deletion_grant_consumed',
		'deletion_stage_blocked',
		'deletion_completed'
	));
