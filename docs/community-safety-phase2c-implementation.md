# WERKS Phase 2C — Account Moderation Implementation Report

**Historical implementation report — status as of its preparation.** At that point, the account-moderation migration was prepared but not applied, and verification was code-level only. Later project records document development migration and UAT work, but this review found no later UAT evidence specifically exercising account warnings, suspensions, bans, restoration, and session revocation end to end. The old migration status must not be read as current database state, and later unrelated UAT must not be treated as account-moderation verification. Production behavior remains unverified. This is not a legal compliance determination.

## Implementation summary

- Added administrator-only user search, status filters, pagination, warning counts, restriction details, moderation history, and per-post review controls to the existing moderation dashboard.
- Added account warnings, 7-day suspensions for repeated violations, 30-day suspensions for serious violations, permanent bans for confirmed severe violations, and administrator restoration.
- Required a reason code and a 10–1,000 character documented reason. Permanent ban reason codes are limited to confirmed recruitment fraud, phishing, or another confirmed severe violation. A report count alone is never an account penalty basis.
- Protected the acting administrator and all configured administrators from account actions.
- Account suspension and ban are committed with session deletion and audit entries in one transaction. A permanent ban hides currently published posts as `temporarily_hidden`; it does not delete them. Restoring an account leaves those posts hidden for individual review and the existing safety reassessment.
- The shared Auth.js `auth()` wrapper rejects restricted accounts, including stale sessions; the sign-in callback directs restricted accounts to an appeal information page. Database errors fail closed for authenticated access. Public reads and anonymous reporting remain unauthenticated.
- Account restrictions are behind `COMMUNITY_ACCOUNT_MODERATION_ENABLED`, defaulting to `false`. This keeps the current application and sign-in functional before migration 0017 exists. Enable it only after the development migration is applied and verified; once enabled, restriction lookup failures fail closed.
- Warning notices show a public category and appeal contact, not the internal moderator note. They are shown for warnings recorded within the preceding 365 days.
- No automated retention/deletion, in-app appeals, or email notification service was added.

## Files changed for Phase 2C

- `db/schema.ts`
- `.env.example`
- `drizzle/0017_account_moderation_phase2c.sql`
- `drizzle/meta/_journal.json`, `drizzle/meta/0017_snapshot.json`
- `auth.ts`, `app/account-restricted/page.tsx`, `app/layout.tsx`, `app/globals.css`
- `app/api/community/account-notice/route.ts`
- `app/api/community/admin/users/route.ts`, `app/api/community/admin/users/[id]/route.ts`
- `components/community-account-warning.tsx`, `components/community-account-moderation.tsx`, `components/community-moderation-dashboard.tsx`
- `lib/community-account-access.ts`, `lib/community-account-policy.ts`, `lib/community-account-moderation.ts`
- `lib/community-publication.ts`, `lib/community-interactions.ts`, `app/api/community/drafts/route.ts`, `app/api/community/drafts/[id]/route.ts`, `app/api/community/uploads/route.ts`, `app/api/community/uploads/[id]/complete/route.ts`
- `tests/community-account-moderation.test.ts`, `package.json`

The workspace already contained many unrelated uncommitted changes. They were preserved; no cleanup, reset, deploy, or production access was performed.

## Migration review

`0017_account_moderation_phase2c.sql` is additive: it creates the restriction enum and current-state table, adds nullable `subject_user_id` to moderation events, and adds foreign keys, a check constraint, and indexes. It contains no `DROP`, `DELETE`, or post/account deletion. Existing moderation events remain and may have a null subject until new account actions are recorded.

The current restriction table stores only one current restriction per user. Historical warnings, restrictions, restorations, and per-post ban hides remain in `community_moderation_events`. The user foreign key on current restriction state uses cascade on actual user deletion; the moderation-event subject uses `SET NULL`, preserving the event if an account is later removed through a separate approved process. No user or post deletion is performed by this feature.

At the time of this report, migration 0017 had not been applied. The app's restriction and account-moderation paths require that schema before runtime use. The recorded `npx drizzle-kit check` passed locally; it checks migration consistency and does not apply migrations or prove live database state. Verify the current development schema and migration history through the separately authorized process before relying on these controls; do not infer present state from this historical report.

## Security verification and limits

- Admin APIs check the configured administrator allowlist on the server; missing authorization returns a not-found response.
- Mutating admin requests require same-origin validation, validated action/reason/note, and protected-account checks.
- The moderation transaction serializes against account writes using a PostgreSQL transaction advisory lock; session revocation and the restriction are in the same transaction.
- Account write paths for posts, drafts, upload reservation/completion, appreciation, bookmarks, and signed-in reporting check restriction state under the same per-account lock. Anonymous reports and public reads remain available.
- Restriction expiration is evaluated against the stored timestamp on each authorization check. No scheduled cleanup is needed; expired rows remain for history.
- Permanent-ban post visibility is based on public status. Existing published posts change to `temporarily_hidden`; account restoration does not republish them.
- The warning endpoint intentionally returns no warning when migration 0017 is missing, so pre-migration pages remain usable. After migration, the most recent warning within 365 days is displayed.

Remaining risks: administrator IDs are environment-configured rather than managed in a separate role table; identity provider and hosting environment configuration still need owner review. Advisory locking protects application paths that participate in the lock; direct database writes can bypass application checks. Session revocation cannot invalidate an already-issued external Google identity token, but the application session and server authorization are blocked. There is no appeal tracking or outbound notification workflow. The moderation history currently stores the administrator's documented reason; operators should avoid unnecessary sensitive personal data in that field.

## Provisional retention planning

