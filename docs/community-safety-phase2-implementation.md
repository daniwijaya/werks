# WERKS Community Safety & Moderation — Phase 2 Implementation Notes

Status: implemented locally for review. No database migration was executed and no production deployment was made.

## Phase 2A — Public reporting and link safety

- Reporting accepts signed-in and signed-out visitors. Anonymous users are not asked for name, email, or phone.
- An HttpOnly, SameSite=Lax, Secure-in-production random cookie is used for duplicate/rate-limit grouping. The database stores a daily HMAC pseudonym, not the cookie token or raw IP. The cookie expires after 24 hours; the HMAC key is date-scoped.
- A report reference uses random bytes and is an acknowledgment only. There is no public tracking endpoint or email notification.
- Authenticated reporters are limited by account; anonymous reporters by the pseudonymous cookie. Reports per post also have a 24-hour cap. A transaction lock and unique indexes protect concurrent duplicates.
- Report submission queues the item for human review and does not call OpenAI or Web Risk. The existing post-publishing moderation remains in place. The legacy report-retry endpoint is disabled so old reports cannot be used to trigger repeated provider checks; unresolved legacy reports remain available to admins.
- Existing post moderation results are available to authorized moderators. Provider failures are never represented as a clean result.
- Automatic temporary hiding may use only a cached, previously recorded severe OpenAI signal or Web Risk malware/social-engineering/unwanted-software signal on the post. Reports do not trigger another provider call. Rule-based scam, factual, copyright, URL-format, and relevance findings remain human-review signals. The decision is recorded; report volume does not hide a post. A temporary hide stays hidden until an authorized moderator restores it; no automatic timer is implemented.
- External links in community post cards show a keyboard-accessible confirmation dialog with the approved safety copy before navigation. The destination remains HTTPS/HTTP validated by the existing post input and opens with `noopener noreferrer`.

## Phase 2B — Admin moderation

- Route: `/admin/moderation`.
- Sections: Overview, Reports, Moderation History.
- The report API exposes a bounded, filtered, paginated queue, post preview, existing automated decision metadata, report details, and event history. It does not expose anonymous tokens or IP addresses.
- Each page/API request checks the existing `COMMUNITY_ADMIN_USER_IDS` allowlist server-side. No administrator is granted automatically.
- Moderators can set report status and priority, add a bounded internal note, remove a post, or request the existing safe restore/reassessment path.
- Changes write append-only `community_moderation_events` with actor, action, reason, previous/new report status, note, and timestamp. Existing post audit events remain intact.

## Migrations 0012–0016

Files: `drizzle/0012_loud_sersi.sql` through `drizzle/0016_friendly_strong_guy.sql`.

- Both migrations are additive apart from changing the reporter FK from delete-cascade to set-null and replacing its unique index with a partial unique index so anonymous reports are representable.
- Existing report rows receive a reference derived from their existing random UUID before the column becomes non-null. Existing human-review status/severity/priority use safe defaults (`new`, `medium`, `normal`). No rows are deleted.
- New enum types distinguish human review status, priority, and severity from the existing automated-processing status.
- The new moderation event table uses `SET NULL` references so event records are not deleted with a user, report, or post.
- 0013 initially enforces one reporter identity. 0014 relaxes the check to allow both identity columns to become null if a linked account is later removed, while forbidding two identities on one report. 0015 adds the created-time index used by the anonymous global cap. 0016 adds the reversible `temporarily_hidden` post status used by narrow high-confidence safety signals.
- Rollback recommendation: roll back application code first. Do not drop new columns/tables or rewrite existing reports automatically; use a separately reviewed forward-fix if needed. Test the full chain only against an explicitly isolated disposable development branch.

## Founder moderation SOP (lightweight)

1. Sign in with the founder account listed in `COMMUNITY_ADMIN_USER_IDS`, then open `/admin/moderation`.
2. Review **Urgent** reports first. Check the post content and destination carefully; automated flags are signals, not employer/job verification.
3. Mark a report **Under review** while investigating. Record concise factual notes only; avoid unnecessary personal information.
4. Remove content when review supports a policy violation. Restore only through the dashboard action, which invokes the existing reassessment flow.
5. Mark the report **Resolved** or **Dismissed** and record the reason. Verify the decision appears in Moderation History.
6. For suspected immediate harm, phishing, malware, or exposed personal information, review promptly when the dashboard is next checked and use the Contact channel `werks.indonesia@gmail.com` for appropriate follow-up. The current system sends no urgent alert and does not guarantee response times; do not advertise an SLA.
7. Appeals/takedown requests received by email are handled manually. Keep correspondence outside WERKS only as long as operationally necessary and follow the approved retention policy.

## Retention and production readiness

The existing publication code sets a 30-day expiry for published posts. The proposed 180-day resolved-report retention, 365-day moderation-audit retention, unresolved-report retention, and Neon backup treatment remain provisional and require separate approval/legal review. The anonymous rate-limit cookie expires after 24 hours, but that does not define report retention. This implementation adds no scheduled deletion and performs no permanent cleanup.

Before release, confirm the production admin allowlist and founder access, moderation inbox monitoring, Neon backup configuration, provider settings/quotas, applicable retention policy, migration target, and legal review. Do not release public reporting until the isolated test migration and admin workflow have passed review.

## Deferred Phase 2C

Do not implement account warnings, temporary suspension, permanent bans, or session revocation in 2A/2B. Future work should add a restriction record and account audit events; centrally enforce active restrictions on every authenticated mutation; delete/revoke database sessions when restrictions begin; define suspension duration, appeals, restoration, notice, and evidence standards; and test active-session bypass attempts. Durations and enforcement policy require separate approval.

## Cost and tests

No paid service or dependency was added. New costs are limited to existing hosting execution and Neon reads/writes/index storage. Public report submissions do not invoke moderation providers. Existing publishing moderation continues using configured providers, subject to their quotas.

Acceptance coverage is in `tests/community-interactions.test.ts` and existing community suites. Run community tests, aggregation tests, typecheck, lint, build, and Drizzle migration checks before review. Never run migrations against production as part of this phase.
