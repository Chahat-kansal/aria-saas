# RUN-TEAM-3: the owner, HR and pay side

Branch `team-3`, worktree `/home/claude/wt/team3`, from main `d1a3efc8`. Not pushed. No DDL, no production write, nobody messaged.

## SUMMARY

(Written at each hand-back; see the bottom of each batch.)

## Legal facts used, each read on an official page on 23 Dec 2026

| # | Fact | Page |
|---|---|---|
| L1 | Annual leave: full-time and part-time get 4 weeks a year based on ordinary hours; it builds up gradually from the first day and rolls over; casuals get none | fairwork.gov.au/leave/annual-leave |
| L2 | Annual leave keeps building on paid annual, sick and carer's, family and domestic violence, community service and long service leave; not on unpaid leave or unpaid parental leave | same page |
| L3 | Sick and carer's leave: 10 days a year full-time, pro rata part-time, "1/26 of an employee's ordinary hours of work in a year"; 38 h a week earns 76 h; casuals get none; rolls over | fairwork.gov.au/leave/sick-and-carers-leave/paid-sick-and-carers-leave |
| L4 | Ordinary hours exclude overtime; the weekly maximum is 38 unless reasonable extra hours are asked; awards set the rest | fairwork.gov.au/employment-conditions/hours-of-work-breaks-and-rosters/hours-of-work |
| L5 | Long service leave comes from state and territory law (or a pre-modern award or agreement) | fairwork.gov.au/leave/long-service-leave |
| L6 | Annual leave is paid at the base rate (no overtime, penalties, allowances, bonuses); leave loading only where an award or agreement gives it | fairwork.gov.au/leave/annual-leave/payment-for-annual-leave |
| L7 | Final pay includes unused annual leave (and loading if it applies); "Sick and carer's leave is not paid out when employment ends" | fairwork.gov.au/ending-employment/notice-and-final-pay/final-pay |

The pages were read through a summariser, so each fact is the page's own sentence as quoted back. Where a page did not state something, Aria says unknown.

## BATCH A

### Item 1: leave that builds up by itself

**What was true before.** The nightly job was not dead: `dispatch/h01` has called it every night. It gave every full-time and part-time person 20/365 of a day whatever hours they worked, as a negative `staff_leave` row plus a bump to `staff_members.leave_balance_days`. Nothing read either, part-time was wrong, and no write checked its error. Sip is all casual, so it has written nothing there. The calendar tab drew only what the Requests filter had loaded (empty on "pending") and started every month on a Monday.

**What it does now.**
- The owner types one real balance and the date it counts from. From then on leave builds up from ordinary hours: 1 hour per 13 for annual, 1 per 26 for sick and carer's (L1, L3). Casuals, contractors and people with no employment type get nothing, with the reason in words.
- A week counts the larger of agreed hours (less unpaid leave) and approved timesheet hours plus paid leave, up to 38. Full-time is 38 a week and a 7.6 hour day. Part-time needs the owner to say the usual day length before hours become days; until then hours are shown and the days balance is left alone.
- The working is shown week by week on the Balances tab ("How this was worked out"), including hours still waiting for approval.
- "Unused annual leave would cost today": hours owed at the base rate, with the working, and anyone it cannot price named rather than counted as zero. Leave loading and long service leave are stated as not included.
- The job now keeps the same figure in `staff_leave_balances.accrued_days`. It recomputes from the owner's date, so a repeated or missed night changes nothing. Balances are also worked out fresh on every read, so the staff app shows the same number without waiting for the job.
- Calendar: month by month on real weekdays, approved and waiting, public holidays, and dates the owner blocks out. Each waiting request lists what is in the way, in sentences: a blocked-out date, someone else off (and whether they do the same job), how many people that leaves, published shifts that would need cover, and the balance. Nothing is refused; the owner decides.

**Where it is kept (no new tables).** Balances: `staff_leave_balances`. Blocked-out dates and other team rules: one `agent_settings` row, `agent_type 'team_rules'`, through the existing compare-and-swap writer (`lib/inbox/store.ts`, one word added to its type). Usual day length and agreed weekly hours: `staff_members.custom_fields.hr`, which no screen wrote.

