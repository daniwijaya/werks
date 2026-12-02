# WERKS Community Safety — Phase 2A/2B UAT Record and Phase 2C Plan

**Prepared:** 2026-11-26\
**Scope:** documentation only. No application code, database, migration, or deployment changes were made for this document.

> **Historical plan:** This document's Phase 2C proposal and “not implemented” status describe the plan as of 2026-11-26. Account moderation was implemented later; see [the Phase 2C implementation report](community-safety-phase2c-implementation.md). That report is also historical and does not establish current schema state or production UAT. No account-moderation-specific end-to-end UAT evidence was found in the reviewed documentation.

## Phase 2A/2B UAT result

The product owner reports that all nine core manual UAT scenarios passed. This records the owner's acceptance result; individual screenshots, timestamps, report references, and a per-case execution log were not supplied, so this document does not claim independent browser re-verification.

The accepted flow covered anonymous and signed-in reports, report acknowledgment/reference, admin review and decisions, post removal and restoration, moderation history, and the external-link safety notice. The development migrations `0012`–`0016` have been applied to `werks-c3-dev`; post-migration verification found the expected schema and ledger, 13 existing posts, no report or moderation-event rows, and no deleted data. Automated suites and build checks passed in the associated migration validation.

## Remaining validation before production use

These items are follow-up validation, not a claim that the reported nine UAT scenarios failed.

### Technical and security

- Exercise duplicate submissions, per-user and per-post caps, and simultaneous anonymous requests against the development database. Confirm unique indexes/advisory locking hold under concurrency and record the observed limits.
- Verify anonymous cookie behavior across browser restart, cookie rejection, and multiple tabs. Current cookie-based identity cannot reliably identify a visitor who clears cookies or uses another browser/device.
- Verify admin allowlist configuration and denied access for anonymous and non-admin users across every moderation API, including direct requests. Repeat after session refresh and account sign-out.
- Confirm the disabled report-retry endpoint cannot call moderation providers. Confirm report submission itself makes no paid moderation-provider request.
- Exercise the full admin workflow against actual development rows, including history after post/user reference changes. Automated tests are not a substitute for this database-backed browser run.
- Review production environment allowlists, secret handling, database backups, and operational monitoring before any production release. No response-time or notification SLA is currently implemented.
- Define and approve retention/deletion periods for reports, moderation events, and backups. No automatic retention cleanup is implemented.

### Accessibility

- Keyboard-only pass for report dialog, admin filters/actions, status/priority controls, and confirmation dialogs; verify visible focus, logical tab order, Escape behavior, and focus restoration.
- Screen-reader pass for dialog names/descriptions, form errors, report references, status changes, loading/empty/error states, and action confirmations.
- Check contrast, 200% zoom/reflow, reduced motion, and touch target size. These were not established by the nine core scenario pass report.

### Responsive and browser coverage

- Verify report and admin interfaces at narrow mobile widths, tablet, and desktop; check menu/dialog clipping, horizontal overflow, sticky controls, and long report content.
- Repeat core interactions on at least one current Chromium browser and one WebKit-based browser. Record device/browser versions and screenshots for regressions.
- Verify the public post feed remains usable while admin/report data is loading or an API returns an error.

## Phase 2C — Account Moderation implementation plan (read-only)

### Existing infrastructure to reuse

- Auth.js uses the Drizzle adapter and **database-backed sessions** in `auth.ts`; session rows are stored in `sessions` with an index on `userId`.
- `users` is the authoritative account identity table in `db/schema.ts`.
- `COMMUNITY_ADMIN_USER_IDS` is checked server-side by the existing moderation code in `lib/community-publication.ts`.
- `community_moderation_events` records actor, action, reason, status transition, note, and timestamp for report/post moderation. It can be extended for account subjects while retaining existing history.
- Admin UI and endpoints are under `app/admin/moderation` and `app/api/community/admin`; common authorization should be reused and enforced server-side.
- The existing Contact channel can receive manual appeals, but there is no in-product appeal workflow or automated email notification.

### Proposed scope and behavior

1. **Warnings:** admin records a warning with a controlled reason and concise internal note. A warning is historical and does not itself block account activity. Show the user a clear notice on the next authenticated visit; do not promise email delivery.
2. **Temporary suspension:** store a start and end timestamp and block authenticated write/actions until expiry. Read-only access may remain. On expiry, the restriction ceases to block actions; the record remains in history.
3. **Permanent ban:** block community participation with no automatic expiry. Keep this separate from removing a post: specific content continues to be handled through post moderation actions.
4. **Session revocation:** on suspension or permanent ban, delete all database-backed sessions for that user. Enforce restriction state on every authenticated mutation using a shared server-side guard, so an old cookie or a concurrent request cannot bypass it. Recheck state at sign-in and on protected server actions.
5. **Restoration:** an authorized moderator can lift a suspension or overturn a ban. Record the decision and reason; do not recreate sessions. The restored user signs in again.
6. **History:** provide a server-protected account history showing warnings, restrictions, restorations, appeals, actors, reasons, and timestamps. Keep notes private to moderators; expose only user-appropriate notices to the affected account.
7. **Appeal:** add a minimal in-product form and an admin appeal queue. Because restriction revokes sessions, authentication must support a restricted appeal-only state for a suspended/banned user: allow appeal submission and sign-out while denying all other writes. The existing Contact email can remain a fallback, not a promised automated channel.

