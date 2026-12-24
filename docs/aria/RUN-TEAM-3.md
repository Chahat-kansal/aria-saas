# RUN-TEAM-3: the owner, HR and pay side

Branch `team-3`, worktree `/home/claude/wt/team3`, from main `d1a3efc8`. Not pushed. No DDL, no production write, nobody messaged.

## SUMMARY

Items 1 to 9 are built and committed (6 onboarding with signing, 7 hiring, 8 people and reviews, 9 report builder); item 10 and the parity rows are not started. TEAM-2 (`1b180e7d`) and main are merged in. Early pay is built and OFF; STP lodging, the payout partner and the bank file are inert until keys or SQL are added. See "Items 1 to 5: merge with TEAM-2, browser pass and gates" at the end.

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
| L8 | Pay slips: within 1 working day of pay day, electronic or paper; must show employer and employee names, ABN, pay period and payment date, gross and net, the ordinary hourly rate with hours and amount, loadings/allowances/penalties, each deduction and where it went, super and the fund's name | fairwork.gov.au/pay-and-wages/paying-wages/pay-slips |
| L9 | Deductions: only if "the employee agrees in writing and it's mainly for the employee's benefit" (or law, order, award, agreement); the amount stated; "can be withdrawn by the employee in writing at any time"; under 18 needs a parent's or guardian's written agreement. The page does not address pay advances | fairwork.gov.au/pay-and-wages/deductions-and-related-issues/deducting-pay |
| L10 | Payday Super from 1 July 2026: contributions received by the fund "within 7 business days after each payday", 12% of qualifying earnings; a longer period can apply to a new employee's first contribution (not stated on the page read). "Business day" is not defined there | ato.gov.au …/payday-super/payday-super-resources/paying-super-for-your-employees |
| L11 | STP Phase 2: amounts are reported by payment type. **The ATO's code lists could not be opened today (one page had no codes, one was a 404), so no ATO code is in any Aria file** | ato.gov.au …/single-touch-payroll-phase-2-employer-reporting-guidelines/reporting-the-amounts-you-have-paid |
| L12 | Fair Work Information Statement: every new employee, before or as soon as possible after they start; a link is allowed. Casual statement: every new casual, with it. New fixed-term contracts need the Fixed Term statement. (24 Dec) | fairwork.gov.au/employment-conditions/information-statements and the two statement pages |
| L13 | Casual statement again: under 15 employees, after 12 months; everyone else after 6 months, 12 months, then every 12 months (24 Dec) | fairwork.gov.au "Your guide to casual employment" (PDF, 2025-03) |
| L14 | A casual may give written notice to become permanent after 6 months (12 in a business under 15) if they believe they no longer meet the casual definition; the employer consults, then answers in writing within 21 days; a refusal gives reasons (24 Dec) | fairwork.gov.au/…/casual-employees/becoming-a-permanent-employee |
| L15 | Electronic signature: a method that identifies the person and shows their approval, as reliable as appropriate for the purpose, and the other person consenting to it. s 10(1), Act as made; the current compilation and the department's page would not load. State Acts, and what a contract needs, were not read (24 Dec) | legislation.gov.au C2004A00553; ag.gov.au ETA information sheet |
| L16 | New worker: confirm the right to work; a paper TFN declaration goes to the ATO within 14 days of signing if payroll software does not report it; online through myGov, ATO, Employment, New employment, needing the ABN; the printed summary goes to the employer and is not emailed; ask for the stapled fund if no fund is chosen (24 Dec) | ato.gov.au …/hiring-a-new-worker and …/access-and-complete-employment-forms-in-ato-online |
| L17 | An unpaid trial is lawful only if needed to show the skills, limited to that, and supervised throughout; otherwise it is paid at least the minimum rate (24 Dec) | fairwork.gov.au unpaid work fact sheet |
| L18 | Applicants are protected too; the protected attributes are the list `hiring.ts` checks (24 Dec) | fairwork.gov.au/employment-conditions/protections-at-work/protection-from-discrimination-at-work |
| L19 | From 10 December 2026 a privacy policy must describe programs that make, or are a key factor in, decisions that significantly affect a person. Recruitment sorting is named; an AI report a manager uses can count (24 Dec) | oaic.gov.au APP 1.7 to 1.9 fact sheet (PDF) |
| L20 | Unfair dismissal needs at least 6 months' service, or 12 if the employer has fewer than 15 employees. The page does not mention probation (24 Dec) | fairwork.gov.au/ending-employment/help-with-termination/unfair-dismissal |
| L21 | Records must say how employment ended (agreement, notice, summary dismissal or other) and name the person who ended it (24 Dec) | fairwork.gov.au/pay-and-wages/paying-wages/record-keeping |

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



## BATCH B (item 5 handed back with Batch A, at the coordinator's request)

### Item 5: the complete pay run, and early pay

**What a pay run now holds.** After the hours are priced by the award engine (unchanged), `pay-extras.ts` adds:
- **Allowances** the owner set on the person's profile (each pay, or each hour worked). Taxed with wages; the owner says per allowance whether super is paid on it (default yes).
- **Paid leave.** Approved annual, sick and carer's and compassionate leave in the period is paid at the base rate (L6) for full-time and part-time staff, and someone on leave all week still gets a line. Before this an approved week of annual leave was paid nothing. Where Aria cannot price it (no day length, no rate, a casual, long service leave) it is not paid and the run says why.
- **Deductions**, only with the date the person agreed in writing on record (L9). No date, or a withdrawn one: not taken, and the run says so.
- **Early pay already received**, taken off net. A pay never goes below zero: what cannot come off carries to the next pay and is said.
- A business that uses none of these gets exactly the lines it got before (tested).

**Pay slips (L8).** `payslip.ts` builds every field Fair Work lists and a list of anything missing in words ("The business ABN is not recorded", "Sam's super fund is not recorded"). The owner sees that check on the pay run page. Staff with a login open their own at `/staff/payslips` the moment a run is approved: the route returns only their own line. Before this a staff member could not see a pay slip at all (the print page calls an owner-only route).

**Super (L10).** The pay run page shows the total and the date it has to reach the funds: 7 business days after pay day, counted Monday to Friday. Public holidays are not skipped, so the date is never later than the real one. Super fund, USI and member number are recorded per person (profile → Super fund). Pay days before 1 July 2026 show "ask your accountant", not a guessed quarter date.