**Proof.** `team3-leave.test.ts`, 22 tests, including Fair Work's own two worked examples (38 h a week earns 76 h; 19 h earns 38 h) and the whole path against a fake database that refuses unknown columns, CHECK values, duplicate keys and any delete (`team3-fake-db.ts`, schema read live 23 Dec). Mutation: removing the 38-hour cap turned 1 test red. Sweep: 4 other files mention accrual (the dispatcher, the balances route, TEAM-1's test, a comment in `rostered.ts`); none computes leave. Gates: touched-file type-check 0, eslint 0, canon rail pass, vitest 56 passed across this file and TEAM-1's two.

**Not done.** Shiftworkers' fifth week (needs the award's definition; not verified). Leave loading (award-specific). Leave is still asked for in days; an hours-based request is TEAM-2's screen. Cashing out leave. Not seen in a browser yet: done once for the whole batch, below.

**Ideas, taken from the mechanic and done differently.**
- Deputy and Dayforce show a balance. Aria shows the sum: every week, the hours counted and why, so an argument ends at the line that is wrong.
- The cost of leave in dollars sits beside the balances, because Aria has the pay rate in the same place.
- Clash warnings use the published roster and job title Aria already holds, so "both are baristas" and "they are on 3 shifts that week" appear without the owner setting up leave rules.

### Item 2: manager permissions

**What it does.** On Staff → Permissions the owner opens a person and switches on any of five things: approve timesheets, approve leave, edit and publish the roster, see pay rates, run pay. All five are off for everyone until switched on, and one tap takes each back. A staff member with something switched on gets a "Manage" page in the staff app (`/staff/manage`) showing only those things.

**How it is enforced.** In the server routes, never by loosening a database rule. The routes the owner already used now also ask `team-actor.ts`: the owner gets exactly what they had (same answers, same session client, not one extra query on the routes that had tests); a staff login gets in only with the permission, and then the route writes with the service client scoped to that person's own business. Stored in `staff_members.custom_fields.hr.permissions`, which a staff login can read and cannot write (STAFF-LOCK-1).

- **Never your own.** A manager cannot approve or edit their own timesheet (bulk approve leaves it for the owner; one at a time is refused) or decide their own leave. No permission changes a pay rate: that route stays owner only, so nobody can change their own pay.
- **A decision only.** With "approve leave" a manager can approve or decline. They cannot edit days, dates or who a request is for.
- **Pay stays hidden** from a manager without "see pay rates": wage and cost figures in timesheets and the roster come back blank, not zero.
- **Logged before it happens.** Every use by a manager writes an `audit_logs` row first (`team.permission_used`: who, when, what). If that row cannot be written the action is refused. Each switch the owner flips is `team.permission_changed`. Both show, newest first, under the switches.

**Routes that now accept a permitted manager:** timesheets (list, review, approve, edit one), leave (list, calendar, decide), roster (read, save, publish), pay rates (read), pay runs (list, start, read, approve). **Still owner only:** setting leave balances, blocked-out dates, changing pay rates, adding or deleting timesheets, swaps and open shifts, cover, roster templates, ABA and exports, and the permissions themselves.

**Proof.** `team3-permissions.test.ts`, 16 tests through the real route handlers: all ten routes refuse a staff login with nothing granted; a manager cannot grant; grant, use, revoke; own leave and own timesheet refused; another business's request is "not found"; a failed log write stops the action; no combination of permissions changes a pay rate; the owner's path records nothing extra. Mutation: removing the own-record check turned 1 test red. Sweep: the first cut of this broke 8 existing tests (the pay-run approval tests, a roster write test and the query-string rail), because it put a new ownership read in front of routes that already checked for the owner. Reworked so those routes keep their own check and only ask about a manager when it fails; all 766 tests in the staff, API-rail and screen-rail folders pass, none edited.

**Found on the way, not changed.** A till login (`pos_users` with a sign-in) that sets itself as the active business passes `getBid`, so it already reaches the owner routes that use `getBid` (timesheets, roster, pay-rates read, pay-run start). That was true before this sprint and is unchanged; the new owner-only routes (permissions, balances, blocked-out dates) require the real owner. Tightening the old ones is an authorisation change for the founder to approve.

**For TEAM-2.** `GET /api/staff/manage` returns the signed-in person's permissions. Show a "Manage" link to `/staff/manage` in the staff app's More page when the list is not empty. Nothing in the staff app links to it yet.

