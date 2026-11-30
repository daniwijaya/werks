# WERKS — Phase C3 Implementation Report

**Date:** November 25, 2026\
**Branch:** `feature/community-feed`\
**Production database, Vercel settings, external accounts, deploy, and push:** untouched

## 1. Implementation summary

Phase C3 adds the authentication and persistence foundation while preserving anonymous feed browsing and the current C2 layout. The Post Composer retains its 1,000-character limit, text, URL, category, and selected image while the contributor signs in. Guests can compose first; submit starts Google sign-in, then returns to the composer. A successful server save creates a private draft only. No endpoint in this phase can publish a post.

Auth.js v5 with its Drizzle adapter and Google as the only provider was selected. It uses database-backed sessions with a 30-day maximum age. The header has a small sign-in/account control and sign-out menu. The composer shows a fallback avatar for guests or the signed-in avatar, and the Google display name is not part of a profile setup flow. The email is kept server-side and removed from the session sent to browser clients.

Official references reviewed: [Auth.js installation](https://authjs.dev/getting-started/installation), [Auth.js Drizzle adapter](https://authjs.dev/getting-started/adapters/drizzle), and Google's [OAuth web-server flow](https://developers.google.com/identity/protocols/oauth2/web-server). The Auth.js adapter uses PostgreSQL and the account/session tables defined here. OAuth redirect URLs have to match the Google client configuration exactly.

## 2. User experience and draft preservation

- Browsing, reading, category filtering, and opening original opportunity links remain available without sign-in.
- Guests can write in the composer. Text, URL, link label, category, and draft ID use tab-scoped `sessionStorage`; the image `File` is kept in IndexedDB, never `localStorage`.
- On submit, the user is sent to Google sign-in and returned to the current page. The retained content is not submitted automatically; the user confirms by pressing the composer action after returning.
- Authenticated contributors can create, read their latest private drafts, update, and delete their own draft. The server obtains the owner from the Auth.js session; client-supplied user IDs/statuses are rejected.
- The button says **Save draft** once signed in. The success message says the draft is private and not public until moderation exists. Clearing a saved draft is explicit.
- Draft records are assigned a 30-day expiry. An operator cleanup command is provided; automatic scheduling is not configured yet. Browser IndexedDB data is retained until the user removes it or clears browser data.

## 3. Database and migration

Added Drizzle definitions for Auth.js `users`, `accounts`, `sessions`, plus `community_posts`, `community_post_attachments`, and private `community_uploads`. Post status and moderation status are separate enums. The posts table enforces the 1,000-character cap, allowed category labels, and HTTP(S)-only URLs. Foreign keys, owner/timeline/expiry indexes, and attachment type/size checks are included. These additions do not alter job aggregation tables, source assessments, job eligibility decisions, or existing source activation state.

Generated migrations: [`0008_large_madame_masque.sql`](../drizzle/0008_large_madame_masque.sql) and [`0009_new_kabuki.sql`](../drizzle/0009_new_kabuki.sql). They create new enum types/tables and add a unique index ensuring one attachment per post; they contain no `DROP`, truncation, or deletion of existing records. The local migration journal was appended once per migration. `npx drizzle-kit check` passed and `npm run db:generate` reported no further schema changes.

**Migration was not applied.** The repository contains migrations through `0007`, but no connection to a known isolated development Neon branch was verified. The live schema and its applied migration hashes were not queried. Do not run `npm run db:migrate` until a nonproduction database is selected and confirmed. Production migration still needs separate approval.

## 4. Draft APIs, public feed, and privacy

Added:

- `GET/POST /api/community/drafts` — list the signed-in user's unexpired drafts and create a private draft.
- `PATCH/DELETE /api/community/drafts/[id]` — owner-only draft edits and deletion.
- `GET /api/community/posts` — public chronological pagination using a stable timestamp/ID cursor.

Mutating requests require a same-origin `Origin`, authenticated session, bounded JSON body, server-side validation, database ownership checks, and per-user creation limits. Posts are never read publicly unless `status = published`, `moderation_status = approved`, they are not deleted, and they have not expired. No C3 endpoint can set publication or moderation status. Public DTOs contain display name/avatar but not email, OAuth account data, or session tokens. External URLs are validated and are not fetched by WERKS.

The Privacy page now discloses Google account data, public name/avatar visibility if a future post is approved, private drafts/images, the current 30-day expiry and manual cleanup, and the account deletion contact path. Account deletion is not self-service; the operator must remove private storage objects and account data. A support request path exists, but an admin deletion UI/automation does not.

## 5. Image storage and controls

Implemented an optional server-only Cloudflare R2 adapter. With credentials configured, it creates short-lived signed POST uploads into a private quarantine key. The browser cannot read bucket credentials. Uploads are limited to one selected image, 5 MB, JPEG/PNG/WebP. The completion endpoint checks ownership and expiry, validates actual image decoding and declared format, caps dimensions/pixels, rotates and re-encodes to WebP (removing EXIF metadata), stores the processed object privately, and marks it validated. Only a validated upload owned by the user can be attached to that user's private draft. There is no public image URL/serving endpoint in C3.

**Historical, retired command:** the former `npm run community:cleanup-drafts` entry and its script are not supported release operations. The script remains in the repository as historical implementation evidence, is excluded from the release allowlists, and is not authorized for execution. Do not use it. Current database retention work is limited to the reviewed manual procedure in [the retention policy](phase-3b-retention-policy.md), indexed in the [Operations Handbook](werks-operations-handbook.md). That procedure does not perform external R2 object cleanup.

R2 account, bucket, access keys, CORS rules, billing activation, and real upload were not configured or tested. Cloudflare's current [R2 pricing](https://developers.cloudflare.com/r2/pricing/) lists a monthly free allowance of 10 GB-month storage, 1 million Class A requests, 10 million Class B requests, and free egress, with charges above the allowance. The [R2 setup guide](https://developers.cloudflare.com/r2/get-started/) requires account setup and subscription/checkout. No billable resource was created. A private bucket CORS policy must allow the WERKS origin to POST signed uploads before browser uploads can work.

## 6. Environment setup required

Added placeholders to [`.env.example`](../.env.example). Keep real values only in an ignored local `.env.local` or approved deployment secret settings; never use `NEXT_PUBLIC_` for these values.

Required to enable Google auth and draft persistence:

- `DATABASE_URL` — application runtime connection to the selected database.
- `AUTH_SECRET` — generate locally with `openssl rand -base64 32`.
- `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET` — Google OAuth Web client credentials.
- `AUTH_URL` — `http://localhost:3000` locally; production base URL only after deployment setup.

In Google Cloud, configure an OAuth Web client with authorized JavaScript origins `http://localhost:3000` and `https://www.werks.id`; add redirect URIs `http://localhost:3000/api/auth/callback/google` and `https://www.werks.id/api/auth/callback/google`. The production values are documented only; no Vercel or Google settings were changed.

Optional for image uploads:

- `R2_ACCOUNT_ID`
- `R2_ACCESS_KEY_ID`
- `R2_SECRET_ACCESS_KEY`
- `R2_BUCKET_NAME`

For local setup, first use a nonproduction database with migration `0008` applied; then add Google credentials and `AUTH_SECRET` to local `.env.local`. If testing images, separately configure a private R2 bucket and its CORS policy. Sign-in is intentionally disabled until database, secret, and both Google credentials are present. The `.env.example` values are placeholders and are not usable credentials.

## 7. Cost assessment

- **Auth.js:** open-source software; no Auth.js per-user subscription is introduced. A Google OAuth client/project is required. Google Cloud account billing/quotas were not inspected, so no claim is made about the user's account charges or quota status.
- **Neon / Vercel:** existing services are reused; the current account plans and incremental usage cost were not inspected.
- **Cloudflare R2:** no bucket or paid service activated. The documented free allowance is stated above; beyond it, storage and request overages follow Cloudflare's published rates. Account/checkout setup is a prerequisite according to the R2 setup documentation.
- No new paid service was enabled.

## 8. Tests and build verification

- `npm run typecheck` — passed.
- `npm run lint` — passed with no lint findings.
- `npm run test:community-ui` — passed, 13 tests (including input validation, draft ownership/status guards, public loader rules, and image decode/re-encoding).
- `npm run test:aggregation` — passed, 61 tests.
- `npx drizzle-kit check` — passed for the local migration journal/snapshots.
- `npm run db:generate` — migration generated; rerun reported no schema changes.
- `npm run build` — passed; Next.js compiled the new auth and community API routes.
- `git diff --check` — passed.

These are local unit/build checks. No real Google OAuth login, Neon query/migration, R2 upload, production runtime, or GitHub/Vercel configuration was tested. npm reported 12 dependency advisories after install (11 moderate, 1 high); they have not been individually audited or remediated in this phase.

## 9. Remaining blockers before Phase C4

1. Select and verify an isolated nonproduction Neon branch; apply and test migration `0008` there. Do not use production until separately approved.
2. Create/configure the Google OAuth client, add local secrets, and complete a real localhost sign-in/sign-out test.
3. Decide whether to configure R2 now or leave image submission unavailable. If enabling it, create a private bucket, configure CORS, store server-only credentials, and test the signed upload/verification/cleanup flow.
4. Configure a scheduled cleanup runner for expired private drafts/uploads and verify its target before it runs.
5. Define and operationalize the account deletion/takedown process, including removal of private R2 objects before cascading account deletion.
6. Phase C4 must implement moderation and the private-to-public image approval path before any user post/image can appear in the public feed.
7. Review the 12 npm advisories before a production release.

## 10. Files changed

Authentication, UI, and privacy: `auth.ts`, `app/api/auth/[...nextauth]/route.ts`, `components/account-control.tsx`, `components/auth-session-provider.tsx`, `components/site-shell.tsx`, `app/layout.tsx`, `components/community-post-composer.tsx`, `components/community-post-card.tsx`, `components/community-experience.tsx`, `components/community-feed.tsx`, `app/[info]/page.tsx`, `app/globals.css`, `types/next-auth.d.ts`, `types/community-post.ts`.

Data, validation, storage, and tests: `db/schema.ts`, `drizzle/0008_large_madame_masque.sql`, `drizzle/0009_new_kabuki.sql`, `drizzle/meta/0008_snapshot.json`, `drizzle/meta/0009_snapshot.json`, `drizzle/meta/_journal.json`, `lib/auth-configuration.ts`, `lib/community-draft-storage.ts`, `lib/community-image-validation.ts`, `lib/community-input.ts`, `lib/community-posts.ts`, `lib/community-request.ts`, `lib/community-storage.ts`, `app/page.tsx`, `app/api/community/drafts/route.ts`, `app/api/community/drafts/[id]/route.ts`, `app/api/community/posts/route.ts`, `app/api/community/uploads/route.ts`, `app/api/community/uploads/[id]/complete/route.ts`, `scripts/cleanup-community-drafts.ts`, `tests/community-auth-persistence.test.ts`, `tests/community-feed.test.ts`, `package.json`, `package-lock.json`, `.env.example`, and this report/implementation-plan update.
