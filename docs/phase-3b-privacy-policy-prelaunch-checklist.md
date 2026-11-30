# Phase 3B.3 — Privacy Policy Pre-launch Review Checklist

**Status:** The revised page at `/privacy` is a factual pre-launch draft. Do not treat it as final legal advice, a compliance certification, or evidence that production settings have been verified.

## Publication blockers — resolve before removing the draft label

- [ ] Confirm the responsible controller's legal identity, contact details, and the correct name to publish. This checklist does not infer a legal entity from the WERKS brand or email address.
- [ ] Have Indonesian privacy counsel map each processing purpose and data category to a lawful basis. The public policy currently does not invent or assign those bases.
- [ ] Review the rights and request procedure, identity-verification steps, legally applicable response periods, deletion notices, complaint handling, breach response, and any retention exception.
- [ ] Review whether the moderation and account-restriction process needs a data-protection impact assessment or a designated privacy-function officer under UU No. 27 Tahun 2022.
- [ ] Review international transfers and any required recipient-country, binding safeguard, or consent analysis. Do not publish a claim that safeguards are in place until verified.
- [ ] Confirm the intended audience and legal treatment of children's data; no WERKS age-verification control was identified.
- [ ] Confirm the legal and operational basis for each adopted retention period. The proposed 30-, 365-, and 7-day periods are not statutory periods and are not all enforced by the current cleanup tool.

## Production and operational verification

- [ ] Verify the effective production Vercel environment, canonical host, Function Region, runtime/build-log retention, and the actual Neon connection target without exposing secret values.
- [ ] Complete Google OAuth Branding/domains and publish-readiness work; verify the production redirect URI, effective scopes, and credentials.
- [ ] Verify Neon production region, retention/recovery window, backup ownership, restore procedure, and how post-backup deletions and restrictions are reconciled after recovery.
- [ ] Verify the effective OpenAI project used in production, moderation endpoint retention, per-call logging, and data-sharing settings. Do not assume Zero Data Retention.
- [ ] Confirm provider terms/roles and relevant processing locations for Google, Vercel, Neon, OpenAI, and Sociabuzz. Verify Sociabuzz checkout fields and payment processors without making a contribution.
- [ ] Confirm the privacy inbox is monitored, deliverable, and operationally owned; document daily request/report review, statutory deadlines, incident escalation, manual appeals, and requester identity verification.
- [ ] Keep analytics, R2 image storage, Google Web Risk, self-service deletion, and destructive workflows described as disabled unless their status changes and is reverified.
- [ ] Keep public-post expiry, database deletion, manual cleanup scope, backup retention, legal holds, and retained audit history distinct in user-facing explanations.
- [ ] Before release, ensure the reviewed Phase 3B.2 implementation and operational documentation below are included in version control through the normal repository review process. They are currently untracked in this worktree.

## Internal configuration details kept out of the public policy

The user-facing policy intentionally omits region codes, provider dashboard settings, OAuth publishing mechanics, feature-gate names, CLI procedures, development test counts, and UAT evidence. Keep those details in the [Phase 3B.1 infrastructure fact sheet](phase-3b-infrastructure-fact-sheet.md), [Phase 3B.2 retention report](phase-3b-retention-policy.md), and the relevant internal SOPs. Current owner-verified examples include Vercel's configured `iad1` Function Region, the Neon development project in Singapore, OpenAI per-call logging and sharing settings, and Google OAuth's Testing status and incomplete production redirect setup. These facts describe inspected project/dashboard scope, not verified production behavior.

## Phase 3B.2 files currently untracked

The following Phase 3B.2 files were reported by `git status --short` as untracked. This is an inventory only; no files were staged or committed:

- `docs/phase-3b-retention-policy.md`
- `lib/data-retention-preview.ts`
- `lib/retention-backup-attestation.ts`
- `lib/retention-cleanup-audit.ts`
- `lib/retention-cleanup.ts`
- `lib/retention-register.ts`
- `scripts/preview-data-retention.ts`
- `tests/data-retention-cleanup.test.ts`
- `tests/data-retention-preview.test.ts`
- `tests/retention-backup-attestation.test.ts`

## Legal references

- [UU No. 27 Tahun 2022, official JDIH Kemkomdigi text](https://jdih.komdigi.go.id/produk_hukum/view/id/832/t/undangundang%20nomor%2027%20tahun%202022)
- [UU No. 27 Tahun 2022, Database Peraturan BPK](https://peraturan.bpk.go.id/Details/229798/uu-no-27-tahun-2022?id=fnb)

These references are starting points for legal review, not a legal opinion or compliance determination.
