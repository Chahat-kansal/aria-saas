# RUN — OTHER-AI-45 · best of other AIs, rebuilt on the ledger

Branch `other-ai-45` (worktree `/home/claude/wt/otherai`), from `main` @ 384ebc5. Autonomous (RULE 20). Not pushed (brief).

## SUMMARY
(written at the end)

## P0 — the list
`docs/aria/OTHER-AI-45.md`: 48 numbered items — 29 already built (file cited), 8 BUILD NOW (#30–#37), 11 parked with reasons.
Preflight (live, 21 Dec): `aria_condition_alerts` (11 cols, no CHECK on condition_type, 1 row), `aria_goals` (CHECKs: metric enum, unit aud|pct|count),
`aria_outcomes` (3 verdicted rows on Sip, all 7-day-revenue metric), `aria_user_tasks` (status CHECK), `aria_task_outputs` (output_kind CHECK),
`pos_products` (stock_quantity = current_stock on all 74 Sip rows; reorder_point + low_stock_threshold set on all 74),
`pos_sales.customer_id` (707 of 1,802 completed Sip sales). No DDL needed for any NOW item.

## P1 — Money found (/saved) + walk-in regulars (/regulars) — items #30, #31
- files: `src/lib/aria/skills/runners-ledger.ts` (new, +250), `runners-ledger.test.ts` (new), `registry.ts` (+2 skills), `types.ts` (+2 output kinds),
  `invoke.ts` (`naturalSkillSlug` — plain words reach the skill), `ask/strategies/skill.ts` (+3), `aria-tools.ts` (run_skill enum +2),
  `skills.test.ts` (built-in list now 8 — comment says why), eval: `tasks-otherai.ts` (new), `otherai/eval-compute.ts` (new), one import + one case in `ask.eval.ts`, subject in `tasks.ts`.
- Money found reads `aria_outcomes` (7-day takings at approval vs 30 days on, outcome-learning.ts) and `roster_edit_after_price` rows (roster-price-ledger.ts).
  **"Saved by Aria" is always unknown** (no holdout); takings deltas are listed, never summed (overlapping windows); roster deltas are summed (separate weeks); unpriced edits are unknown, never $0.
- Regulars: completed sales with a customer attached, last 8 weeks, ≥2 visits on this venue weekday, usual item, days since; names only.
- Live data (read-only): Sip has 0 linked sales since 12 Aug and 0 roster-edit rows, so today both skills answer honestly with "none" + the reason. Verified by SQL, not through a running app (no session).
- sweep: other hard-coded skill-id lists → 2 in `aria-tools.ts` (both extended), 1 test list (updated). 0 others.
- mutation: removed the natural-language clause from `isSkillInvocation` → eval 4/6 (2 route tasks red), unit 4 red. Restored.
- gates: scoped tsc (every changed file + imports, `tsconfig.oa.json`, not committed) 0 — full tsc OOM-killed twice (137) on the shared 8 GB box · eslint 0 · canon-rail (base + working tree) pass · vitest 594 files / 5,295 tests green · eval (otherai slice) 6/6 pass^5.
- cost: no LLM call. +$0.0000/business/day.