These are planning values only and need privacy/legal review before being treated as policy:

- Warning history: 365 days.
- Suspension history: 365 days after suspension expiration.
- Moderation audit history: 365 days.
- Active permanent ban records: while the restriction remains active.
- Appeal records: 180 days after resolution.

No destructive cleanup, automatic deletion, appeal record store, or retention scheduler has been implemented. The warning banner uses a 365-day display window; that does not delete the underlying history.

## Costs

No new paid provider or service was added. Runtime uses the existing application host and Neon database. Added reads/writes are limited to restriction checks, audit history, and admin user listing. Exact Neon compute/storage impact depends on production volume and plan; no billing settings were inspected or changed.

## Automated checks

See the final implementation response for actual command results. The account moderation unit checks are source/policy tests, not a live database transaction or browser integration test. No database migration, external account enforcement, or production data was exercised.

## Phase 2C UAT guide

### Preconditions

1. Obtain separate approval to apply migration 0017 to `werks-c3-dev`. Do not point local configuration at production.
2. Before migration, verify the pooled and direct local endpoints still match the previously owner-verified development branch and the fail-closed migration guard still rejects any other target. Do not print either connection string.
3. With separate migration approval, run `npm run db:migrate`, then `npx drizzle-kit check`. Confirm the ledger includes 0017 and inspect the restriction table, moderation-event subject column, indexes, check constraint, and foreign keys in the development Neon console. Stop if anything differs from the reviewed migration.
4. Set `COMMUNITY_ACCOUNT_MODERATION_ENABLED=true` locally only after the migration succeeds. Set `COMMUNITY_ADMIN_USER_IDS` to the exact WERKS internal user ID(s) that the owner authorizes. Keep these values in a local/server environment file, never `NEXT_PUBLIC_` variables or source control. Restart the server after changing them.
5. Sign in with the authorized Google account and open `http://localhost:3003/admin/moderation`. Confirm the Users section is visible and user APIs work.
6. Use a dedicated test user and synthetic posts. Do not use a real member as the test target. Keep a second browser profile signed in as that test user.

### Find and authorize the administrator

1. Sign in through the existing Google sign-in control.
2. In the development Neon SQL editor, run a read-only lookup for the email associated with the test/admin account, selecting only `id` and `name` from `users`. Do not paste the result into chat. Confirm the ID against the account you just used.
3. Add only that ID to `COMMUNITY_ADMIN_USER_IDS` as a comma-separated value. Restart localhost.
4. Verify `/admin/moderation` loads and `/api/community/admin/users` returns data only in the signed-in admin browser. A normal user should receive 404 from the admin APIs and be redirected/denied on the admin page.

### Test warnings

1. As admin, find the synthetic test user. Choose **Issue warning**, a reason, and a documented non-sensitive reason of at least 10 characters; save.
2. Verify the event appears in account history and warning count increments.
3. In the test user's browser, refresh any WERKS page. Verify an account warning is shown, normal browsing and authenticated actions still work, and the notice links to Guidelines/contact.
4. Verify internal moderator notes are not included in the warning response or public notice.

### Test temporary suspensions

1. For a separate synthetic user, issue a 7-day suspension with reason **Repeated guideline violations** and a documented reason. Confirm the dialog.
2. Verify the admin list shows the 7-day expiration in WIB; account history records actor, reason, before/after status and timestamp.
3. Verify sessions are revoked: refresh the test user's browser and attempt sign-in again. The restricted-account page should state the restriction, duration, and appeal email `werks.indonesia@gmail.com`.
4. Attempt post creation, draft changes, bookmark, appreciation, and signed-in report from that user. Each authenticated action must be denied. Anonymous reporting/public browsing must still work.
5. Repeat for 30 days, selecting **Serious guideline violation**. Verify the 30-day timestamp. Try selecting a mismatched reason through a direct API request; expect 400.
6. For automatic expiry without waiting 7/30 days, use only a synthetic development row and an approved read-only/controlled test procedure to set its expiry to a past timestamp. Verify the next sign-in and authenticated API request work again. Restore or remove only that synthetic test state afterward, not production data.

### Test permanent ban and restoration

1. Create synthetic published posts under a dedicated test account. As admin, select permanent ban and a confirmed severe reason (fraud/phishing/other confirmed severe); confirm the warning dialog.
2. Verify all published posts for that test account become `temporarily_hidden`, remain in the database, and disappear from public feed and permalink. Drafts and historical records remain.
3. Verify all DB sessions are removed and re-login displays the permanent restriction and appeal contact.
4. Restore the account as admin with a documented reason. Verify sign-in returns but previously hidden posts remain invisible.
5. Review each hidden post individually with **Review & reassess post**. It must remain private unless existing checks approve it. Verify audit history includes the account restoration and each post reassessment.

### Protection and existing feature regression

1. As admin, attempt to warn/suspend/ban your own account and another configured admin. The UI controls should be disabled; direct API calls should return 403 without writing an event.
2. Verify text/link post submission, editing/deletion, public browsing, bookmarks/appreciations for active users, saved posts, reports, and responsive layouts still work.
3. At mobile width, verify admin actions remain readable, confirmation dialogs are usable, and no horizontal overflow occurs.
4. Verify no account or post is permanently deleted by any moderation action. Remove test visibility only through supported moderation/cleanup procedures on development data.

### Expected limitations before UAT

- Migration 0017 is pending and no live DB test was executed here.
- The account warning notice requires the migration to read history; before migration it remains absent without breaking pages.
- Appeals use email only. WERKS does not create in-app appeal tickets or guarantee response times.
- Manual browser UAT still requires the owner to operate Google sign-in and verify the test accounts.
