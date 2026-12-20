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

## P2 — POS-event triggers from chat (watchers) — item #32
- files: `src/lib/aria/watchers/parse.ts` (new — strict: needs a notify phrase AND a condition), `create.ts` (new — resolves the product, saves to the existing `aria_condition_alerts`, reads back the current count and par),
  `parse.test.ts`, `alerts-watch.test.ts` (new); `ask/pipeline/run-turn.ts` (+1 candidate, `else if` after the schedule line), `ask/strategies/background-task.ts` (+watch branch);
  `intelligence/alerts.ts` (par comparison for chat watchers, new `voids_above`, owner delivery for `source:'ask'`, alert-list read error now thrown, `revenue_below` now counts completed sales only);
  `cron/proactive-tick/route.ts` (step 1b: condition alerts checked HOURLY — they were daily at h08 although the old cron comment said "every hour").
- Delivery: `deliverToOwner` (push by default, SMS/email/WhatsApp only if the owner opted in and verified), at most once per watcher per day (ledger key `runKey('watch', id, date)`), quiet hours respected. Sends to nobody but the owner.
- "Below par" = product's `reorder_point`, else `low_stock_threshold`; neither set → the watcher is refused at creation with the reason; at check time unknown is never "low".
- Live proof: rolled-back DO block inserted a watcher row with exactly the shape the code writes into `aria_condition_alerts` (accepted; rolled back by a raised exception). Not exercised through a running app (no session).
- decisions (standing table): `revenue_below` filter fixed to `status='completed'` (RULE 6 bug in the file I was changing; 1 live row of that type — its alert now ignores held drafts/refunds). Recorded, not parked: it is a correctness fix, not a wording/money/auth change.
- sweep: other condition-alert checkers → 1 (`checkConditionAlerts`, called from signal-runner h03, aria-intelligence h08, and now proactive-tick hourly; 4h debounce shared). Product-name watchers elsewhere: 0.
- mutation: disabled the owner-delivery block → 2 of 16 watcher tests red. Restored.
- gates: scoped tsc 0 · eslint 0 · canon-rail pass · vitest 596 files / 5,311 tests · **full eval:ask 424/444 pass^5** (floor 413; +11 otherai tasks all green, 0 regressions).
- cost: no LLM call. +$0.0000/business/day.