**Not done.** Per-outlet permissions (a manager for one site only). A manager cannot edit a shift's time in place on the phone, only add and remove. Push or SMS to the owner when a manager acts (new wording, so not sent).

**Idea.** Their roles are bundles (Supervisor, Location Manager) the owner has to learn. Aria has five plain switches per person, and the log reads as sentences ("Mia Chen: Approved leave 11 to 12 Jan"), so the owner can check what a manager did without a report.

### Item 3: a roster that beats theirs

**Award facts, read from the award text on 23 Dec 2026** (awards.fairwork.gov.au; Fast Food from library.fairwork.gov.au). All of it lives in `lib/staff/award-rules.ts` with the clause beside each figure.

| | Retail MA000004 (to 1 Dec 2026) | Hospitality MA000009 (to 1 Jul 2026) | Restaurant MA000119 (to 1 Jul 2026) | Fast Food MA000003 (copy to 1 Jul 2026) |
|---|---|---|---|---|
| Shortest shift, casual / part-time | 3 h / 3 h (11.2, 10.9) | 2 h / 3 h (11.3, 15.2(a)) | 2 h / 3 h (11.3, 10.7(b)) | 3 h / 3 h (11.3, 10.2) |
| Meal break | over 5 h; two at 10 h (16.2) | over 6 h (16.2) | 5 h or more (16.2) | 5 h or more (14.1) |
| Meal break not given | not in the text read | +50% from the 6th hour (16.5–16.6) | +50% (16.5–16.6) | not in the text read |
| Rest between shifts | 12 h, 200% if not given (16.6) | 10 h (15.5(e)) | 10 h, not casuals (15.1(e)) | **not found: not checked** |
| Ordinary hours a day | 9 (15.4) | 11.5; casual 12 | 11.5; casual 12 | 11 (13.5) |
| Notice to change a roster | 7 days (10.10, 15.9) | 7 days (15.5(d)) | 7 days (15.3(d)) | **not found: not checked** |
| Juniors | 45/50/60%, then 70–75, 80–85, 90–100% by months employed, levels 1–3, 1 Dec 2026 to 30 Jun 2027 (17.2) | 50/60/70/85/100%; adult rate if serving alcohol (18.4, 13.5) | same (18.2, 13.5) | **not used**: the table read predates the 1 Dec 2026 change |

The Fast Food copy the fetcher served was current to 1 July 2026, and the pay engine already records a 1 December 2026 variation. So that award's rules are shown with "check these yourself" and its junior table is not applied. Under-18 working hours are state law and were not read: Aria says so on any roster with someone under 18.

**What was already there (not rebuilt).** Demand from the till's own sales by weekday and hour, availability, leave, skills on staffing rules, 38 hours and 6 days, rest (a flat 12 h for retail, 10 h otherwise) and "what this week costs" with a forecast band (the cost card). The checklist's rows 3, 6, 23, 39 were right.

**What is new.**
- **The scheduler takes its limits from the award** (`ScheduleInput.limits`): rest hours, most ordinary hours in a day, shortest shift and the award's own meal-break table. Each only ever tightens what it did before; with no limits passed its output is identical (tested).
- **A wage target.** The owner sets "wages as a % of sales" under the cost card. The scheduler turns it into people per hour of sales (average wage ÷ target) and says so; the check line says where the week sits ("34.5% of forecast sales, over your 30% target by about $450"). No pay rates on file: the target is not used, and that is said.
- **Each person's own award minimum** (rows 146, 147). Classification level per person, and junior percentages only when everything is known: a date of birth, a level the junior table covers, and for hospitality and restaurant that they do not serve alcohol. Anything missing keeps the adult rate and says what to enter. All six dates of birth at Sip are empty, so today every cost is at the adult rate, with that sentence. Set on the person's profile ("Award level"), which shows the minimum Aria will use and why.
- **Breaches in sentences before publishing** (rows 28, 30, 31, 38). A check runs on the roster as it is on screen, auto-built or edited by hand: rest between shifts (reaching into the weeks either side), shortest shift, daily hours, meal break, the 38th hour ("Sam passes 38 hours on Fri 25 Dec"), approved leave, a lapsed certificate, an under-18, and a change to a published week inside the award's notice period. Publish lists them and asks "Publish anyway?". Nothing is blocked.
- **Unknown award = said.** With more than one award possible (a café: Restaurant or Hospitality) the check uses whichever protects the employee most and says "your award is not confirmed". A rule Aria could not read is listed as not checked.
- **Swaps, offers and open shifts** now use the award's rest between shifts (12 h in retail) instead of a flat 10.
- **Print for the wall** (row 37): `/print/roster/<week>`, people down the side, no wage figures, and "DRAFT" across it if staff have not been told.
- The pay engine (`award-pay.ts`) gained three optional inputs: a personal floor, pay up to the minimum shift, and the missed-meal-break extra. Roster costing uses the first; item 4 uses the other two.

