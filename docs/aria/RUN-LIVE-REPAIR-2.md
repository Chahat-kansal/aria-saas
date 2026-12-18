# RUN-LIVE-REPAIR-2 — three things that looked finished and did nothing (run of 18 Dec 2026)

## Summary — for someone who has been away

- **Phases done: 3. Parked: 3 (written up below). One push.**
- Every item here was found while M21's workers read the callers of `api/aria`. None was caused
  by M21. Each was confirmed in the code and, where a table could show it, in the live database.

The three things to know:

1. **Three buttons now do what they say.** Force refresh on the morning dashboard bypasses the
   cache. "Schedule this" on a deliverable saves. "Save outcome" on the Autopilot page saves.
   Live data agreed they never had: one schedule ever (June, never sent), zero outcome notes.
2. **Scheduled reports have never been sent by anything, and this sprint does not fix that.**
   The one schedule in the table is set for 8am; the job that sends at a set hour only runs at
   6pm AEST, and the other sender has never stamped it as sent in six months. PARKED, P-1.
3. **The nightly job's five internal calls cannot run.** PARKED, P-2 — the real fix touches who
   is allowed to call those routes, which is yours to decide.

## Preflight

- Tables read (live, 18 Dec): `aria_scheduled_reports` — `name` NOT NULL, `report_type`,
  `frequency` text default 'daily', `send_at_hour` int default 18, `send_on_days`, `recipients`,
  `deliverable_spec` jsonb, `last_sent_at`, `is_active`; no CHECK constraints; 1 row.
  `aria_autopilot_actions` — `outcome_note` text, `outcome_revenue_cents` integer both exist; 0
  rows carry an owner-entered outcome.
- No schema change in this sprint.
- Helpers searched for before writing: none existed for schedule spacing or outcome fields.

## PHASE 1 — Force refresh never bypassed the cache

- cause: `MorningCommandCentre` sends `force_refresh`; `api/aria/business-brain` read `refresh`.
- change: the route honours both names (a real boolean `true` only). +5 lines.
- files: `src/app/api/aria/business-brain/route.ts`, `…/business-brain/force-refresh.test.ts` (new, 4 tests,
  through the real route module).
- sweep: 2 callers of the route; only the dashboard sends a refresh flag.
- mutation: the old line restored → 1 red; restored → 4 green.
- cost (RULE 11): no call added. A press now makes the brain call the cache used to absorb —
  already inside the cost model's `model_router_business_brain` line, whose basis (15–25K tokens
  in, 800 out, at the repo's Haiku rate of $1 / $5 per million) puts one press at about 2–3 US cents.

## PHASE 2 — "Schedule this" on a deliverable never saved

- cause: the Made-for-you room and the classic Ask page send `label`, `frequency` and
  `deliverable_spec`; the route required `name` and answered 400 to every one of them.
- change, three parts that have to land together:
  1. the route accepts `label` as the name and stores `frequency` and `deliverable_spec`; a
     deliverable with no task is refused (it could never send).
  2. the deliverable-aware sender (`api/crons/aria-intelligence`) now respects weekly / monthly.
     It never read `frequency`, so a weekly deliverable would have been built and emailed daily.
  3. the generic sender (`lib/reports/send-scheduled-reports`) steps over deliverable rows. It
     builds a generic sales PDF for any row it is given.
- files: `src/lib/reports/schedule-due.ts` (new, pure), `schedule-due.test.ts` (new, 12 tests),
  `src/app/api/aria/intelligence/schedules/route.ts`, `…/schedules/save-deliverable.test.ts` (new, 6 tests,
  bodies copied from the two surfaces), `src/app/api/crons/aria-intelligence/route.ts` (+4),
  `src/lib/reports/send-scheduled-reports.ts` (+6), `scripts/ai-cost-model.json` (+1 entry).
- sweep: 3 callers of the route (2 were failing, 1 unchanged — asserted byte-for-byte in a test);
  2 readers of the table, both changed.
- mutation: `label` dropped → 4 red · frequency ignored → 3 red · generic skip removed → 1 red.
- cost (RULE 11): `npx tsx scripts/ai-cost-model.ts` → $0.4824 → **$0.4826 / business / day**,
  assuming one weekly schedule per business (about 0.15 US cents a run). The token figures are
  the prompt length and the call's own ceiling, not measured: the ledger logs 6 in / 1 out for
  this agent, which is a logging fault, not a cost.
