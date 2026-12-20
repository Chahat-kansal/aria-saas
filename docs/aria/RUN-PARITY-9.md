# RUN — PARITY-9 · Sharing & collaboration (O1–O3, O5, O6, C15, G4, J5; O4 cheap)

Branch `parity-9-sharing` · worktree `/home/claude/wt/share` · autonomous (RULE 20) · NOT pushed (common brief).

## SUMMARY (one screen)

_Filled in at the end of the run — see bottom of file while in progress._

---

## PREFLIGHT (live, 21 Dec 2026, Supabase nxfzippunqvqsvkmwtjv, read-only)

- `aria_shares`, `aria_share_comments` — **LIVE** (ddl-pack 08 applied). Columns and CHECKs match the pack
  byte-for-byte: link ⇒ viewer + no email; invite ⇒ email; role ∈ viewer/commenter/editor; token_sha256
  `^[0-9a-f]{64}$` UNIQUE; ≤ 90 days; pin only on artifacts; revoke pair. RLS: owner select only; no
  invitee policy (by design — the token is resolved server-side).
- `aria_artifact_versions` LIVE (BRAIN-8). `aria_goals` LIVE (PARITY-4). `aria_conversations.is_incognito`,
  `deleted_at` LIVE.
- Existing share mechanisms found (reports understate): `aria_task_outputs.share_token` + `/share/output/[token]`
  (raw token, never expires, no revoke), `dashboard_share_links`, legacy `conversations.share_token`,
  `staff_invites`. **All left untouched (RULE 0).** New surfaces write only `aria_shares`.
- Role model: `src/lib/access/membership.ts` (owner = businesses.user_id; member = pos_users.auth_user_id,
  role owner|manager) + `mask.ts`. **Ask Aria, goals and skills resolve the OWNER's business only**
  (`withBusinessContext → resolveOwnerBusinessId`). There is no "accountant" or "staff" Ask role anywhere.
- Email: canonical `sendEmail()` in `src/lib/external-apis.ts` (Resend, logs every send, returns false
  when `RESEND_API_KEY` is missing). Reused — no new sender.
- Saved prompt "recipes": **no table exists** (`recipes` = food recipes; `aria_skills` = system-prompt
  additions, kind CHECK skill|agent, and `aria_skills.share_token` is deliberately closed by test V5).
- Comments: `aria_share_comments` LIVE → O4 is cheap and is built (P4).

## PHASE 1 — Share a chat, a document or a goal (O1, O2, O5, O6/G4 link half)

- files: `src/lib/sharing/{tokens,shares,view,fake-db}.ts`, `src/lib/sharing/sharing.test.ts`,
  `src/app/api/aria/shares/route.ts` (GET list · POST create link), `src/app/api/aria/shares/[id]/route.ts`
  (DELETE revoke), `src/app/share/v/[token]/{page,not-found}.tsx`, `src/components/aria/SharePanel.tsx`;
  additive mounts in `ArtifactCard.tsx` (+3), `AskAriaTransition.tsx` (+4, header — the removed share button
  comes back now that a real thread share exists), `dashboard/aria/goals/page.tsx` (+3).
- behaviour: private by default; a link = 256-bit token shown once, SHA-256 stored; view-only; 1/7/30/90-day
  expiry (one minute inside the table cap); revoke is a timestamp read on every request (page is
  force-dynamic, no cache) → immediate 404. Page: no app chrome, `noindex,nofollow`, `referrer: no-referrer`,
  artifact HTML in the same sandboxed iframe + no-network CSP as BRAIN-8's card.
  Leak rules: artifact pinned to the version current at share time (a later edit never leaks into an old
  link); chat frozen at share time (messages with ts ≤ share.created_at), superseded drafts / system rows /
  provenance / download URLs / sentinels dropped; a chat made private or deleted, a goal archived → 404.
  Private (incognito) chats cannot be shared at all. Max 25 live shares per item.
- sibling sweep: share routes/pages (`find src -path "*share*"`) = 13 files; none reads `aria_shares`
  (0 hits before this phase). Inline `Fraunces` font stacks in new files: 4 → fixed to the
  `var(--font-fraunces, …)` rule (caught by phone-audit-6 in the full suite).
- mutation: removed `!s.revoked_at` from `isLive` → 2 tests red (revoked link resolves; revoked page not 404).
  Restored → 19/19 green.
- live proof (rolled-back DO block): valid link insert with expiry now+90d−1min accepted; link+commenter
  rejected by `aria_shares_link_is_viewer`; invite without email rejected; invite+commenter+email accepted.
  `PROOF_ROLLBACK ok=4 (expect 4)` — nothing persisted.
- gates: tsc 0 · eslint 0 on changed files · vitest full 5057/5059 before the font fix (the 2nd failure was
  an encryption beforeEach timeout under load, green on re-run) → sharing + phone-audit-6 green after it ·
  eval:ask 323/343 pass^5 (baseline, unchanged by this phase) · canon-rail-guard run after commit.
- NOT done: the old `/share/output/[token]` links (raw token, no expiry) are untouched — migrating or
  expiring them changes existing customer-visible links → founder call.
