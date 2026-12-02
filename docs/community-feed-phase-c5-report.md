# WERKS — Phase C5: Community Interactions Report

**Date:** November 25, 2026\
**Branch:** `feature/community-feed`\
**Local origin requested:** `http://localhost:3003`\
**Scope:** local implementation and read-only development database verification. No migration was applied; production, Vercel, source activation, push, and deployment were untouched.

> **Historical status:** This report is a snapshot of the implementation and environment when it was first written; its migration, provider, test, and localhost statements are not current-state assertions. Later development integration evidence is in [the Phase C5.1 integration report](community-feed-phase-c5-integration-report.md). The current-source clarification below governs the retired report-retry behavior and present queue boundaries.

> **Current-source clarification (2026-12-02):** Reports are currently accepted from anonymous and signed-in visitors. The report-retry workflow described below and in the original C5.1 integration evidence has since been retired. The current report retry API returns `409` and does not call moderation providers. Current report submission itself does not rerun rules or call OpenAI/Web Risk; it queues the report for human review and may temporarily hide a post only when an eligible high-confidence safety signal was already recorded. There is an administrator queue for submitted reports, but no administrator queue for every post awaiting publication checks. New posts that require provider checks remain private when those checks are unavailable. Treat older authentication, reassessment, retry, and “no routine queue” statements as historical, not current operating instructions.

## Summary

Phase C5 interaction code is implemented locally. The homepage/feed design and existing post card layout were preserved. Appreciation and bookmarks are persistent server-side interactions, saved community posts have their own page, share actions use stable post URLs, and reports were reassessed by the implementation in effect at that time. Existing localStorage Saved Jobs remain available at `/saved-jobs`.

The implementation is **not live against Neon yet**: migration `0011_community_c5_interactions` is prepared but deliberately unapplied. Existing public feed rendering remains usable before migration, showing zero interaction state if the new tables do not exist. Interaction writes and Saved Posts will report an unavailable state until the owner approves and applies the migration to development.

## Pre-implementation audit and environment

- Current Git branch: `feature/community-feed`.
- The worktree already contained uncommitted C1–C4 work. Those changes were preserved; this report does not claim those unrelated files as C5-only edits.
- Auth.js v5 derives user identity from the server session. Client-supplied user IDs are not accepted by interaction endpoints.
- Read-only database checks confirmed the pooled and direct Neon endpoints match the previously verified nonproduction endpoint for `werks-c3-dev`. Both connections succeeded; the database is `neondb`.
- Neon contains 11 migration records, through `0010_community_c4_moderation`. Migration `0011` is not applied. No writes or test records were made.
- Presence-only `.env.local` inspection: `AUTH_SECRET`, both Google OAuth credentials, and `OPENAI_API_KEY` were present; `AUTH_URL`, `GOOGLE_WEB_RISK_API_KEY`, `COMMUNITY_ADMIN_USER_IDS`, and all R2 variables were absent. Values were not intentionally printed or recorded in this report. **One environment-inspection command accidentally emitted the `OPENAI_API_KEY` value into terminal output. Treat that key as exposed: revoke it and create a replacement before the next local app run.**
- `http://localhost:3003` did not respond during this check. The production build passed, but no development server was left running.

## Appreciation and bookmarks

- `community_post_appreciations` and `community_post_bookmarks` use composite primary keys `(post_id, user_id)` to enforce one relationship per user/post even under concurrent requests.
- Mutation routes require same-origin requests, derive the user ID from Auth.js, lock the target post row, and allow changes only for published, approved, nondeleted, unexpired posts.
- Appreciation state is optimistically updated and reconciled with the database count. Failures roll back the UI; anonymous users receive a sign-in prompt.
- Public feed loading adds grouped counts and viewer-specific state in bounded batch queries, not one query per card. Identities of users who appreciated a post are never returned.
- Bookmarks are private. Only the signed-in owner can read their list; public job data and another user's bookmarks are not included.

## Saved Posts and existing Saved Jobs

- `/saved` now renders the authenticated user's bookmarked community posts through `CommunityPostCard`, newest bookmark first.
- Loading, empty, error, and sign-in states are provided. Removed, expired, or unapproved posts are excluded from the saved query.
- Header and mobile quick navigation now say **Saved Posts**.
- The previous localStorage Saved Jobs implementation remains intact at `/saved-jobs`, and the Saved Posts page links to it for backward compatibility. Existing saved-job IDs are not migrated or deleted.

## Share and permalink

