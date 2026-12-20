# RUN — PARITY-9 · Sharing & collaboration (O1–O3, O5, O6, C15, G4, J5; O4 cheap)

Branch `parity-9-sharing` · worktree `/home/claude/wt/share` · autonomous (RULE 20) · NOT pushed (common brief).

## SUMMARY (one screen)

**Done — 4 phases, 4 commits, 0 halted** (`76388ae` P1 · `fd24e6c` P2 · `9c426a0` P3 · P4 = this commit). Not pushed
(brief: never push; Vercel builds on merge). Gates on the final tree: tsc 0 · eslint 0 · vitest 570/570 files,
5072 tests · eval:ask 341/361 pass^5 (94.5%, baseline 94.2%, +18 tasks all green) · canon-rail-guard pass.

What the owner gets:
- **Share** on every Ask chat (header ↗), every document card, and every goal: view-only link (1/7/30/90 days)
  or a named **invite** by email as *Can view* or *Can view and comment*. Private by default; **Turn off** works
  on the next request (404). The shared page has no app chrome, is noindex/no-referrer, shows that ONE item
  only — a chat frozen at share time, a document pinned to the version shared, a goal's own fields.
- **Comments** on shared items between the owner and invited commenters.
- **Recipes** (✦ in Ask): 9 Aria-made starter questions; tap fills the box.

Three things the founder most needs to know:
1. **Role-scoped Ask for managers/accountants/staff is PARKED** — Ask only knows the owner today; letting a
   member in is a new authorisation decision (design sketched in P2). Until then people get exactly the items
   you share with them.
