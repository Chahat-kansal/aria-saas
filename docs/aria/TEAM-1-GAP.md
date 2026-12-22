# TEAM-1: Aria's team feature against Deputy and Dayforce

Read 23 Dec 2026. Their side comes from their own product and help pages (links below). Aria's side comes from the code on `main` at
`9d133143` plus `phone-pass`, and from read-only queries on the live database. "Missing" means no code path, not "not polished".

## The short version

- The rostering brain, the award engine and the roster cost card are real, and neither competitor's page describes showing the cost of each
  replacement. Most of what a staff member touches did not work end to end.
- Live use so far: 6 staff records, 3 with a login, 213 roster rows and none published, 140 timesheets, 0 availability, 0 swaps, 0 documents,
  0 leave balances, 0 pay runs. So nothing below has old data to protect.
- They sell an HR suite. A family cafe needs four answers on a phone: who is on, who can't make it, what did it cost, is the pay right.

## What they do

| Area | Deputy | Dayforce |
|---|---|---|
| Rostering | Shifts by area, published from web or phone [D2] | Schedules built from demand, preferences and pay rates [F2] |
| Open shifts | Unfilled shift goes to recommended staff; first to claim gets it [D2] | Managers post, qualified staff bid [F2] |
| Swap or offer | From "Can't Work". Offers need no approval, swaps can [D3] | Offer, swap, revoke, pick up in the app [F1] |
| Find cover | Recommended list; the page shows no cost [D4] | Share workers between sites [F2] |
| Availability | One-off or repeating [D5] | Staff set it, with temporary changes [F2] |
| Leave | Requests in all plans; automatic accrual from Core up [D6] | Time away in the app [F1] |
| Clock | App or tablet, GPS stamp, geofence, face check on the kiosk, works offline [D7] | Clocks, mobile geofence, fingerprint [F3] |
| Breaks | Start and end in the app; missed or short breaks flagged [D5][D7] | Staff attest to breaks at the clock [F3] |
| Timesheet check | Auto-approve inside a tolerance; overtime, missed breaks and geofence misses wait for a person [D8] | Alerts for absence and unplanned overtime [F3] |
| Awards | Pay rate library; the interpreter is in the Australian payroll add-on [D6] | Configurable award and pay rules [F4] |
| Onboarding, documents, expiry | Paid HR add-on; expiry reminders [D6][D9] | Onboarding tasks and learning in the app [F1] |
| Tasks and handover | Create, assign and complete, tied to a shift [D5] | Not on the pages read |
| News feed and chat | Feed with read confirmation; messaging, extras paid [D5][D6] | Inbox and communities [F1] |
| Performance | Shift Pulse mood check [D6] | Goals and career tools [F1] |
| Pay | Not in the employee guide [D5] | Earnings and statements, on-demand wallet [F1] |
| Reports | Basic in all; builder and schedules in Pro [D6] | Workforce analytics [F4] |

## What Aria has

"Was" is the state before this sprint. "Now" is filled in by `RUN-TEAM-1.md`.

| Capability | Was | Where |
|---|---|---|
| Rostering, templates, copy week | works | `dashboard/staff/roster/page.tsx`, `lib/staff/scheduler.ts` |
| Roster cost and award pricing | works, best in class | `lib/staff/award-pay.ts:270`, `roster-price.ts` |
| Open shifts | missing: a shift with no person is dropped as unreadable | `lib/staff/roster-shape.ts:67` |
| Confirm a shift | broken: the login may read `pos_rosters`, not update it | `api/staff/portal/schedule/route.ts:59` |
| Decline with a reason | missing | same |
| Confirmation survives a roster edit | broken: every edit saves the browser's old copy over it | `components/staff/ShiftModal.tsx:51`, `roster-store.ts:88` |
| Swap | broken: writes `leave_type 'swap'`, which the table's CHECK refuses; no screen calls it; "declined" is refused too | `api/staff/swap/route.ts:35`, `swap/[id]/route.ts:36` |
| Availability, staff side | works, but a failed save answered ok | `api/staff/portal/availability/route.ts:44` |
| Availability, owner side | broken: 4 columns that do not exist and no matching unique key | `api/staff/availability/route.ts:62` |
| Leave request and approval | works; approval texts the staff member | `api/staff/leave/[id]/route.ts:77` |
| Leave balances | broken: the screen gave every non-casual 20 + 10 days on first view, and approved leave never came off | `api/staff/leave/balances/route.ts:47` |
| Leave accrual job | dead: not in `vercel.json`, writes a different table | `api/cron/leave-accrual/route.ts` |
| Clock in and out by PIN | works; the welcome line and the evening rate used UTC | `lib/staff/timesheets.ts:91` |
| Clock in on own phone, breaks as they happen | missing | |
| Late, missed break, rostered vs worked | broken: compared with `staff_shifts` (0 rows), so nobody was ever late | `lib/staff/reports.ts:42`, `timesheets.ts:166` |
| Timesheet approval | works one by one; "approve all" took everything, problems included | `dashboard/staff/timesheets/page.tsx:71` |
| Editing a timesheet | broken: pay changed, hours paid did not | `api/staff/timesheets/[id]/route.ts:55` |
| Pay run period | broken at the edges: cut at UTC midnight, so a Monday morning fell in the week before | `lib/staff/payroll.ts:201` |
| Roster notices | works, but publishing again texted everyone | `api/staff/roster/publish/route.ts:104` |
| Messages | works; a broadcast opened by one person showed as read for all | `api/staff/portal/messages/route.ts:56` |
| Announcements, training, course certificates | works | `api/staff/portal/training/route.ts` |
| RSA and food safety certificates with expiry | half: a table and an owner route, no screen, no reminder | `api/staff/documents/route.ts` |
| Tasks on a shift, handover | missing for staff in general | `inventory_tasks` is stock only |
| Hours and estimated pay for staff | broken: hours times base rate, so below award on a Sunday | `api/staff/portal/timesheets/route.ts:47` |
| Payslips | works from pay runs | `staff/payslip/[run_id]/page.tsx` |
| Labour against sales | works as a weekly figure | `dashboard/staff/page.tsx:183` |
| Installable staff app | missing | |
| Polls, kudos, mood, shift reflections | tables only | `team_*` tables, `lib/team/polls.ts` |

