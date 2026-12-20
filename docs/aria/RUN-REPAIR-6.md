# RUN-REPAIR-6 — eight bugs found by today's sprints

_Summary at the top is written last; per-phase entries below are appended as each phase commits._

Branch `repair-6` (worktree `/home/claude/wt/repair6`), from `main` @ `456226f`. Never pushed. No DDL.

---

## PHASE 1 — live-stream viewer count could be set by anyone

- **Premise verified.** `POST /api/community/live/viewers` had no session, no ownership check, took any
  number, and overwrote `peak_viewers` (so peak could fall). `community_live_streams` live: `viewer_count`,
  `peak_viewers` integer; status CHECK `active|ended`.
- **Consumers.** No in-repo caller POSTs this route (the broadcaster page only GETs it; viewers count presence
  client-side). So no existing caller is affected by the new refusals.
- **Change** (`src/app/api/community/live/viewers/route.ts`): signed-in user required (401); the stream must be
  active (404) and the user must pass `userCanUseBusiness` for the stream's business (403); `count` must be a
  whole number 0..100,000 (400); per-stream rate limit `live-viewers:<id>` 30/min via `lib/rate-limit.limit`
  (429); `peak_viewers = max(stored, count)`; stream read + update errors read (500). Success body unchanged
  `{ ok: true }`. GET unchanged.
- **Test** `viewers-guard.test.ts` — 9 cases (anon, non-owner, bad counts, rate limit, legit update, peak
  monotonic, write error, ended stream, GET unchanged).
- **Mutation.** Removed the 401 + 403 gates → 2 tests red (anon, non-owner). Restored.
- **Sweep.** Other writers of `viewer_count`/`peak_viewers`: **0** (only a select in `community/live/route.ts`).
- **Decision (standing table: two plausible implementations).** "Viewer session" vs "increment-only":
  viewers here are anonymous presence, so there is no viewer session to require; the only party that can
  legitimately know the tally is the broadcaster. Chose owner/POS-user session + bounds + rate limit + monotonic
  peak. Increment-only `viewer_count` was rejected: a live count must be able to fall when viewers leave.
- **RULE 13.** This touches route auth; `npm run test:smoke` needs `next build && next start`, which this
  sandbox cannot run (brief: do not run build). **Smoke suite NOT run** — run it before this ships.
