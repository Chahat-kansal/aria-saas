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

---

## PHASE 2 — Ask Aria honours `?topic=`

**Premise verified** — only producer of `?topic=` is `AriaSays` "Ask more" (26 page keys across the app);
`AskAriaTransition` (the default surface) read `q` and `c` only. Every "Ask more" landed on a blank composer.
**Decision (standing table: two implementations)** — `?q=` auto-sends because it is the owner's own words; `topic` is a
page label the product chose, so auto-sending would bill a model call for a question nobody asked. **Prefill, not send.**
Logged both; prefill is the revertible, no-cost one.
**Changes** — new `src/lib/aria/ask-topic.ts` (`topicPrompt()`: labels for all 26 keys, a readable fallback for unknown
keys, null for anything that is not a plain page key — a crafted URL cannot put arbitrary text in the composer).
`AskAriaTransition.tsx` (+19): one-shot effect declared after the draft-restore effect; skips when a thread URL (`?c=`) or
`?q=` is present, or when an unsent draft exists; otherwise `setInput(topicPrompt(topic))`.
**Verify** — `ask-topic.test.ts` (5): known key, unknown key, injection/oversize refused, every `<AriaSays page="…">` key in
`src/` yields a prompt, and the surface's topic block calls `topicPrompt` + `setInput` and never `ask(` (source-level, the
same style as `q-autosend.test.ts`; there is no render harness for this component).
**Mutation** — `setInput(prompt)` → `void prompt` → **1 red**.
**Sweep** — `?topic=` producers: 1 (AriaSays). Readers: now 1. `classic` page ignores topic too — not the default
surface, not changed.
**Not done** — not exercised in a browser (no session). The suggested question wording is new product copy; it is a
composer prefill the owner edits/sends, not a message sent to anyone.
**Gates** — tsc 0 · vitest 439 / 3588 green · eslint 0 · eval 34/34 · canon rail pass.