## Security found on the way (needs your approval, SQL in `ddl-pack/18_team1.sql`)

Live rules let a signed-in staff member **change their own pay rate** and employment type (`staff_members_self_portal`, UPDATE, no column limit),
**approve their own leave** (`staff_leave_staff_self`, ALL), and **read every roster, drafts and wage costs included**
(`pos_rosters_staff_self`). No screen offers it, but the browser key and a login are enough.

## Duplicates: which one to keep

| Thing | Copies | Keep |
|---|---|---|
| Staff portal | `/staff/portal` (login, everything) and `/staff-portal` (email code, shifts and leave, 0 sessions ever) | `/staff/portal` |
| Stock app login | `/inventory/[slug]` with a till PIN from `pos_staff` | Keep: a shared-device tool. The person is linked by `staff_members.pos_staff_id`, empty for all 6 |
| Published shifts | `pos_rosters.shifts` and `staff_shifts` (0 rows) | `pos_rosters` for people. `staff_shifts` now holds only open shifts and old hand-added ones |
| Swaps | `shift_swaps`, and `staff_leave.swap_*` | `shift_swaps` |
| Leave balance | `staff_leave_balances`, `staff_members.leave_balance_days`, negative `staff_leave` rows | `staff_leave_balances` |
| Roster templates | `pos_roster_templates`, `roster_templates` (no code) | `pos_roster_templates` |
| Clocking | `/api/staff/timesheets/clock-in` (PIN), `/api/pos/timesheets` (name) | Both write `pos_timesheets`; that table is the one record |
| Payslips | `payslips` (no code), `payroll_runs.line_items` | `payroll_runs` |
| Certificates | `staff_documents`, `training_certificates` | Both: one is brought in, the other is earned here |

## Ranked by owner time or money saved

| # | Gap | What it costs today | How Aria does it differently |
|---|---|---|---|
| 1 | Someone can't come in | Half an hour of phone calls, or a closed section | Decline with a reason lands on the owner's screen with who is free, what each costs under the award that day, and hours so far. One tap fills it |
| 2 | Checking timesheets | An hour a week, and wrong pay | Clean ones go in one tap. Only problems are shown, each in a sentence with minutes |
| 3 | Confirming the roster | Finding out at 7 am | Confirm stays with the shift; if the time moves it is asked again |
| 4 | Staff asking "when am I on, what will I get" | Texts all week | One phone page, with pay at award rates or "ask your manager", never a guess |
| 5 | Open shifts and swaps | The WhatsApp group | Only offered to people who can legally and actually do it; the owner sees the cost change before approving |
| 6 | Clock and breaks on a phone | Paper, or a till queue | Break times kept as they happen, and a missed clock-out is asked about next time |
| 7 | Expired RSA or food certificate | A fine | Shown before it lapses, beside the next shift the person is rostered on |
| 8 | Labour against sales | Found out at month end | Worked wages at award rates over real sales, per day; unknown is said |
| 9 | Handover and shift jobs | Repeated questions | Jobs sit on the shift; the handover note reaches the next people on |
| 10 | Leave balances | Arguments | Owner sets one real figure, approved leave comes off it. No invented balance |
| 11 | Geofence and photo | Buddy punching | Parked: consent wording is your decision |
| 12 | E-sign onboarding, performance reviews, bidding, on-demand pay | Little at 2 to 35 staff | Not recommended now |

## Sources

- D2 [Open shifts](https://help.deputy.com/hc/en-au/articles/4688698300687-Open-shifts), D3 [Swap or offer](https://help.deputy.com/hc/en-au/articles/4614775254671-How-to-swap-or-offer-your-shift-to-a-co-worker), D4 [Find a replacement](https://help.deputy.com/hc/en-au/articles/4688987465743-How-do-I-find-a-replacement-for-a-team-member-that-can-t-work), D5 [Employee app guide](https://help.deputy.com/hc/en-au/articles/4753097048719-Employee-guide-to-the-Deputy-mobile-app)
- D6 [Plans](https://help.deputy.com/hc/en-au/articles/4755605465743-Pricing-plans), D7 [Time clock](https://www.deputy.com/au/features/employee-time-clock), D8 [Auto-approval](https://help.deputy.com/hc/en-au/articles/4973093941007-Timesheet-auto-approval-settings), D9 [HR](https://www.deputy.com/hr-software)
- F1 [Dayforce employee app guide](https://help.dayforce.com/r/documents/Dayforce-Mobile-App-Guide-Android/Employee-Guide), F2 [Scheduling](https://www.dayforce.com/how-we-help/dayforce/workforce-management-software/employee-scheduling), F3 [Time and attendance](https://www.dayforce.com/mu/how-we-help/dayforce/empower-and-mobilize-an-agile-workforce/time-attendance), F4 [Retail and hospitality, Australia](https://www.dayforce.com/au/who-we-serve/retail-hospitality)

The pages were read through a summariser on 23 Dec 2026, so treat a "not on the page" as "not seen", not as proof they lack it.
