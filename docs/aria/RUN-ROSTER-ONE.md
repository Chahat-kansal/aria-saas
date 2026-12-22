# RUN-ROSTER-ONE: one scheduler, one roster

## SUMMARY (23 Dec 2026)

Branch `roster-one`, worktree `/home/claude/wt/roster1`. Not pushed. No DDL, no production write, no message sent.
All four phases done. Gates are at the end of this file.

**Your case is a test.** Hours Mon-Wed 9-5, Thu-Sun closed, pressed at 02:58 on Wed 23 Dec. It now rosters Wednesday
only: two people 09:00-17:00, 15 paid hours, A$525.00 at their stored $35/h. Closed days stay closed.

**Three things to know**
1. A generated roster never reached staff before. It was saved to a table only that one card read. It now goes to
   the same draft the roster page edits and staff see after you publish. Nothing is sent until you press Publish.
2. Staff pressing "confirm" in the portal has never been saved: the database lets staff read rosters, not change
   them. The app used to say it worked. It now says it could not be saved. Fixing it needs a decision (parked below).
3. On a public holiday when you would normally be open, the day stays empty and there is a "We're open on ..." button.
   Pressing it rosters the day and shows the wage cost at holiday rates.

## Preflight (live database, read-only)

- `pos_rosters`: `outlet_id` NOT NULL, UNIQUE (business, outlet, week_start). 211 rows, all drafts, none with a
  `start_time`, week_start on any weekday. Writer: `schedule-agent.ts`, nightly, once per outlet, till-login ids.
- The brief said the grid reads `pos_rosters`. True, but it could not load or save such a week: the lookup was
  `.maybeSingle()` on business + week (two rows for Sip, one per outlet) and inserts carried no outlet.
- `staff_availability` holds when someone CAN'T work; there is no `available` column. 0 rows.
- Sip: 4 active staff (Aashi Gupta, Chahat Kansal, Cha Kansal, Meet Patel), each `pay_rate_cents` 3500. So $35/h is
  the stored rate. The brief said two people; the test uses two. 0 completed sales in the last 56 days.

## P1: the scheduler

`src/lib/staff/scheduler.ts` (pure) + `scheduler-load.ts` (reads, then prices with `hydrateShiftCosts`).
Order: opening hours, public holidays, people (leave, availability), need per 15 minutes, then shifts.
- Hours are absolute. Closed = no shift whatever sales, forecast or holiday choice say. No row = unknown: empty, and asks.
- Need = highest of minimum cover (default 2, the old prompt's rule, now a control on the page), `pos_staffing_rules`,
  and sales by venue weekday and hour over $150 a person an hour (existing constant; `agent_settings` overrides).
  Fewer than 2 trading days for a weekday = no sales signal, and the text says so.
- Limits: 8 paid hours planned, 10 on site at most, 30 min break past 5 h, 10 h rest (12 h if retail may apply) in real
  elapsed time, 38 h and 6 days a week, one shift a day. NOT an award-compliance check: minors, minimum engagement by
  award, split shifts and allowances are not modelled.
- Rate lookup bug fixed: stored times are venue wall clock, but the rate was picked by reading them as UTC, so a
  Saturday 2 pm shift used Sunday's rate on file. Fixed in `roster.ts` and `roster-price-load.ts`.
- `/roster` skill: rolls a real roster forward; ignores malformed rows; with none, drafts with the same scheduler.
- Mutations: 12 red (rest, wall-clock rest, leave, availability, booked, holiday, 38 h, samples, zone, fairness, layers, rate).

## P2: Generate roster

`POST /api/aria/roster` makes no model call. Writes a priced draft to `pos_rosters` under the Monday. 409 with the choice
to replace when the week holds anything. Days already started keep their shifts. `pos_roster_templates` routes unchanged
and still readable; an older draft shows on the card when a week has nothing newer.
`GET /api/aria/roster/inputs` + card: hours, team, leave, holidays, sales before the button, from the same loader and
scheduler, with "Change hours".
- Mutations: 7 red for the founder case (closed day opened, missing hours assumed, past days, holiday cost, flat $25,
  false sales claim, today after opening), plus guard, table, Monday, outlet and past-shift mutations red.

## P3: writers and readers

- Writers now in one shape under a Monday: Generate, Auto-schedule, roster page, publish, schedule agent, Ask Aria's
  create_roster. The agent drafts next week once, on one outlet, and leaves any week that holds something.
- Readers that skip and count malformed rows: roster page, grid, card, portal, owner app late-staff, POS schedule page,
  `/roster`. Also: portal dropped the current week from Tuesday (fixed); `/staff-portal` never read rosters (now does);
  owner app only read hourly rows (now reads both); social-suggest reads the live roster first.
- Agent approval refuses a roster staff cannot open, and emails nobody in that case.
- Copy last week and all weekday maths use calendar dates. Approved leave now shows on the grid (wrong field name before).
- `staff_shifts`: a typed 09:00 was stored as 09:00 UTC. Now the venue's 09:00. The table had 0 rows, so nothing to migrate.
- Mutations: all red, after one was tightened (Monday was enforced in two places, so removing either stayed green).

## P4: Auto-schedule and the phone

`/api/aria/staff-schedule` uses the same scheduler for the week on screen (it always answered for next week), and no
longer shows $600 a day when there are no sales. Save puts it in the week's draft; the strip shows hand-added and
rostered shifts. Rendered in Chromium at 375, 384 and 1280 with stub data and looked at: no sideways scroll, day cards
instead of the table, 44px schedule buttons. The separate roster page grid still scrolls sideways inside its own frame.

## PARKED

- **Staff confirmations.** `pos_rosters` has a SELECT policy for staff and no UPDATE. Either write it with the server
  client after the identity check, or store confirmations per shift. Authorisation, so not decided here.
- `POST /api/staff/availability` (owner side) writes columns the live table does not have, so it errors. The staff
  portal's own availability form writes the right ones.
- The 211 malformed rows are untouched. Deleting them is the founder's call.
- `business_state` is empty for Sip; Victoria is assumed (its zone is Melbourne).

## Cost

Removes the model calls behind Generate, Auto-schedule, Draft with Aria and the schedule agent. No call added: $0.0000/business/day.

## Gates (final tree)

vitest, eslint on changed files, canon rail, eval:ask (472/492, floor 472): exit 0. Type-check of the 40 changed files and
every file that imports them (117 files): exit 0. The FULL `tsc --noEmit` never finished on this box: killed for memory
(137) many times, then 134 through the shared queue at a 5 GB heap. It reported no type error before dying, which
proves nothing. **Run it before merging.** Not run: `npm run build`, `test:smoke`, `check:live`.