- NOT verified: the send itself. No deliverable schedule has ever existed, so the path
  generate → PDF → email has never run in production, and it cannot run here (no keys). What is
  proven is that a schedule saves, is due on the right days, and is left alone by the other job.
  A saved schedule will be attempted at 6pm AEST, the only hour that job runs (see P-1).
- the generic sender's skip is asserted on its source, and labelled so in the test — running that
  job for real needs a headless browser.

## PHASE 3 — "Save outcome" on the Autopilot page never saved

- cause: the page PATCHes `outcome_note` / `outcome_revenue_cents`; the handler read `status` only.
  The page then updated its own list whatever the server said, so it looked saved until reload.
- change: the handler writes the two fields when they are sent (whole cents only, never rounded
  or filled in); the page keeps the form open when the save fails.
- files: `src/lib/aria/autopilot-outcome.ts` (new, pure), `autopilot-outcome.test.ts` (new, 6 tests),
  `src/app/api/aria/autopilot/route.ts` (+6 −1), `src/app/dashboard/autopilot/page.tsx` (+4 −1).
- sweep: 2 PATCH callers of the route (approve/reject, save outcome); approve/reject unchanged.
- mutation: the reader made to return nothing → 5 red.
- NOT verified: the route was not exercised over HTTP (it imports the model client at load); the
  reader is unit-tested and the wiring is type-checked.

## Gates (final tree)

tsc 0 · vitest 2029/2029 (163 files) · eslint 0 on changed files · canon rail pass ·
build: Vercel deploy after the push.

## PARKED

**P-1 — No scheduled report has ever been sent. Needs your decision.**
`api/crons/aria-intelligence` was written to run every hour: it checks competitor prices at 9am,
sends the weekly labour report Monday 8am, runs the Square delta sync at 3am, cleans expired staff
announcements at midnight, and sends each schedule at its own hour. It is run once a day, at
08:00 UTC — 6pm AEST. So only "6pm" ever matches: the four other branches have never run, and a
schedule set for any other hour never sends. The one live schedule (8am, daily, active) has
`last_sent_at` empty since June.
Not fixed because running it hourly switches on, at once: a job that DELETES rows (announcement
clean-up), emails to owners (labour report), a Square sync, and competitor checks. Each of those
is on the list of things that wait for you. Options: run it hourly; or move only the schedule
sender to an hourly job; or keep 6pm and make the two forms say so.
Also unexplained: why the generic sender (h20) has never stamped that row either.

**P-2 — The nightly job's five internal calls cannot run.**
`api/cron/nightly-sync` calls five of its own routes with a body and no method: Square sync,
daily briefing, social publish, social drafts, the Sunday order draft. That is a GET with a body,
which the runtime refuses (confirmed in Node 22: "Request with GET/HEAD method cannot have
body"); four of the five swallow the error. Adding `method: 'POST'` would not be enough — most of
those routes need a logged-in user and a cron has none. Making them accept the cron's secret is a
change to who is allowed in. The cleaner fix is to call the library function directly, as the
dispatcher already does for whole jobs. Live impact checked: 0 approved posts are waiting; 10
posts sit in status `scheduled` (the nightly job looks for `approved`) — not yet traced.

**P-3 — The customer AI panel never loads.**
`dashboard/customers` calls GET `api/aria/customer-intel`; the route only answers POST, so the
panel is always empty. Not a one-line fix: the page lists `customers` rows and the route looks
the id up in `pos_customers`, and switching it on adds a model call per customer click.

## Checked and left alone

- `api/aria/draft-review-reply` writes `reviews.response`. That table and column exist; the route
  has no caller. Not a defect on its own.

## Discovered

- Both senders decide "already sent today" differently (local date string vs UTC date), and the
  generic sender's weekly rule is "at least 7.0 days", which a cron starting two seconds early
  turns into eight days. The new shared rule allows half a day. The generic sender was not changed.
- `aria_ai_calls` logs 6 input / 1 output tokens for every `deliverable` call (49 rows). The cost
  ledger undercounts that agent.