**Files.** From the pay run page: STP data (JSON, every amount named, no ATO codes, no tax file number, only "TFN on file: yes/no"), a super file (one row per person with fund, member number, amount, the due date and a "problem" column), and per-person summaries for MYOB and Employment Hero. The Xero CSV and the bank file are as they were. Each download is logged as staff pay data leaving Aria.

**Final pay.** On the profile: unused annual leave in hours and dollars at the base rate, sick leave not paid out (L7), any early pay still out, and a list headed "Check with your accountant. Aria has not worked these out": notice, redundancy, leave loading, long service leave, tax on a termination payment.

**Early pay (the owner's "wallet").** Built as wages, not lending:
- Only pay already earned: finished hours not yet in an approved pay run, priced by the award engine, less tax estimated by `pay-tax.ts`. A shift with no pay rate makes the whole figure unknown, with the reason.
- Off for every venue until the owner switches it on (Staff → Payroll → Early pay). Limits: share of earned pay (default 50%), most per request, most out at once, closed N days before pay day, approve each one or let the rule approve inside the limits.
- The person types their name under wording that states the amount, that it comes off their next pay, no fee and no interest, and that they can withdraw in writing at any time. The words, the name, the time and a SHA-256 of all three are kept with the request.
- Under 18: none without the date the owner sighted a parent's or guardian's written agreement. Date of birth unknown: none. (All six Sip dates of birth are empty, so nobody at Sip can use it until they are entered.)
- The owner sees, before approving: "This pays $100.00 of the next pay run now. The pay run total does not change. The till took $4,200.00 in the last 7 days. Bills on record due in the next 7 days: …". Takings come from the till; bills from `supplier_invoices`; with none on record it says it cannot tell.
- The owner pays from their own bank and ticks "I've paid it". Aria moves nothing.
- It comes off the next pay run as its own line and is on the pay slip ("Early pay you already received on 16/12/2026"). What has come off is read back from approved pay runs, never stored twice, so it cannot be taken twice (tested).
- Withdrawn authorisation: nothing more is taken, unpaid requests are cancelled, and the owner is told the amount still out. Someone who has left: flagged on the pay run and the early-pay list, never recovered automatically.
- Tips: read from the till (`pos_sale_splits.tip_amount`). Shown as their own line; "unknown" until the owner sets "shared by hours worked". Never paid through early pay. (No tips have ever been recorded at Sip.)

**Inert until a key is added (no provider named on screen).**
| Thing | Switch | Until then |
|---|---|---|
| Send STP to the ATO from the pay run | `STP_LODGE_URL` + `STP_LODGE_KEY` | The button is not shown; the STP data is a download |
| Pay an early payment through a payout partner | `EARLY_PAY_PAYOUT_URL` + `EARLY_PAY_PAYOUT_KEY` | Owner pays from own bank and ticks paid |
| Bank (ABA) file, for pay runs or an early payment | SQL draft `ddl-pack/22_team3.sql` block 1 (business bank columns) | The bank file refuses, as before |

**Routes for TEAM-2 (as built; this replaces the planned list).**

| Route | Who | Shape |
|---|---|---|
| `GET /api/staff/early-pay/me[?amount_cents=N]` | signed-in staff | `{ on, available_cents \| null, why_not \| null, earned_cents \| null, earned_hours, tax_estimate_cents, after_tax_cents \| null, already_taken_cents, limit: { share_pct, max_request_cents, max_period_cents }, period: { from, to, pay_day \| null }, authorisation: { withdrawn_on \| null, amount_cents, text \| null }, tips: { cents \| null, note }, fees, history: [{ id, asked_at, amount_cents, status, paid_at, taken_off_pay_cents }] }`. `text` is the exact wording for `amount_cents` (default: all that is available). Show `why_not` as given |
| `POST /api/staff/early-pay/me` | staff | `{ amount_cents, authorise: true, typed_name }` → 201 `{ id, status: 'waiting' \| 'approved' }`; 400 or 409 `{ error }` is a sentence to show |
| `POST /api/staff/early-pay/me/withdraw` | staff | no body → `{ ok, withdrawn_on, cancelled }` |
| `GET /api/staff/payslips/me` | staff | `{ payslips: Payslip[] }` (type in `lib/staff/payslip.ts`). A page already exists at `/staff/payslips`: link it from More |
| `GET /api/staff/manage` | staff | permissions; link `/staff/manage` when the list is not empty (item 2) |

Statuses: `waiting`, `approved`, `declined`, `paid`, `cancelled`. Owner side: `GET/PUT /api/staff/early-pay`, `POST /api/staff/early-pay/[id]` `{ action: 'approve' \| 'decline' \| 'paid', how? }`.

**New wording a person agrees to (in-app, for the founder or a lawyer to read once).** The early-pay authorisation: "I, {name}, ask {business} to pay me {amount} of wages I have already earned, before pay day. I agree in writing that {business} may take {amount} from my next pay, or from the pays after it if that pay is too small, to make up for this early payment and for nothing else. There is no fee and no interest. This is for my benefit. I can withdraw this agreement in writing at any time, and if I do, nothing more is taken from my pay under it. Dated {date}." No SMS or email was added.

**Where it is kept (no new tables).** Pay items, super fund and the guardian date: `staff_members.custom_fields.hr`. Early pay: one `agent_settings` document, `agent_type 'early_pay'` (settings, the last 400 requests, withdrawals), written compare-and-swap. Run lines with their extras: `payroll_runs.line_items`, as before.

**Proof.** `team3-pay.test.ts`, 29 tests: the extras to the cent with tax from `pay-tax.ts`; a pay slip's fields and its missing list; the super date; files carry no tax file number and no codes; every early-pay refusal; the authorisation wording; then through the real routes and the real `buildPayrollRun` against the fake database: off by default, only the owner switches it on, a request cannot exceed what is available (checked again inside the write, so two taps cannot take it twice), nobody approves their own, paid, comes off the next pay once, on the pay slip, withdrawn, left, and a staff login is refused by every owner route. Mutation: taking a deduction without an authorisation turned 1 test red. Two things caught on the way: a rail refused a date cut from a UTC timestamp on the pay run panel (it now comes from the server as a venue date), and `payroll-bank.test.ts`'s stand-in database lacked `limit` (one word added to the stand-in, no assertion changed). 891 tests across the staff, API-rail, screen-rail, inbox, cron and till-timesheet folders pass.

**Unverified, and said on screen or in the file.** ATO STP Phase 2 codes (L11). The MYOB and Employment Hero import layouts (not checked against those vendors' pages; the files are per-person summaries). What counts as a business day for Payday Super. Whether early pay as built needs any licence is a legal question for the founder: it is built as an employer paying earned wages early with no fee, which is the shape the brief asked for, not legal advice.

**Not done.** Overtime is not split out of wages in the STP data (the engine prices each hour once; it says so in the file). A separate "paid on" date (draft SQL block 2; today the payment date is the approval date). Emailing pay slips (new wording to staff; they are in the app instead). A SuperStream message or clearing-house upload format: the super file is the data, not a certified format. Leave loading. Study-loan and no-TFN tax: not added, as instructed. No new write of a tax file number anywhere. Early pay for salaried staff with no timesheets (nothing "earned" is on record). Tips paid through a pay run.

**Found on the way.** The pay run pays super on all wages including overtime, which is more than the law asks; left as is (it favours the employee) and worth an accountant's eye. `ytd_gross_cents` on a line is built from pre-penalty pay; not changed.

**Ideas.**
- Dayforce Wallet moves money through a card and a partner bank. Aria's is the employer's own payroll paying earlier, so there is nothing to license, no fee to anyone, and the owner sees the week's takings and bills before saying yes. A payout partner can be plugged in later without changing a screen.
- The authorisation is per request, in the person's own name, with the amount in it. That is what Fair Work asks for, and it doubles as the record if there is ever a dispute.
- The pay slip check runs before pay day, so "the ABN is missing" is found by the owner, not by a Fair Work inspector.


## Items 1 to 5: merge with TEAM-2, browser pass and gates

**Merge of TEAM-2 `1b180e7d`.** Two conflicts, both sides kept. A question about hours, open or answered, holds a timesheet from "approve the clean ones" and from the owner's auto-approve tolerance. Two races closed: the nightly job now writes only if the row has not changed since it was read, and so does an edit that adds a history line (409 "changed while you were saving"), so a question or a break written in between is not wiped. Two tests; mutation: letting `query` through the tolerance and the later check turned 1 red.

**Roster publish** runs `syncNotices(bid)` inside the publish route, which is what `POST /api/staff/notices {sync:true}` runs. Called there and not from the browser because three screens publish and that route is owner only, so a permitted manager's publish would have been refused. A failure is logged and does not undo the publish.

**One TEAM-2 assertion changed:** 6 h 2 min is stored as 6.04, not 6.03 (item 4, hours round up). Reason written beside it.

**Browser, 384px, the real app against the pretend database** (`scripts/phone-pass/team3-flow.mjs`): leave (balance, working, liability, calendar, blocked date), permissions, award level, pay extras and final pay, roster check and wage target, the timesheet rule, early-pay panel, pay run panel, pay slips page, manager page, wall print. It found three faults, fixed: a request's warnings did not refresh after a date was blocked on another tab; the manager page scrolled sideways by 13px; links were the wrong purple. The early-pay "switch on" step failed because the script checked the box before the save came back; it was corrected and passed on 24 Dec, with every owner page behind the new lock.

**Not exercised.** Anything against the live database. `next build`, the full test suite, the smoke suite. In a browser: a staff member asking for early pay, the owner approving one, a pay slip with a real pay run in it, publishing a roster, a manager login (the manager page was opened as the owner). Any real file import into MYOB, Employment Hero or a super fund. STP lodging and payout against a real service.


## Owner lock: closed before the pay run ships (founder, 23 Dec 12:37 and 12:40)

Only the business owner changes pay, approves leave, checks certificates and edits rosters. A manager passes only with the permission granted in item 2. Enforced in one place (`team-actor.ts`), which now asks whether the login OWNS the business; `getBid` alone also answers for a till login (`pos_users`).

**Before** = who could pass the route's own check. "Till" = a `pos_users` login of the business. Live, `pos_users` has 0 logins (read 24 Dec), so nobody has used this. **No till screen calls any route in this table** (swept `src/app/pos`, `src/lib/pos`, components); every caller is the dashboard, the staff app or a print page.

| Route (methods) | Before | Now |
|---|---|---|
| staff/members (GET list with pay rates, POST) | owner, till | owner |
| staff/members/[id] (PATCH pay, bank, right to work; DELETE) | owner, till | owner |
| staff/members/[id]/pay-rates GET | owner, till, manager "see pay rates" | owner, that manager |
| staff/members/[id]/pay-rates POST | owner, till | owner |
| staff/payroll (GET, POST) | owner, till, manager "run pay" | owner, that manager |
| staff/payroll/[id] (GET, PATCH), /export | owner, till | owner |
| staff/roster (GET, POST), /publish, /check POST | owner, till, manager "edit roster" | owner, that manager |
| staff/roster/templates, /ai-draft, staff/cover, staff/open-shifts, staff/swap/[id], staff/availability | owner, till | owner |
| staff/timesheets GET, /[id] PATCH, /review | owner, till, manager "approve timesheets" | owner, that manager |
| staff/timesheets (POST, DELETE), /[id] DELETE, /report; staff/reports/attendance | owner, till | owner |
| staff/leave/balances PUT | owner, till | owner |
| staff/attention, staff/workforce-insights, staff/invite | owner, till | owner |
| staff/documents/file GET (certificate files) | owner, till, the person | owner, the person |
| pos/staff-leave GET, pos/staff-shifts GET, pos/shift-reports/labour-this-week GET | owner, till; the active-business row was trusted as is | owner |
| pos/timesheets/export GET | owner, till | owner |

Already owner only, now in the same test: staff, staff/[id], staff/documents, staff/leave (POST, PATCH), staff/hr, pay-items, permissions, early-pay, payroll files/lodge/aba, roster price and ledger. Already owner or permitted manager: staff/leave GET and /[id], leave/calendar GET, payroll run/approve/payslips.

**What the till keeps.** `staff/timesheets/clock-in` and `clock-out` (called by the till, `terminal-store/actions.ts`) are unchanged. `pos/timesheets` (called by `/pos/timesheets`) still lists who is on and clocks people on and off, but wage figures are blank and "approve" is refused unless the owner is signed in; the screen shows a dash.

**Two limits to know.**
1. **A till signed in with the owner's own account IS the owner to the server.** That is how a till runs today. The PIN picks who is selling; it does not change the login. This lock protects against a separate till or staff login, not against someone using the owner's open session.
2. A separate till login cannot clock anyone on in production today: the clock routes read `pos_staff` and write `pos_timesheets` with the caller's own session, and those tables' rules admit only the owner. True before this change, not changed here.

**Left as they were, not in the founder's list:** staff/skills, areas, announcements and messages still accept a till login. Messages includes every staff message; worth a decision.

**Proof.** `team3-lock.test.ts`: 78 route-and-method pairs, each called as a till login, a staff login, a manager with every permission and the owner, with the real `getBid`, and a check that a refused call changed no row; plus the till's own reads and clocking. Mutation: treating a till login as the owner turned 52 tests red. Nine older tests about other things now take their owner from `test-owner.ts`; two assertions in `team3-permissions.test.ts` moved from 400 to 403 (still refused, clearer words).

**Roster publish** now has its notice test: sent once, for this business, after the save; not sent when the save fails; a failed notice does not undo the publish.


## Item 6: onboarding with signing

**What it does.** Staff, New starters. The owner picks a person (or adds one), picks what they must sign, and gets a private link to send from their own phone. The new starter does six short steps with no login: details, Fair Work statements, read and sign, bank, tax, super. The owner sees what is left, records the right-to-work check and the tax form, ticks the first-day list and opens signed copies. A third tab keeps the statement dates for everyone, says when a casual's statement is due again, and records a casual's request to go permanent with its 21-day answer date.

**Signing.** Kept once in the private bucket: the exact words, SHA-256 of the words, typed name, drawn signature (or typed only, for someone who cannot draw), time, internet address, device and the agreement sentence, which includes agreeing to sign electronically (L15). The record's own fingerprint is kept separately, so an altered copy is refused when opened. A document with a gap in it is never sent.

**Tax file number: never asked for, accepted or stored.** The page sends them to the ATO's own form; the owner records that it was received and what it says about the tax-free threshold.

**Safety.** The link is signed with the server secret, runs 21 days, dies when stopped, replaced or when the person leaves. It never shows back what was typed. It can fill in a bank account only when none is on file. No visa or passport detail is stored.

**Storage.** `agent_settings` `team_onboarding` plus files. No table, no DDL.

**Wording that goes to a new starter** (owner edits it, owner sends it, Aria does not): "Hi {{first_name}}, welcome to {{business}}. Please fill in your details and sign your paperwork here before your first shift: {{link}}". Two contract letters and house rules are plain starting points; the screen says they are not legal advice.

**Mutation.** Dropping the link's version check turned 1 test red; dropping the bank guard turned 1 red.

**Sweep.** `tax_file_number` in the new files: 0. File sniffing had a second copy in `staff/portal/documents`; both now use `file-kind.ts`.

## Item 7: hiring

**Decision followed** (29 Aug 2026; the doc itself is not in the repo, its text was read from the earlier chat): no video interviews, no scores, no ranking, no machine rejection. Index line 703 also lists video-interview hiring as not built.

**What it does.** Staff, Hiring. Off until switched on. Write a job, print a window poster with a code, share one link. Applicants apply on a phone; each gets a private page to pick an interview time, answer a paid trial or an offer, or withdraw. The owner lists people in the order they applied, with "free for 3 of your 5 open shifts" as a plain fact that never changes the order. Shortlist, interview, trial, offer and not going ahead are each one press, logged with who and when. A yes becomes a staff record with the agreed job, date and rate, then New starters. The job page carries search-engine job markup when the address is on file.

**A person decides.** There is no timer, no bulk action, one code path to "not going ahead", and it needs the owner's reason. A question, criterion, note or reason that touches a protected subject (L18) is refused with why. It is a word list: it will miss some and stop some harmless ones, and asks for a reword.

**The AI part, off by default.** On a button press it matches one person's words to the owner's own list. Name, contact details and the resume are not sent, and sentences about a protected subject are taken out first. A line is kept only if its quote is really in what they wrote. No score field exists. The job page tells applicants when it is on. Haiku through the gateway, `hiring_summary`: about $0.0027 a press, **+$0.0004/business/day** once switched on, $0 until then.

**Wording that goes to an applicant** (owner edits, owner sends): interview "Hi {{first_name}}, thanks for applying at {{business}}. We would like to meet you. Please pick a time here: {{link}}"; trial "Hi {{first_name}}, we would like to offer you a paid trial shift at {{business}}. The details are here, please say yes or no: {{link}}"; offer "Hi {{first_name}}, we would like to offer you the job at {{business}}. Please read the offer and answer here: {{link}}".

**Mutation.** Keeping a quote the applicant never wrote: red. Sending unfiltered words: red. Sorting by roster match: red.

**PARKED for the founder.**
1. **Privacy policy (L19).** Before an owner switches the AI part on, the policy should say what it does. The wording is legal, so it is not changed here.
2. **Removing an applicant's details.** Deletion is on the PARK list. Today an application stays until someone removes it; the job page says to contact the business. It needs a rule: how long, and who presses the button.
3. **Job boards** need a partner account; nothing is wired.

## Items 6 and 7: proof and what was not done

**Browser, 384px, the real app against the pretend database.** Hiring: 10 of 10 steps, from switching it on to adding the person to the team, applicant's side included. Onboarding: 9 of 9 steps, including a drawn signature. (The first pass was 8 of 9: the made-up person already had right to work ticked. The script was corrected and the whole onboarding pass was run again on 24 Dec at 02:05, on the final screens.)

**Found by the browser:** the "below the award" warning on a job ad never showed, because no level is set on a job. Fixed, with a test.

**Found on the way:** TEAM-2's notices read the real clock instead of the time they were given, so `team2.test.ts` began failing at midnight on 24 December. The time is now passed through (`shift-requests-store`, `notices-store`, `portal-home`, `attention`). Nothing changes for staff.

**Not run.** Full `tsc`, the full test suite, `next build`, the smoke suite (RULE 13 applies: two public forms were added), the pre-push hook. A real model call. A real file upload or signed copy against live storage. Dark mode on the light public pages (they are always light).

**Not built.** A person's own copy of signed papers inside the staff app (they have it on the link while it works). A second signature from the owner on a contract. Reminders for someone who has not finished. Hiring per outlet. Job boards. "We're hiring" on receipts and the customer app.


## Main merged again (24 Dec)

`origin/main` merged with no conflict. Its clock fix for the certificate notice (`44384ffe`) and mine say the same thing in the same two files; mine also covers the staff home page and "Needs you". Both kept.

## Item 8: people and reviews

**What it does.** Staff, People. One file per person: private notes, check-ins and full reviews, goals, dates to remember, probation, and leaving. "Coming up" lists every date in the next 60 days, overdue first; the ones inside a week also show under Needs you. "Who reports to whom" draws the team with each person's extra sites, and refuses a loop. Thank-yous staff gave each other (TEAM-2's `team_kudos`) show as a count for 30 days; if they cannot be read, no count is shown.

**Private means private.** Files are kept in `agent_settings` `team_people`, which only the owner's login can read. They are not on the staff record, because a person can read their own record. A check-in or goal reaches the person only when the owner shares it. They read it under More, Check-ins and goals, tick a goal, and add their side. The screen tells the owner a note may have to be shown in a dispute.

**Health.** A note, check-in, goal or reply that mentions health is refused with a reword. Same word list as hiring, so it can miss some and stop some harmless ones.

**Leaving.** The owner records the last day, how it ended and who ended it (L21), works through a list, then presses "They have left" on or after the last day. That sets the end date, takes them off the team, stops the login, and writes the log first. No row is deleted. They lose the app, so the screen says to give them their pay slips first.

**No scores.** Nothing rates or ranks a person. No model call.

**Mutation.** Showing unshared check-ins: 1 test red. **Sweep.** Who can read `agent_settings`: two live policies, both owner only (read 24 Dec).

## Item 9: report builder

**What it does.** Staff, Reports. Seven ready reports: attendance and lateness, wages against sales by hour, weeks past 38 hours, leave owed and its cost, certificates running out, who joined and left with turnover, roster against hours worked. "Build a report" picks one of seven sets of records, columns, dates, up to six rules, a grouping and an order. The ready ones use the same engine. A report can be saved, downloaded or emailed.

**Figures.** Read from records each time. Nothing on record stays "not on record": a total adds what is known and says how many rows were not, and a percentage is not given when a figure under it is missing. Reads page past 1,000 rows. Sales use the same rule as the revenue helper (completed only, venue day).

**Email.** Uses the existing `aria_scheduled_reports` and the job that already sends the others, at 08:00 UTC: 6 pm in Melbourne, 7 pm in daylight saving. A new type, `staff_report`. The general sales-PDF sender steps over it, or the owner would get a sales PDF as well. It goes **only to the owner's own sign-in address**. Off until the owner starts it. Nothing was sent. Wording: subject "{report}, {dates}"; foot "You asked for this in Staff, Reports. Turn it off there."

**Not the same as an award.** "Hours past 38" is a plain weekly count. "No clock-in" does not say someone was absent. Both say so on the report.

**Mutation.** Counting a missing wage as zero: 2 tests red. No model call.

## Items 8 and 9: proof and what was not done

**Browser, 384px, the real app against the pretend database.** People 7 of 7, the staff member's own page and leaving included (first pass 5 of 7: the script had left one login on two people; corrected and run again). Reports 8 of 8, on the ready reports, the builder, saving, and starting then stopping an email. The attendance report was seen only with no finished roster in range; its figures are covered by unit tests. After the reports pass one wording changed: an empty "Left" now reads "still here".

**Not run.** Full `tsc`, the full test suite, `next build`, the smoke suite, the hook. A real report email. Reports over live data.

**Not built.** Reminders pushed to the owner's phone for people dates (they are on the page and under Needs you). A manager writing check-ins (owner only today). Charts. Reports emailed to anyone but the owner. Choosing the time of day: the job that sends them runs once a day.

**Found on the way, not changed.** The live 'daily_summary' schedule (1 row) is set for 8 am, but the job that reads it runs once a day at 08:00 UTC, which it counts as hour 18, so that sender never matches it. The other sender (20:00 UTC) reads the same row, but returns early when no `scheduled_pdf_reports` row is due. So that daily summary may not be going out. Read from code, not from a log. The same job deletes expired staff announcements at midnight, which never runs either.

## Early pay: two faults fixed (reviewer, 24 Dec), and the daily summary

Early pay is still off by default. No column was needed: it is all in the existing `agent_settings` document.

**1. A withdrawn agreement came back to life.** Signing for a new advance wiped the person's earlier withdrawal, so the old advance would have come off pay again. Now the withdrawal sits on the request it was made for and nothing clears it. While money under a withdrawn agreement is still out, a new request is refused, in the staff app and again at the moment of saving. The owner clears it by saying how it was sorted out ("paid back in cash", "let go"); that is logged, and is allowed only when the money can no longer come off a pay. Older documents, which kept one withdrawal per person, are read as applying to every request signed by then.

**Found beside it.** A pay run is worked out first and approved later. If the person withdrew in between, or a second draft held the same early pay, approving still took it. Both approve routes now check at that moment and refuse with "make the pay run again". Between the check and the approval there is still a gap of milliseconds.

**2. Tax was worked out as if all unpaid hours were one pay.** Each shift is now put in the pay it belongs to and each pay taxed alone (`early-pay-tax.ts`). Pays follow on from the last approved run of the same frequency; without one, weeks start on Monday and fortnights count from the earliest unpaid week. That start is an estimate and only changes the tax estimate. The old way took too much tax off, so it offered people less than it should have.

**3. The live daily summary has never been sent.** One schedule, on since 5 June 2026, 8 am, `last_sent_at` empty (read 24 Dec). The job runs once a day at hour 18 and asked for exactly 8. The other sender returns early because `scheduled_pdf_reports` has 0 rows. Now a schedule goes with that day's one run whatever hour it was set for, once a day as before, and the screen says "about 6pm AEST".
Fixing only the hour would have sent **$0.00** every night: the email read through a signed-in session, which a cron does not have, and also counted unfinished sales. It now uses the service client and the shared revenue helper, and sends nothing if a read fails.
**When this ships, that owner starts getting a nightly email they set up in June.** To avoid it, switch the schedule off first.

**Same fault, not fixed:** the weekly labour email is set for Monday 8 am in the same job, so it has never been sent either. Fixing it would start a new email to every business with an address on file, which is the founder's call.

**Mutations, each red then restored:** signing again wipes the withdrawal; no refusal while withdrawn money is out; all hours taxed as one pay; approval not checked; exact-hour match.

## Item 10: several sites

**What it does.** Staff, Sites. For each site and week: hours and wages rostered against the site's own weekly budget, hours and wages worked, that site's sales, and who is helping out from another site. A second tab says where each person usually works and where else they may. The roster, its printed page, open shifts, the pre-publish check, the auto-built week and cover all know which site they are for. The staff app names the site on a shift. A ready report splits hours and wages by site.

**Where an hour is counted.** The site on the clock record, then the published roster it matches, then the person's usual site (and the page says how many were placed that way). Otherwise it sits under "No site on record". It is never put on the first site to tidy a total. A clock-in now records the site of the shift it belongs to. No old record was changed: all 141 live timesheets have no site (read 24 Dec), so past weeks at Sip read "No site on record" until people have a usual site.

**One person, every site.** Rest between shifts, the 38-hour count and being in two places at once are checked across sites. The auto-built week gives nobody a shift that clashes with one they already have elsewhere. A draft at the other site warns; a published one is a breach. Nothing blocks publishing.

**Not built.** A separate award or pay rate per site. A manager limited to one site: a manager's permission covers every site. Moving a shift between sites by dragging.

**Mutations, each red then restored:** site ownership not checked (1); the other site's roster ignored (1); unknown hours put on the first site (2); shifts elsewhere counted as cover here (1). **Sweep:** every reader of `pos_rosters` in the staff code. No model call.

## Parity rows, first half (1 to 94 of the checklist), 24 Dec

### Built now

| Row | What it does now | On or off |
|---|---|---|
| 4 | Roster rules, Auto-built week: a fair spread (as before), lowest wage cost, equal hours, or who usually works that weekday | fair spread until changed |
| 7 | Roster page: what is moving the sales forecast each day (weather, school holidays, events). It says these sizes are Aria's assumptions, not measured. The auto-built week does not use them | shown |
| 8 | Roster rules, People needed: how many by day and hour, per site, and a job one of them must hold. The auto-built week works to it; the roster check says where a week falls short | none until set |
| 11 | Needs you: today's wages so far, people still on included, against today's sales | shown |
| 19 | Swaps both people agreed to can settle themselves, up to an amount of extra wages the owner sets. Only when wages are known, nobody passes 38 hours and each is down for the job. Logged first | **off** |
| 21 | Staff, Someone is away: every shift in those days, who is free, what each costs, one tap to put them on or offer it. Does not ask why, and records nothing about it | page |
| 24 | Areas can be added and switched off, and the roster read by area | none until added |
| 26 | Screens to add skills came with TEAM-2; a cover rule can now ask for one | none until set |
| 27, 28 | The owner's own hard stops: lapsed certificate, too little rest, past 38 hours. Publishing is refused with the reason, and so are swaps, open shifts and cover | **off** |
| 62 | A push to the owner's phone when someone has not clocked in, from 10 minutes after the start, once a shift, never 9 pm to 7 am | **off** |
| 83 | Report: jobs done and not done | page |
| 94 | Report: emergency contacts, and who has none | page |

**Wording of the one new message (to the owner only):** "{name} has not clocked in" / "They were due at {time}. Open Staff to call them or find cover."

### Already covered

9, 10, 12, 16, 30, 31, 34, 37, 38, 39, 40, 59, 61, 65, 72, 74, 77, 78 by items 1 to 5 and 10 or by TEAM-2, plus every row marked W.

### Left, with the reason

| Row | Why |
|---|---|
| 5 "extend Friday closers to 10" typed as a sentence | needs a model call and a preview screen; 2 to 4 days |
| 25, 69 time split by area or job inside a shift | needs a table; the checklist says it does not matter for one shop |
| 29 planned break times | 2 to 4 days; the shift already holds break minutes |
| 33 public holidays not worked, 80 long service leave, 76 time off in lieu | legal rules not read. Not guessed |
| 60 rounding clock times | can underpay people. Your decision |
| 73 own leave types | the live table only takes a fixed list, so it needs a schema change |
| 79 bidding for holidays | the checklist says it does not matter |
| 84 jobs matched to skills and counted in the forecast | the checklist says it does not matter |
| 85 files and video in news | the live table holds text only, so it needs a schema change |

### Found and fixed on the way

- The roster check read every certificate on file, so an old one beside its renewal was called lapsed. It now reads the newest of each kind.
- A till login could add skills and areas through `/api/staff/skills`. Owner only now. (This closes that part of an earlier founder item.)
- Areas switched off were still offered on a shift.
- The auto-built week told owners with two sites to check for clashes themselves. It checks now, and says so.

### Limits to know

- "Lowest wage cost" compares one ordinary weekday hour. Weekend and evening rates can change who is cheapest that day; the shift itself is still priced properly.
- A swap that passes the owner's rule is checked, then approved, a moment apart. The approval checks leave, clashes and rest again, but not the wage limit.
- Late alerts need the owner's app notifications on. The live table only allows a few kinds of owner notice, so these are filed as "a decision is waiting". No schema change was made.
- The away page looks 28 days ahead and shows 14 shifts at a time.

**Mutations, each red then restored:** swap wage limit skipped (2 tests); all certificates read, not the newest (1); publish stop ignored (2); alone for part of an hour not counted (first pass stayed green, so the test was sharpened, then 1); late alert ignoring its switch (1); a percentage given with a wage missing (1); the same person picked twice without rest (1); future shifts counted as jobs not done (first pass stayed green, sharpened, then 1).

**No model call in any of this.**

## Item 10 and the first half of the rows: proof and what was not done

**Browser, 384px, the real app against the pretend database.** Several sites 4 of 4. Rules, away and today 8 steps over two passes. First pass: 7 of 8 passed, but a rule save was refused, because the made-up rows held numbers no owner would type; that limit is now looser, so one odd old row cannot block saving. The two date boxes on the away page ran past the card; fixed. Second pass: 7 of 8, with the roster falling short of the cover rule now seen. The one failure was the script checking after 1.2 seconds while the save and reload took 1.7; the picture shows the choice kept. The script now waits, and was not run again.

**Gates.** Type check of the staff area and everything it uses: 0 errors. `src/lib/staff` and `src/components/staff`: 906 tests green. Lint clean.

**Not run.** The full type check, the full test suite, `next build`, the smoke suite, the hook. No push was sent to a phone, and nothing ran over live data.

**Read live, 24 Dec:** `pos_staffing_rules` has no screen that wrote it and no unique key; `owner_notifications` accepts only decision and job notices; forecasts to 5 Jan carry +20% for school holidays every day.

## Second half of the rows (95 to 175), and rows 5 and 29, 24 Dec

`ship-3` (dbe69c1c) was merged first. Two conflicts, both in the staff app's list of shifts: job lists (TEAM-2) and site names (this branch) are both kept.

### Built now

| Row | What it does now | On or off |
|---|---|---|
| 29 | A planned time for each break: typed on the shift, or "Plan break times" for the week. Kept clear of each other, of the owner's busy hours, and before the award's longest stretch without a meal break. The auto-built week plans them too. Shown in the staff app, the wall print and the phone calendar. The roster check says when a break is outside the shift, too late, or leaves too few on | shown |
| 5 | "Extend Friday closers to 10", typed. Aria lists each change, the wage difference and anything it would break. **It only proposes.** "Use these changes" puts them on screen unsaved; saving and publishing stay with the owner | on a press |
| 105 | Pay changes are logged before they are made, without the figures. The activity log names staff events in plain words | on |
| 110 | A reminder from 30 days before the visa end date on file, and after it | on; 0 of 6 live records have a date |
| 111 | Pause someone for a season, with a reminder for the day they are due back | per person |
| 113 | Bring a team across from a CSV file or a paste. A look first, then add. Tax file number, bank and health columns are refused by name. No login, no message. Keeps to the plan's staff limit | page |
| 115 | Ask someone for a paper. It shows in their app and clears itself when they add it | on a press |
| 116, 117 | A handbook in the staff app, with "I have read this" for each version and who has not read it | empty until written |
| 124 | "Tidy my notes into an ad" on the job form | needs the hiring AI switch: **off** |
| 138 | On each person: rostered, on time, late and no clock-in over 8 weeks. A count, no score | shown to the owner |
| 140 | A course and quiz drafted from the owner's notes. Saved as a draft | on a press |
| 142 | A must-do course they were given and have not finished: said in the roster check, and a stop on publishing, swaps and cover | warning on, stop **off** |
| 163 | A pay rate from a date | on the profile |
| 165 | Says when a 1 July has passed since the award rates were read | quiet until 1 July 2027 |

**New in-app notices to staff** (they follow the quiet hours already in place): "Please read “{page}” in the handbook." and "Your manager asked for this: {paper}. Add it under Certificates." Each is sent only because the owner published that page or asked that person.

**Model calls, both Haiku through the gateway, both only on a press.**
- `roster_edit`: est. $0.0016/business/day (0 to $0.0190). Sent: names, jobs, days and times. Not sent: pay, contact details, notes.
- `staff_writer`: est. $0.0003/business/day (0 to $0.0109). A sentence with a number the owner did not write is dropped, and so is anything on allergens or, in an ad, a protected subject. The screen says how many were left out.

### Already covered

100, 102, 112, 114, 118, 120 to 122, 125, 127, 128, 131 to 133, 135 (goals and reviews, no ratings), 144 to 151, 153, 155, 157, 159 to 162, 164, 169 to 171 by items 5 to 9 or earlier work. 107: who reports to whom. 130: the owner sends the words from their own phone.

### Left, with the reason

| Row | Why |
|---|---|
| 103 custom fields | the checklist says it does not matter; a private note or the handbook covers most of it |
| 106 single sign-on for staff | does not matter for one shop; needs an identity provider |
| 108, 123, 136, 137, 167 | made for companies with hundreds of staff |
| 126 job boards | needs a partner account |
| 129 scoring applicants | ruled out: a person decides |
| 134 AI summary of notes about a person | the notes are private and could be used against someone. Your decision |
| 152 study-loan, no-TFN and working-holiday tax | the ATO schedules were not read, so it is not guessed |
| 154, 156 | super needs a clearing house (the file for one is there); lodging needs a registered service (the switch is there, no key) |
| 158 | bank file needs the columns in `22_team3.sql` |
| 166 | early pay is built and off; a card is not |
| 168 sharing tips out | the pay slip can show them; how to share them is your call |
| 172 approve timesheets from Ask Aria | belongs in Ask Aria's own approval path, not a second one here |
| 175 open API | separate piece of work |

### Found and fixed on the way

1. **Leave could make someone vanish.** Adding approved leave that covered today set the person to "on leave", and nothing ever set them back. They would drop off the roster, cover and their own app for good. The leave dates alone now keep them off. No live person is affected (6 of 6 are active, read 24 Dec). The two tests that expected the old way were rewritten, with the reason.
2. **A pay rise typed on the profile could be ignored.** Once someone had a dated pay rate, pricing used only that. A profile change now adds a dated rate from today.
3. The profile offered a status, "inactive", that the live database refuses.

### Mutations, each red then restored

Two breaks allowed at once (1); break after the award's limit (1); a started shift removed by a typed change (1, after the first pass stayed green and the test was sharpened); a cost shown with a wage missing (1); a handbook page ticked after it changed (1); an old certificate counted as the one asked for (2); private columns read from a file (1); finished courses counted as unfinished (1); award rates always called old (1); plan limit ignored on import (1); invented numbers kept in a course (1); the hiring AI switch ignored (1); profile rate not carried to the dated rate (1); pay changed without a log (1).

**Sweep.** Writers of `staff_members.status = 'on_leave'`: 1 before, now only Pause. Readers of `staff_pay_rates`: pay, the roster cost card and drafts all go through `pay-rates.ts`, so the new dated rate reaches them.

**Found here, fixed since.** `labour-optimisation-agent.ts` priced everyone at $25 an hour. See LABOUR-TRUTH-1 below.

### Proof, and what was not done

**Browser, 384px, the real app against the pretend database.** 9 of 9 on the last pass: break times, a typed change, the handbook from both sides, asking for a paper, pause and back, the staff import, a pay rise from a date, and the course notes tab. The pass before was 7 of 8: the script pressed the wrong button on the training page. No model was reachable there, so a typed change was seen only saying it could not be read. The good path, the job ad and the course draft are covered by unit tests with a made-up reply.

**Gates.** Type check of the staff area and everything it uses: 0 errors on the final code. Lint clean. The canon rail failed once, on a line in the pay-rates route that did not read its error: a failed read would have said "Not found". Fixed with a test, then it passed.

**Not run.** The full type check, the full test suite, `next build`, the smoke suite, the hook. No real model call was made, so how well Haiku reads a typed roster change is not known yet. Nothing ran over live data.

---

## LABOUR-TRUTH-1: no made-up wages or stock costs (24 Dec 2026)

**What was wrong, read live.** The labour agent asked `staff_members` for six columns that do not exist and `staff_pay_rates` for two. Both reads failed, nobody read the error, and it carried on with no staff at $25 an hour. All 384 saved forecast hours cost exactly $25.00. All 84 saved actions say "no available staff", about a roster it looked for in future clock-ins. `staff_members.hourly_rate` is no safer: its column default is 25.

### The labour agent now

- Every wage comes from `resolveHourlyRateCents`, person by person. A person with no rate is named. If nobody has one: no wage cost, no saving, no pay in a message, and the action names everyone missing.
- A failed read is not "no rate on file". Every database error is read, logged and returned. The shared resolver now logs its own two.
- Sales for an hour are that hour's usual total (it used the size of one typical sale). No location means no weather change (it assumed Sydney, and counted no answer as sunshine, +5%). Hours the shop does not sell in need nobody.
- The roster is the published roster. Who is free is the same check swaps and cover use. The performance score is gone. Each thing is said once, not every night.
- The "15% of sales at risk" figure is gone. Yesterday's real wages and the forecast's accuracy are now recorded.
- `GET /api/agents/labour/forecast` had the same faults ($25, 15%, future clock-ins) and is fixed. The agents page now shows the reason under an action.

### The sweep of `src/lib/agents`

| Agent | Fixed |
|---|---|
| BAS | W1 and super used hours x `hourly_rate`, or $25. Now the pay on the timesheet, else that person's rate. Hours nobody can price are left out and named in the draft; that person gets no super amount |
| Reorder | a catalogue cost that is only 40% of the price counted as real, and no cost was $0. Now the one cost resolver, and the order says which lines it leaves out |
| Waste | 14 columns that do not exist, so it never made a prediction. Fixed. It no longer logs waste nobody recorded. Sales before 10 or 11 am were counted under the day before |
| Menu | one missing column stopped every run, and no cost meant half the price. Fixed. No cost means no margin and no star/dog label |
| Flash revenue | promotion columns, a discount of 10 to 20% nobody chose, a 30% shortfall on $50, unpaid shifts as $0, marking down stock with no known cost |
| Cash flow | wages ignored the pay on the timesheet; unknown wages and costs were $0. Now counted and said in the advice |

**Kept off on purpose.** With the columns fixed, these would have started by themselves. Each needs its own setting in the agent's config, off by default, no screen for it yet:
`send_texts` (labour, also needs mode `auto`: early-finish and shift texts to staff; waste: a nightly text to the owner), `auto_discounts` (waste: 20% and 50% off on the till), `apply_menu_changes` (menu: re-order the till, hide products, tier dots, bundles, 20% clearances).
Wording: the early-finish text is unchanged. The shift offer now says "about $X before tax", or leaves the pay out when it is not known.

### Listed, not fixed

| Where | What |
|---|---|
| `src/lib/aria/labour-realtime.ts` | the live labour % still falls back to $25. The owner app reads it and may be an old saved copy, so a figure that can be empty needs someone present |
| cash flow, starting cash | with no bank feed it is 20% of sales less 10% of expenses. The finance pages are built on it. Your decision |
| cash flow, ideas | "flash promo could make the gap + $500", $500 minimum weekly costs, 1.5% finance cost, 85% of invoices |
| reconciliation | a missing pay rate is $0 in payroll and profit |
| flash revenue | competitor trigger and community post use columns that do not exist. Recovery and lift percentages are assumed |
| customer acquisition | `competitor_data`, `gbp_checklist`, `overall_aeo_score`, `businesses.description` do not exist |
| CLV | impact is 30% or 15% of a predicted figure |
| council executor | default discounts of 10% and 15%, and a 30% labour threshold |
| BAS | tax withheld is a flat 19% unless set |
| `super_obligations` | the live unique key allows one person a quarter, so a second person's super is refused. SQL is already in ddl-pack 16 |
| old rows | the 384 forecast hours and 84 actions with the $25 stay as they are; new runs replace the days still ahead |

**Tests.** `labour-rates.test.ts` (27) and `agent-money.test.ts` (18), on a pretend database that now also refuses a READ of a column that does not exist. Mutations: 20, all red at the end. Three stayed green first (the $25 put back, an unpublished week, super for someone partly unpaid) and those tests were sharpened. One menu check changed: the weather test now expects the time zone to be read first.

**Gates.** Type check of the agents, their routes, the three changed screens and the staff area: 0 errors. 1,416 tests green (agents, staff, inventory, orders, agent routes). Lint: no errors. Not run: the full suite, `next build`, a browser, a real model call. Nothing was written to live.

**Cost.** Two agents that never got as far as the model now do: menu, one Haiku call a day, about $0.0008 a business; waste, about $0.0011, only where a product has a prep time or shelf life (none today).

---

## TEAM-4: one of everything (25 Dec, "some stuff is doubled and half of the stuff exist but doesn't work")

| Was | Now |
|---|---|
| 19 buttons on the Staff page, two called Leave; Pay, Till logins and Performance hard or impossible to find | one menu on every team page: Today, Roster, Timesheets, Leave, People, Pay, More |
| three ways to make a roster (Auto-schedule, Roster generator, Draft with Aria), all on one scheduler with different settings | one: Draft with Aria on the Roster page, with the hours check, fewest people on, public holidays, forecast chart and older drafts |
| "+ add" on the Staff page saved to `staff_shifts`, which the roster and the staff app never read (0 rows, every business) | gone; shifts are added on the roster |
| two leave lists, two timesheet lists, two team lists | the fuller page of each; it gained what only the other had (unpaid leave, CSV and PDF downloads, team search with visa and app status) |
| "Connect Xero" and "Connect MYOB" opened those companies' sales pages | Pay runs, and our own Xero page |

Old `?tab=` links open the right page. No LLM call: +$0.0000/business/day.