### Proposed storage and migration

Prepare one additive migration (suggested next sequence: `0017`) after design review:

- Add a `community_account_restrictions` table keyed to user ID, containing current restriction kind (`suspended`/`banned`), start/end times, active state, reason code, moderator ID, and timestamps. Warnings remain historical events rather than active restrictions. Use appropriate foreign-key deletion behavior and preserve moderation history if an account is removed.
- Add a nullable `subject_user_id` to `community_moderation_events`, with an index for account history and `ON DELETE SET NULL`. Reuse its existing action/reason/note/timestamp fields for warning, suspension, ban, restoration, and appeal decisions. Preserve existing report/post event records.
- Add a `community_account_appeals` table with account/action reference, bounded reason/details, status (`submitted`, `in_review`, `upheld`, `overturned`), reviewer, decision note, and timestamps. Prevent duplicate active appeals for the same restriction. Minimize stored personal data.
- Keep all migration work additive and non-destructive; verify current session and moderation-event data before applying it to the isolated development branch. No migration is authorized by this plan.

### Proposed API and UI work

- Add a shared `requireActiveCommunityAccount` server helper that resolves the current user from Auth.js and reads current restriction state before every authenticated mutation. Apply it to post create/edit/delete, draft writes, reactions, bookmarks, uploads, and any future write route. Keep public reading and public/anonymous reporting available according to policy.
- Add admin-only account lookup, history, warning, suspend, ban, restore, and appeal-review endpoints. Validate IDs, allowed actions, duration bounds, reason codes, and note lengths server-side; write the state change, session deletion, and audit event in a transaction where possible.
- Add an Account Moderation area to the existing admin dashboard with search, account history, reason/duration forms, confirmation for high-impact actions, and appeal queue.
- Add a restricted-account notice and appeal-only page/form. Ensure client UI is informational only; server checks remain authoritative.
- Do not introduce email/SMS, external moderation, analytics, or other paid integrations.

### Security, abuse, and operational safeguards

- Require explicit admin allowlisting for every account action; never auto-grant administrator status.
- Revoke existing sessions in the same transaction as applying a restriction when possible, then recheck restriction state on every write to close race windows.
- Use allowlisted action and reason codes, bounded notes, CSRF/origin protections consistent with existing APIs, and rate limits for appeal submission.
- Prevent moderators from silently erasing history; application events are append-only by convention, but current database roles do not provide tamper-proof audit storage. Document this limitation and avoid claiming immutable logs.
- Define how duplicate, malicious, or repeated appeals are handled. Do not expose reporter identity or confidential moderator notes to the restricted account.
- Keep public posts and account sanctions as separate decisions. Decide whether a ban should hide all existing posts or only posts independently found to violate policy; recommended default is independent post review/actions.

### Delivery and verification sequence

1. Approve moderation policy decisions below.
2. Write tests for restriction state transitions, active-session revocation, expiry, every authenticated mutation route, appeals, admin authorization, and audit history.
3. Implement schema/types and the migration; review additive/destructive characteristics before execution.
4. Apply only to isolated development Neon after explicit migration approval; verify the migration ledger and session/restriction behavior.
5. Complete automated tests, typecheck, lint, build, database-backed integration tests, accessibility checks, and desktop/mobile UAT.
6. Prepare a separate production release and rollback plan for review. No deployment is included here.

### Decisions needed before implementation

- Suspension durations and whether moderators may choose custom durations.
- Whether suspended users retain read-only access; recommendation: yes.
- Whether a permanent ban blocks sign-in entirely or permits restricted appeal-only sign-in; recommendation: appeal-only access.
- Which existing posts remain visible after an account ban; recommendation: handle each post through separate moderation decisions.
- Warning/appeal thresholds, reason taxonomy, evidence standards, who may overturn a decision, and whether a second reviewer is required for permanent bans.
- Appeal limits and deadlines, account notice wording, and report/restriction/audit retention periods after legal review.

## Cost and release status

The proposed work reuses Next.js, Auth.js, Drizzle, Neon, and existing hosting. It adds database rows and queries but no paid provider. Any cost depends on current Neon/hosting quota and usage. Account moderation is **not implemented** by this document. Phase 2C remains pending approval of the policy decisions and implementation plan; no code, migration, or deployment has been performed for Phase 2C.