- `/posts/[id]` serves only published, approved, nondeleted, unexpired posts; unavailable posts return not-found.
- Cards use the canonical `/posts/{id}` path. Sharing uses Web Share where available, clipboard copy as fallback, and a WhatsApp share link.
- Metadata uses the WERKS brand and a sanitized, shortened post excerpt. Contributor names, emails, and other account data are not included in share metadata.
- No share counters or tracking were added.

## Reports and reassessment (historical C5 behavior; see current-source clarification above)

- The post menu opens a keyboard-accessible native dialog with the requested report reasons and an optional 500-character explanation.
- A report requires an authenticated user, same-origin request, a currently public post, and the reporter cannot report their own post.
- One report per reporter/post is enforced by a unique index. A per-account default limit of five reports per 24 hours is serialized with a database advisory lock and can be configured with `COMMUNITY_MAX_REPORTS_PER_DAY`.
- Reports are private. Reporter identities are not returned to public feed queries. Each report and automated decision has an audit event.
- A report is only an unverified signal. A numerical report count never removes or hides a post. The server reruns the existing rule checks, OpenAI Moderation, and Web Risk when configured.
- A clear existing rule violation, severe moderation result, or Web Risk threat can remove a post from public visibility. A suspicious shortened URL combined with a scam report and unavailable reputation/moderation checks can be temporarily hidden as high-risk uncertain content. Otherwise uncertain or unsupported report types remain published and are recorded as `insufficient_evidence` rather than treating reports as proof.
- A clean OpenAI result is not treated as validation of job availability, employer legitimacy, factual accuracy, duplicates, or copyright. For those report types, the result remains insufficient evidence unless a separate safety check finds a violation.
- Reassessment checks for an exact active-post fingerprint match and records that signal. A duplicate match alone does not remove a post because the same opportunity may be legitimately shared more than once.
- **Historical behavior only:** Provider outages left a report in `retry_pending`; at that time the reporter could retry twice after the initial attempt. This report-retry workflow is retired; see the current-source clarification above and the C5.1 integration report addendum. Do not direct users to retry a report.
- Google Web Risk is not configured. HTTP(S) syntax checks are not URL reputation verification. No claim is made that a job, employer, link destination, or copyright status has been verified.

## Emergency administration

- Existing emergency post removal remains behind the server-side `COMMUNITY_ADMIN_USER_IDS` allowlist and emits an audit event.
- Added an admin-only restore/reassessment route. It moves a removed post into a private pending state only after rule checks, then reuses the mandatory C4 moderation path. If a required check fails, the post stays hidden.
- `COMMUNITY_ADMIN_USER_IDS` is currently absent, so no administrator is enabled in the checked local configuration.
- To enable the owner locally: while connected to `werks-c3-dev`, identify the account's internal ID in Neon using a private query such as `SELECT id, name FROM users WHERE lower(email) = lower('<your Google account email>');`. Put only the returned `id` into the local `.env.local` setting `COMMUNITY_ADMIN_USER_IDS=<id>` (comma-separated for multiple trusted IDs), restart Next.js, and never use public email or a client-supplied value as an authorization check.

## Database migration

Added `drizzle/0011_community_c5_interactions.sql` and its Drizzle snapshot/journal entry. It creates the report status enum and three new community-only tables, foreign keys, unique constraints, and indexes. It is additive: there are no `DROP`, truncate, or `jobs`/`job_sources` changes. Existing job and post rows are not deleted or rewritten.

**Migration execution:** not run. The owner must review and explicitly approve applying `0011` to the confirmed development branch. Do not apply to production. The C5 code contains graceful neutral behavior for the public feed before the new tables exist, but interaction routes and Saved Posts need `0011`.

## Files changed for C5

- Schema and migration: `db/schema.ts`, `drizzle/0011_community_c5_interactions.sql`, `drizzle/meta/0011_snapshot.json`, `drizzle/meta/_journal.json`.
- Server logic and routes: `lib/community-posts.ts`, `lib/community-interactions.ts`, `lib/community-publication.ts`, `app/api/community/posts/[id]/interactions/route.ts`, `app/api/community/posts/[id]/report/route.ts`, `app/api/community/reports/[id]/retry/route.ts`, `app/api/community/bookmarks/route.ts`, and `app/api/community/admin/posts/[id]/restore/route.ts`.
- UI/routes: `components/community-post-card.tsx`, `components/community-sign-in-button.tsx`, `components/site-shell.tsx`, `app/saved/page.tsx`, `app/saved/loading.tsx`, `app/saved-jobs/page.tsx`, `app/posts/[id]/page.tsx`, and `app/globals.css`.
- Config/tests/docs: `.env.example`, `package.json`, `types/community-post.ts`, `tests/community-feed.test.ts`, `tests/community-interactions.test.ts`, and `docs/community-feed-implementation-plan.md`.

