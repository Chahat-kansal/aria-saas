# RUN — FIX-SWEEP-A (autonomous, RULE 20)

Branch `fix-sweep-a` (worktree `/home/claude/wt/sweep-a`, from `main` @ 8459a98). Not pushed (coordinator merges).
Gates per phase: tsc 0 · vitest green · eslint (changed files) 0 · `npm run eval:ask` ≥ floor · canon rail `--working-tree` pass.
`npm run build` skipped per sprint instruction. Baseline eval: 34/34.

## SUMMARY
_(filled at the end)_

---

## PHASE 1 — /api/aria/cash-commentary ownership check

**Premise verified** — route took `business_id` from the body and called Haiku with it; no ownership read at all.
`verifyBusinessOwnership()` exists in `src/lib/active-business.ts` but has **0 callers** and uses `.single()` with the
error discarded; the dominant pattern in `api/aria/*` (winback, actions, supplier-ai-suggestions…) is an inline
`businesses` read on `id` + `user_id` → 404. That pattern was used, with `.limit(1).maybeSingle()` and the error checked
(500 "Could not verify business" — never treated as owned).
**Changes** — `src/app/api/aria/cash-commentary/route.ts` (+7). New `route.test.ts` (4 tests: not-owned → 404 and no model
call; filters on id AND user_id; read error → 500, no model call; owner → 200).
**Consumer test** — only consumer is `dashboard/cash-flow/page.tsx` (sends its own business id); 404 for a foreign id is new
behaviour only for callers who were never entitled. Proceeds.
**Mutation** — removed the `!owned → 404` line → **1 red** (the 404 test).
**Sweep** — `api/aria/*/route.ts` that read `business_id` from the client with no recognisable ownership check: 5 flagged
(actions, staff-talk, business-chat, chat, business-brain) — **all 5 false positives** on inspection (actions has a local
`ownsBusiness`; staff-talk rejects a client business_id; the other three go through `collectBusinessData(id, { userId })`
and 404 on no business). 0 changed.
**Cost** — no LLM call added; a foreign-business call no longer reaches Haiku.
**Gates** — tsc 0 · vitest 438 files / 3583 tests green · eslint 0 · eval 34/34 · canon rail pass.