**Proof.** `team3-roster.test.ts`, 20 tests: the table carries a source and clause for every rule; unread rules come back null and are said; junior figures to the cent (17-year-old retail Level 1 = $16.69); nothing lowered without proof; the engine with a personal floor; the exact breach sentences; the scheduler's own output passes the check; no-limits output is unchanged. Mutation: treating a missing date of birth as 17 turned 1 test red. All 799 tests in the staff, API-rail, screen-rail and cron folders pass, none edited.

**Not done.** Split shifts and span of hours. Planned break times inside a shift (row 29). By-area roster view (24). Multi-day sick cover (21). Blocking a lapsed certificate rather than warning (27): which certificate a job needs is the owner's knowledge. The 200% retail rate for a short rest is described, not priced. Public-holiday pay for permanents not working (33): legal decision. Priority choice for auto-scheduling (4).

**Ideas.**
- Their compliance engines say "non-compliant". Aria's sentence carries the two clock times, the gap and what the award asks, so it can be fixed without opening the award.
- The wage target is one number the owner already thinks in, and the same number steers the auto-roster. Deputy asks for a sales-per-labour-hour ratio; Aria works that out from the target and the real average wage.
- The printed roster says "if a time here differs from your phone, your phone is right", so the wall copy never beats a later change.

### Item 4: timesheet rules

**What it does.**
- **A tolerance the owner sets.** On the timesheets page: "Approve clean timesheets by themselves overnight", off until switched on, with 5, 10, 15, 20 or 30 minutes. A timesheet approves itself only when it matches a published shift, start and finish are each within the tolerance, the break is there, a pay rate is on file, it was clocked at the time (not typed in later), it finished at least an hour ago, and it does not take the person past 38 hours that week. Overtime always waits for a person. It is marked "Approved by your rule" with no person's name. The job runs nightly (dispatcher h15) and touches only businesses that switched it on.
- **Never rounded against the employee.** Hours were rounded to the nearest hundredth, which could shave up to 18 seconds off a shift; a part hundredth now rounds up. An unpaid break timed on the phone is counted in whole minutes rounded down (29 min 40 s is 29, not 30). A timesheet that approves itself is paid the hours clocked, never trimmed to the roster. Pay in cents is still rounded to the nearest cent: half a cent cannot be paid.
- **Breaks by the award's own table** (row 30), replacing "30 minutes past 5 hours" for everyone. No break: "Worked 7h with no break recorded. The award asks for an unpaid meal break of at least 30 minutes on a shift that long." A short one: "Took a 15-minute break on a 7h shift. The award asks for at least 30 minutes." The old flat rule still flags where the award asks for nothing.
- **The award's extras are in the pay** (row 149), in the review and in the pay run, from the one engine: a shift under the award's shortest is paid up to it ("1 more hour is paid"; the hours worked are not rewritten), and hospitality and restaurant's 50% for each hour past the sixth with no meal break. A person's classification level and proven junior rate (item 3) apply here too.
- **Overtime before it happens.** At the top of the timesheet check: "Coming up: Sam Ortiz passes 38 hours on Fri 18 Dec: 32.39 hours so far and 9 hours rostered. 3.39 hours of it would be overtime." From hours clocked this week plus published shifts still to come.
- **Edit history** (row 61). Changing a start, finish or break keeps what the clock said, who changed it and when, on the timesheet itself; the review shows it in words ("The owner changed finish 15:00 to 15:30, break 30 to 20 min on 17/12/2026").

**Where it is kept.** The rule: the same `team_rules` document as item 1. Edit and auto-approve marks: entries in `pos_timesheets.allowances`, the existing list that already holds break times.