## Validation results

| Check | Result |
|---|---|
| Branch | `feature/community-feed` |
| Neon direct and pooled read-only connectivity | Passed; confirmed `werks-c3-dev` endpoint and `neondb` |
| Applied migration history | 11 records through `0010`; `0011` pending |
| Community tests | Passed: 32 tests. New C5 coverage is structural/security regression coverage; it does not substitute for database integration tests. |
| Aggregation tests | Passed: 61 tests |
| TypeScript | `npm run typecheck` passed |
| Lint | `npm run lint` passed |
| Drizzle migration check | `npx drizzle-kit check` passed |
| Production build | `npm run build` passed; includes all new routes |
| `git diff --check` | Passed |
| Dependency security audit | `npm audit --audit-level=moderate` reports 4 moderate, 0 high/critical findings in the development-only `drizzle-kit` → `@esbuild-kit` → `esbuild <=0.24.2` chain. npm offers only a forced Drizzle Kit downgrade to `0.18.1`; no breaking change was applied. |

The community tests mock moderation providers and use structural checks for the database routes. No C5 interaction/report was written to Neon, no OpenAI/Web Risk call was made, and no browser/device visual test was performed. Responsive CSS and server-rendered card markup compile; manual mobile/tablet/desktop review remains outstanding. Existing auth and C4 moderation were not re-run against real credentials in this phase.

## Costs and remaining readiness work

- Appreciation, bookmark, report, permalink, and existing job features use the existing Next.js/Neon stack; no new paid service, queue, analytics, or storage was introduced.
- Report reassessment calls the existing OpenAI Moderation endpoint, documented as free to use. Requests are limited to one initial attempt plus two explicit retries per report. Revoke the exposed OpenAI key immediately; add a replacement only to `.env.local`.
- Web Risk remains unconfigured and R2 remains disabled. Link reputation verification and image publishing are not available; keep image publishing disabled.
- The existing npm audit has four moderate dev-tooling advisories. Do not run `npm audit fix --force`; assess a supported Drizzle Kit upgrade separately.

## Exact next steps before Phase C6

1. Revoke the exposed OpenAI key, create a replacement, and update only the ignored local `.env.local`. Do not paste it into chat, SQL, or GitHub.
2. Add `AUTH_URL=http://localhost:3003` locally if the Auth.js callback needs an explicit base URL. `AUTH_SECRET` and Google credentials were present; `AUTH_URL` was not.
3. Set `COMMUNITY_MAX_REPORTS_PER_DAY=5` (or another chosen limit) locally. Identify the trusted owner's internal `users.id` on `werks-c3-dev`, then set `COMMUNITY_ADMIN_USER_IDS` to that ID and restart the local app.
4. Review migration `0011_community_c5_interactions.sql`. Explicitly approve before running `npm run db:migrate`; at the time of this report, the development DB has `0011` as its only pending migration. Do not run the migration against production.
5. **Historical UAT proposal:** the report-retry check in this list is retired and unsupported. Do not repeat completed scenarios unnecessarily; any separately approved future development verification should test current pending-on-provider-failure behavior, not report retry, using synthetic records on `werks-c3-dev` only.
6. Decide whether URL reputation via Google Web Risk is required before a public beta. If enabled, assess the Cloud project/billing and configure its key only after approval; don't treat current URL format checks as reputation checks.
7. Review the remaining dependency audit findings and privacy/takedown copy before Phase C6. No push or deployment was performed.

## Limitations

- C5 API integration is blocked until migration `0011` is approved and applied. There are no live C5 interaction records yet.
- Report rate limiting is per authenticated account, not per IP. A trusted proxy/IP source is not configured; do not trust arbitrary forwarded headers.
- **Historical statement, superseded:** the original report said there was no routine human moderation queue. Current source provides a protected, paginated administrator queue for submitted reports. It does not provide an administrator queue for all posts awaiting publication checks. Post removal and restoration remain protected and audited.
- Clean moderation is not proof that a vacancy exists or that an employer, application URL, factual claim, or use of copyrighted material is legitimate.
- `AUTH_URL` and `COMMUNITY_ADMIN_USER_IDS` are missing in current local configuration. The local server was not running at `localhost:3003` during the final check.