2. **Switch on:** `RESEND_API_KEY` (invite emails; without it the invite is saved and you copy the link) and
   `NEXT_PUBLIC_APP_URL` (the host used in share links; falls back to https://www.ariaos.site).
3. **Needs your yes:** DDL 13 (`aria_prompt_recipes`, business-saved recipes shared with the team); the
   cross-venue recipes gallery and franchise skill sharing (cross-tenant); whether to retire the old
   never-expiring `/share/output/[token]` links. Router finding in P3 (typed "How did last week go?" can hit
   the context-free lane) for the next Ask-quality sprint.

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

## PHASE 2 — Role invites by email (O3, G4/O6 invite half)

- files: `src/lib/sharing/invite.ts` (new), `src/app/api/aria/shares/route.ts` (mode `invite`),
  `src/components/aria/SharePanel.tsx` (Invite someone: email + Can view / Can view and comment),
  `src/lib/sharing/sharing.test.ts` (+5).
- behaviour: the owner invites an accountant / manager / partner to ONE item as viewer or commenter. One
  transactional email via the canonical `sendEmail()` (Resend; logged in email_send_log). Title HTML-escaped;
  business name read from `businesses.name` (unknown → "A business on Aria", never invented). Email not
  connected (`RESEND_API_KEY` unset) or send failed → the invite still exists, `email_sent:false`, and the
  owner gets the link to send themselves, in plain words. `editor` is refused with a 400.
- **PARKED (authorisation):** "roles limit what they see in Ask" for a manager/accountant/staff member. Ask
  Aria, goals and skills resolve ONLY the owner's business (`withBusinessContext → resolveOwnerBusinessId`);
  the only member model is `pos_users` (owner|manager) via `resolveMembership`, used by the owner app, with
  `mask.ts` scrubbing pay keys. Letting a member into Ask means widening the Ask resolver to members and
  deciding per-role data scopes (accountant = finance without staff pay; staff = nothing financial) — a new
  authorisation decision that cannot be made by reusing an existing check. Founder call. Candidate design
  for that sprint: `resolveMembership()` in the Ask route + a role → snapshot-section allow-list +
  `PAY_KEYS` from `mask.ts` applied to tool results. Until then, an accountant gets exactly the items the
  owner shares (e.g. the BAS pack as a commenter) — which is the O3 row's own example.
- **PARKED:** `editor` role for invitees (an outsider triggering paid AI edits inside the business).
- sibling sweep: Resend senders `grep -rln "api.resend.com\|sendEmail(" src` → 20+ raw callers exist; this
  phase adds 0 raw callers (uses `sendEmail`). Staff portal invites (`staff_invites`) untouched.
- mutation: (a) `escapeHtml` made identity → 1 red (title `<script>` reaches the email); (b) editor guard
  removed → 1 red. Restored → 24/24.
- gates: tsc 0 · eslint 0 · sharing suite 24/24.

## PHASE 3 — Shared goals, starter recipes, shared skills (G4, O6, C15, J5)

- **Shared goals (G4/O6): DONE through P1+P2**, no new code: a goal is shared from the Goals page by link or
  by a named invite (viewer/commenter). The shared view shows the goal's own fields only.
- **Starter recipes gallery (C15, Aria-made half):** `src/lib/sharing/recipes.ts` (9 recipes, vertical
  filter; unknown industry → all), `src/components/aria/RecipesSheet.tsx` (✦ in the Ask header; tap fills the
  box, the owner edits and sends — nothing runs on its own). Both sheets are portalled to `<body>` because
  the Ask header styles every `.th .r button` as a 32px circle (found while mounting).
- **Ask eval:** `src/lib/aria/evals/ask/tasks-parity9.ts` (18 route tasks, one import line in
  `ask.eval.ts`): each recipe, under the expected verdict AND under a worst-case `general` verdict, must reach
  a lane with business context and never the action planner. **First run: 4 of 18 red** — "How did last week
  go…", "Which day and hour were my slowest…", "…rostered hours with my expected takings…", "…my regular
  customers…" all fell to the context-free `general` lane when classified general. Fixed IN DOMAIN by giving
  each prompt an anchor the router already reads (`my takings`, `my sales`, `my roster`, `my regulars`).
  Result: eval:ask **341/361 pass^5 (94.5%)** vs baseline 323/343 (94.2%) — all 18 new tasks green, no
  existing task changed state.
- **DISCOVERED (router, not fixed — outside domain):** an owner TYPING "How did last week go compared with the
  week before?" or "Which of my regular customers haven't been back?" gets the context-free lane whenever the
  classifier says `general`. `BUSINESS_INTENT_RE` (run-turn.ts:188) has no "last week / my busiest / my
  regular customers / my expected takings" shapes. Candidate for the next Ask-quality sprint.
- **PARKED (DDL):** business-saved recipes shared with the team → `docs/aria/ddl-pack/13_parity9_team_recipes.sql`
  (new `aria_prompt_recipes`; `aria_skills` cannot hold them — it is a system-prompt addition applied every
  turn, and its share_token is deliberately closed by test V5).
- **PARKED (founder decision):** cross-business recipes gallery (other venues' templates) and J5 skills shared
  between a group's venues (cross-tenant / franchise). Within one business, `aria_skills` are already
  business-wide, so "shared skills" for the owner's own team needs no change until members can use Ask (P2 park).
- mutation: a recipe given "Send them a discount." → the no-action test goes red; the eval itself went red
  4× on the first drafts (recorded above). Restored → 27/27.
- gates: tsc 0 · eslint 0 · sharing 27/27 · eval:ask 341/361 (floor held).

## PHASE 4 — Comments on shared items (O4, cheap: `aria_share_comments` is live)

- files: `src/lib/sharing/comments.ts`, `src/app/api/aria/shares/comments/route.ts` (owner GET/POST),
  `src/app/api/public/share/[token]/comments/route.ts` (invitee POST — under `/api/public/` so the middleware's
  per-IP public rate limit applies), `src/app/share/v/[token]/CommentBox.tsx`, page + SharePanel additions,
  tests (+5).
- rules: owner comments (share_id NULL, "Owner"); an invite with role **commenter** may comment; a viewer
  invite or any public link → 403 and never sees comments; a commenter sees the owner's comments and their
  OWN, never another invitee's; revoked/expired → 404 (route) / 403 (lib); 1–4,000 chars; ≤ 200 per invite;
  artifact comments carry the version that was shared.
- NOT done: Aria as a comment participant (O4 "= M53 CHATTER"), notifying the owner when a comment arrives
  (needs a notification decision), comments on any record beyond the three shareable kinds.
- mutation: (a) role check dropped from `canComment` → 1 red (viewer could comment); (b) commenter visibility
  filter dropped → 1 red (invitee A saw B's note). Restored → 32/32.
- live proof (rolled-back DO block): commenter invite + invitee comment + owner comment accepted; blank body
  rejected by `aria_share_comments_body_check`; revoke pair update accepted. `PROOF_ROLLBACK ok=4 (expect 4)`.
- **rendered proof:** the real `/share/v/[token]` page component rendered to HTML with `react-dom/server`
  (admin client's fetch answered from in-memory rows — no network, no prod writes):
  - link → chat: title, "As it was on 20 December 2026 · link expires 19 January 2027", the two messages up
    to the share time; the later message, the `[DELIVERABLE:…]` sentinel and provenance absent; header says
    "view only"; no comment box.
  - commenter invite → goal: "Revenue: $50,000.00", period, instructions, "you can comment", the owner's
    comment and the comment box.
  - revoked link → `NEXT_NOT_FOUND` (HTTP 404).
  Not verified in a browser (no cloud browser in this run; no dev server/build in the sandbox).
- gates: tsc 0 · eslint 0 · **full vitest 570 files / 5072 tests green** · eval:ask 341/361 (P3; P4 does not
  touch Ask).