**Proof.** `team3-timesheets.test.ts`, 15 tests: rounding; each award's break sentence; the top-up and missed-meal figures to the cent in both the review and `applyPenaltyRates`; tolerance in and out; the whole path against the fake database (off by default, on, second run changes nothing, a staff login cannot change the rule, an edit's history, the overtime line through the real route). The first run caught a real fault: the rule screen told the real owner they could not change the rule. Mutation: ignoring the tolerance turned 2 tests red. One TEAM-1 test failed on the way (two "missed break" lines for one shift) and the code was changed to say it once; that test was not edited. 817 tests across the staff, API-rail, screen-rail, cron and till-timesheet folders pass.

**Two one-line changes in clocking files (TEAM-2's area), both rounding:** `computeHours` in `lib/staff/timesheets.ts` and `breakMinutes` in `lib/staff/time-clock.ts`.

**Not done.** Paid rest breaks (10 or 20 minutes) are in the table but not checked: the clock records unpaid breaks only. Retail's 200% for a short rest between shifts is not priced on timesheets. History for pay-rate changes: `staff_pay_rates` rows already carry their own dates, and a pay run is not edited after approval. Auto-approval tells nobody; the owner sees the mark next time they look.

**Ideas.**
- Deputy's auto-approve rounds to the rostered time in some setups. Aria's approves the time actually worked, so the rule saves the owner's time without costing staff a minute.
- The 38th hour is named on the day it will be crossed, while the roster can still be changed, because the roster and the clock are the same system.

### Batch A in a browser, and the gates on the final tree

(Filled in below.)

---

## EARLY PAY (the owner's "can we build a wallet too", 23 Dec): scope taken into item 5, NOT BUILT YET

Recorded here on arrival so it is not lost. It replaces the plain "pay advance" in item 5 (Batch B). **Nothing below exists in code yet.** The route shapes are the contract TEAM-2 can build the staff screen against; they will be confirmed or corrected in this log when item 5 lands.

**The shape, chosen so that no licence is needed.** Only wages already earned. The employer pays it, from the business's own bank, by the owner. No fees, no interest. Aria never holds or moves money. Off for every venue until the owner switches it on.

- Earned = approved or clocked hours priced by the verified engine (`award-pay.ts`), less estimated tax from `pay-tax.ts`. No rate on file = not available, with the reason.
- Owner's limits: share of earned pay (default 50%), most per request and per pay period, no requests in the days before a pay run, approve each one or let it through inside the limits.
- Every early payment is a payroll payment: on the payslip, in the STP data, and taken off the next pay only under a written authorisation. The Fair Work deductions page is to be read on the day it is built; a person under 18 gets no early pay without a parent's or guardian's written authorisation.
- A pay never goes negative. Someone who leaves mid-period is flagged to the owner, never auto-recovered.
- Tips: the person's share as its own line where the till records tips and the owner has set a split; "unknown" where the split is not set.
- Only Aria can do this: before approving, the owner sees the effect on this week's cash from real takings and known bills.
- A payout adapter (instant bank payout or a partner-issued card), provider-agnostic and inert until a licensed partner's key is added. No partner named on screen.

**Planned routes (owner side `/api/staff/early-pay/**` is TEAM-3's; the staff phone screen is TEAM-2's).**

| Route | Who | Returns or takes |
|---|---|---|
| `GET /api/staff/early-pay/me` | the signed-in staff member | `{ on, available_cents \| null, why_not: string \| null, earned_cents, tax_estimate_cents, already_taken_cents, limit: { share_pct, max_request_cents, max_period_cents }, period: { from, to, pay_day \| null }, authorisation: { signed_at \| null, text }, tips: { cents \| null, note }, history: [{ id, asked_at, amount_cents, status, paid_at \| null }] }` |
| `POST /api/staff/early-pay/me` | staff | `{ amount_cents, authorise: true, typed_name }` → `{ id, status: 'waiting' \| 'approved' }` or 4xx with a sentence |
| `POST /api/staff/early-pay/me/withdraw` | staff | withdraws the written authorisation for future pays (always allowed) |
| `GET /api/staff/early-pay` | owner | settings, waiting requests each with the cash effect line, history |
| `PUT /api/staff/early-pay` | owner | settings (on, limits, blackout days, auto-approve) |
| `POST /api/staff/early-pay/[id]` | owner | `{ action: 'approve' \| 'decline' \| 'paid', note? }` |

Statuses: `waiting`, `approved`, `declined`, `paid`, `recovered` (taken off a pay), `flagged` (person left).