## P3 — Ask Aria Anywhere knows the record — item #33
- **Finding (failure pattern #1):** the floating Ask (`AriaFloatingPanel`) has sent `page_context: { route, page_name }` on every turn, and **nothing on the server read it** (0 readers in the ask route or pipeline). "Aria knows which page you're on" was a client-side label only.
- files: `src/lib/aria/ask/page-context.ts` (new: `pageRecordMention`, `withPageRecord`), `page-context.test.ts` (new); `src/app/api/aria/ask/route.ts` (+`page_context` in the zod body, +1 line after `parseMentions`); `src/components/AriaFloatingPanel.tsx` (shows "· about this staff member" on a record page).
- On `/dashboard/staff/<uuid>` the staff member joins the turn as an @-mention — the PARITY-10 envelope, re-read by id AND business id, minimum personal data (name, role, employment type). It also takes the turn off the context-free general lane (existing `hasMentions` rule).
- NOT mapped, deliberately: `/dashboard/customers/<id>` (that page reads `customers`; a customer mention resolves `pos_customers` — mapping would attach the wrong person or nobody). Products/suppliers have no dashboard record page (product pages live under `/pos`, where the floating Ask is hidden). Listed for a later sprint, not widened here.
- mutation: made `withPageRecord` return the mentions unchanged → 1 unit test + 1 eval task red. Restored. The ask-route wiring itself is proven by reading it, not by a route test (parseTurnInput is not exported).
- gates: scoped tsc 0 · eslint 0 · canon pass · vitest 597 files / 5,320 tests · eval otherai slice 13/13.
- cost: no LLM call. +$0.0000/business/day (a mention adds ~60 prompt tokens to that turn only).

## P4 — Named roles that work venue hours (agent builder, extended) — item #34 (and #17 extended)
- files: `src/lib/aria/agents/roles.ts` (new: 4 role templates + strict `parseRoleRequest`), `agents/hire.ts` (new: one standing job per role; hiring again moves the hour), `agents/roles.test.ts` (new);
  `src/app/api/cron/standing-jobs-scan/role-skill.ts` (new: runs the role's built-in skill in the cron, saves a `document` in aria_task_outputs, marks the job done, `deliverToOwner` once per run), `standing-jobs-scan/route.ts` (+role branch);
  `ask/pipeline/run-turn.ts` (role candidate before the schedule line; the schedule line became `else if` — same lane), `ask/strategies/background-task.ts` (+role branch first).
- Roles: **The Closer** (`/close`, daily 9pm) · **The Buyer** (`/order`, Mon 7am — draft POs, nothing sent) · **The Roster Keeper** (`/roster`, Thu 10am — proposal, never saved/published) · **The Host** (`/regulars`, daily 6:30am). "at 10pm" moves the hour.
  Composed from what exists (job skills, `aria_user_tasks.schedule`, standing rules) — the free-text agent composer (`agents/composer.ts`) is untouched; "Set up an agent called Bob" still goes there.
- Live proof: rolled-back DO block inserted the exact role job row + a `document` output and linked it (`spec @>` lookup found it) — accepted, rolled back.
- mutation: removed the "already hired" check → the no-twin test went red (1). Restored.
- gates: scoped tsc 0 · eslint 0 · canon pass · vitest 598 files / 5,334 tests · **full eval:ask 430/450** (floor 413; +17 otherai, 0 regressions).
- cost: no LLM call (skills are code). +$0.0000/business/day.

## P5 — Goals measured from the ledger + goal → campaign draft — items #35, #36
- files: `src/lib/aria/goals/progress.ts` (new), `goals/campaign-draft.ts` (new), `goals/progress.test.ts` (new); `goals/goals.ts` (`loadTurnGoal` adds the measured line; `goalFact` hands it over, else says nothing was measured as before);
  `privacy/turn-scope.ts` (`TurnGoal.progress_line?` optional); `api/aria/goals/route.ts` (GET +`progress` per goal — additive, the goals page is the only consumer); `api/aria/goals/[id]/campaign-draft/route.ts` (new POST); `dashboard/aria/goals/page.tsx` (progress bar + line, "Draft a campaign for this goal", header copy).
- Measured: revenue (getRevenueForRange — completed sales, venue calendar), average sale (same revenue ÷ same count), new customers (pos_customers created in the period, not deleted/merged). **Unknown with the reason:** gross profit % and waste (costs are placeholders), labour % (no canonical period labour-cost helper chosen), covers (nothing records covers), custom.
- Campaign draft: only for a measured, unmet sales/avg-sale/new-customer goal with ≥1 consenting customer. Code-written text, **no offer invented** (a discount is the owner's money decision), Spam Act opt-out included. Lands in Decisions (`kind goal_campaign_draft`, `notify:false`, `propose_only` in payload); approving only flips status (no execute hook for this kind) — the card says so; sending stays in Marketing. Audience is a COUNT only.
- Live (read-only): Sip has 0 goals, 0 consenting lapsed customers and no completed December sales — so today a revenue goal would read "$0.00 of …" and the draft would be refused ("no customer has agreed to marketing"). Not exercised through a running app.
- mutation: removed the "progress unknown → refuse" guard → 1 test red. Restored.
- gates: scoped tsc 0 · eslint 0 · canon pass · vitest 599 files / 5,340 tests · eval otherai 19/19.
- cost: no LLM call. +$0.0000/business/day (goal chats get one more prompt line).
- NOT done: a smoke assertion for the new POST route (RULE 13 — no prod build in this sandbox); the route uses the standard `withBusinessContext` ownership gate.

## P6 — Aria speaks first, on the shift clock — item #37
- Existing (not rebuilt): the Ask welcome already lists "what Aria noticed, ranked" (takings, decisions, low stock). What was missing is the **clock**: the same three items at 7am and at 12:30.
- files: `src/lib/aria/opener/shift-opener.ts` (new, pure), `shift-opener.test.ts` (new), `src/app/api/aria/opener/route.ts` (new GET, business-scoped, read-only), `src/components/ask-aria-ax/ShiftOpener.tsx` (new), `AskAriaTransition.tsx` (+1 import, +1 line above the noticed list — additive).
- Rules: pre-open → stock below par ("Draft the order" = `/order`, $0, drafts only) else today's regulars (`/regulars`); **service 11:00–14:30 → silent unless a decision waits**; after the rush → decisions, else stock; from 19:00 → today's takings → "Close the day" (`/close`). An unreadable fact produces nothing. 44px targets.
- Live facts (SQL, read-only, Sip at 06:01 venue time): 6 products below par, 59 pending decisions in 7 days → the opener would say "6 items below par — Draft the order". Not rendered in a browser (no session).
- mutation: let service fall through to the stock item → 1 test red. Restored.
- gates: scoped tsc 0 · eslint 0 · canon pass · vitest 600 files / 5,346 tests · eval otherai 21/21.
- cost: no LLM call. +$0.0000/business/day (one read-only GET per Ask open).
