# TEAM-PARITY-CHECKLIST: every Deputy and Dayforce feature against Aria

Written 23 Dec 2026 on branch `team-gap` (from `main` at `d1a3efc8`, TEAM-1 and STAFF-LOCK-1 merged). Research only; no product code changed.

## How to read this

- **Their side** comes from their own pages, fetched 22–23 Dec 2026 (the fetcher served stored copies, most dated 22 Dec; a few Dayforce pages
  were copies from Oct–Dec 2026). Every page was read through a summariser. **"Y" proves the page claims it. "–" means not seen on the pages
  read, never proof they lack it.** Source codes (D1…, F1…) are listed at the bottom.
- **Aria's side** comes from the code on this branch (file named in each row) and read-only queries on the live database. Nothing was run:
  no dev server, no tests, no type-check. "Works" means the code path is complete and TEAM-1's run log records it tested; it does **not**
  mean it has been used. Live use at Sip today: 6 staff (all casual, 3 logins), 213 roster rows and **0 published**, 141 timesheets,
  **0** pay runs, availability, swaps, open shifts, documents, leave balances, areas, skills, push subscriptions.
- **State:** **W** works end to end · **P** partly · **S** page or table only · **M** missing.
- **Matters** = to a 2–35 staff Australian café or shop. **Size** S ≤ 1 day, M 2–4 days, L a week or more. **Needs** = key, hardware, DDL,
  legal (a decision of yours), or nothing. **Side** = STAFF (TEAM-2, the staff app) or OWNER (TEAM-3, owner / HR / pay).

**Counts (175 rows): W 43 · P 56 · S 5 · M 71.** Of the 76 that are S or M, 14 matter "yes", 32 "some", 30 "no". Another 20 or so that matter sit under P: built in part, not finished.

## The checklist

| # | Feature | Deputy | Dayforce | Aria state (file) | Matters? | Size | Needs | Side |
|---|---|---|---|---|---|---|---|---|
| | **ROSTERING** | | | | | | | |
| 1 | Build a week on a grid, edit shifts | Y D3 | Y F4 | W `dashboard/staff/roster/page.tsx`, `components/staff/RosterGrid.tsx` | yes, the core job | – | nothing | OWNER |
| 2 | Templates, copy last week | Y D3 | – | W same page; `pos_roster_templates` (8 rows) | yes, weeks repeat | – | nothing | OWNER |
| 3 | One-click auto-schedule (availability, leave, hours, rest) | Y D4 | Y F4 | W `lib/staff/scheduler.ts` (rules, no model) | yes | – | nothing | OWNER |
| 4 | Owner picks the priority: lowest cost, equal hours, past pattern | Y D4 | Y F4 | P one fixed policy in `scheduler.ts` | some, fairness rows | S | nothing | OWNER |
| 5 | Roster from a typed or spoken request, previewed first | Y D3 D26 | Y F24 | P `api/staff/roster/ai-draft` drafts a week; `roster` tool in `lib/connectors/mcp-server.ts:108`; no "extend Friday closers to 10" edits | some | M | nothing | OWNER |
| 6 | People needed per hour from till history | Y D7 | Y F4 F7 | W `scheduler.ts` (own sales by weekday and hour); `labour_demand_forecast` 384 rows | yes | – | nothing | OWNER |
| 7 | Forecast moved by weather, events, school holidays | – | Y F4 | P columns exist in `labour_demand_forecast`; `lib/agents/labour-optimisation-agent.ts`; not shown on the roster | some | M | nothing | OWNER |
| 8 | Minimum cover rules by hour and role | Y D5 D7 | Y F7 | P `pos_staffing_rules` read by `scheduler-load.ts`; 0 rows and no screen writes it | yes, "never one alone" | S | nothing | OWNER |
| 9 | Weekly wage or hours budget with live variance | Y D5 D7 | Y F7 | P cost and labour % on `lib/staff/roster-price-card.ts`; no target the owner sets | yes | S | nothing | OWNER |
| 10 | Roster cost at award rates before publishing | Y D18 | Y F4 | W `lib/staff/award-pay.ts`, `roster-price.ts` | yes | – | nothing | OWNER |
| 11 | Wages against sales | Y D3 D5 | Y F7 | P weekly and daily `dashboard/staff/page.tsx:183`; not live through the day | yes | S | nothing | OWNER |
| 12 | Publish and tell only the people whose shift changed | Y D3 D16 | Y F13 | W `api/staff/roster/publish/route.ts` (SMS, email); never used live | yes | – | nothing | OWNER |
| 13 | Staff confirm a shift | Y D2 | – | W `api/staff/portal/schedule`, `lib/staff/shift-answers.ts` | yes | – | nothing | STAFF |
| 14 | "I can't" with a reason, owner sees cover options | Y D9 D16 | – | W `lib/staff/cover.ts`, `components/staff/NeedsYou.tsx` | yes | – | nothing | STAFF |
| 15 | Open shifts: post, ask for it, owner approves | Y D29 | Y F4 F30 | W `api/staff/open-shifts`; `staff_shifts` status open (0 rows) | yes | – | nothing | STAFF |
| 16 | Open-shift bidding ranked by seniority or speed | – | Y F4 | M owner picks from who asked | no, too few people | S | nothing | OWNER |
| 17 | One tap alerts every free, qualified person | Y D9 D16 | – | P shown in the app only; nothing is sent | yes | S | key (push) or wording (SMS) | STAFF |
| 18 | Swap or offer a shift, owner approves | Y D9 | Y F4 F30 | W `api/staff/swap`, `shift_swaps` (0 rows) | yes | – | nothing | STAFF |
| 19 | Swap rules: auto-approve, block overtime, rest or missing skill | Y D9 | – | P always the owner; cost shown; no hard block | some | S | nothing | OWNER |
| 20 | Cost change shown before a swap is approved | Y D9 | – | W `lib/staff/attention.ts:54` | yes | – | nothing | OWNER |
| 21 | Replacement finder, single shift and multi-day sick cover | Y D3 D26 | – | P single shift W in `cover.ts`; no multi-day plan | yes | S | nothing | OWNER |
| 22 | Availability, one-off and repeating | Y D14 D16 | Y F4 | W `api/staff/portal/availability`; `staff_availability` (0 rows) | yes | – | nothing | STAFF |
| 23 | Leave and unavailability shown while rostering | Y D14 | Y F5 | W `lib/staff/roster-cover.ts` | yes | – | nothing | OWNER |
| 24 | Areas or stations; roster viewed by area | Y D6 | Y F4 | P `api/staff/areas`, area on `components/staff/ShiftModal.tsx`; 0 rows, no by-area view | some | S | nothing | OWNER |
| 25 | Micro-scheduling: sub-shifts across areas in one shift | Y D6 | – | M | no, one person does all | M | DDL | OWNER |
| 26 | Skills needed for a shift | Y D3 D9 | Y F4 F8 | P `api/staff/skills`, `staff_member_skills` (0 rows); scheduler and cover read skills | yes, barista, RSA | S | nothing | OWNER |
| 27 | Stop rostering someone whose certificate has lapsed | Y D3 | Y F21 | P warned beside the next shift (TEAM-1); not blocked | yes | S | nothing | OWNER |
| 28 | Fatigue: rest between shifts, max hours and days | Y D4 D18 D29 | Y F3 F7 | P enforced on auto-built weeks (`scheduler.ts` 10 h / 12 h, 38 h, 6 days); hand edits and swaps are not checked | yes | S | nothing | OWNER |
| 29 | Planned break times in a shift, no overlap, cover held | Y D8 | – | P break minutes only (`ShiftModal.tsx`, `scheduler.ts`); no planned times | some | M | nothing | OWNER |
| 30 | Break rules per award | Y D8 D30 | Y F26 | M one rule for all: 30 min past 5 h | yes, awards differ | M | nothing | OWNER |
| 31 | Minimum shift length warning | Y D12 | Y F26 | P auto-scheduler never under 3 h; a hand-made 1 h shift passes | yes | S | nothing | OWNER |
| 32 | Public holidays by state; trading asked, not assumed | – | – | W `lib/au-public-holidays.ts`, `scheduler.ts` | yes | – | nothing | OWNER |
| 33 | Pay permanent staff for a public holiday not worked | Y D30 | – | M | some, few permanents | M | legal | OWNER |
| 34 | Several sites; lend staff between them | Y D12 | Y F4 | P outlet on clock and draft; no cross-site week | some | M | nothing | OWNER |
| 35 | Notes and jobs on a shift | Y D29 | – | W `ShiftModal.tsx`, `shift-answers.ts` | yes | – | nothing | OWNER |
| 36 | Calendar feed to the phone's calendar | Y D29 | Y F30 | M | some | S | nothing | STAFF |
| 37 | Print or PDF the roster for the wall | – | – | M no print or export on the roster page | yes, awards ask for a posted roster | S | nothing | OWNER |
| 38 | Warning when a published roster changes inside the notice period | Y D2 (US) | Y F4 (regional) | M | yes, 7 days in the awards | S | nothing | OWNER |
| 39 | What-if: cost of a change before making it | Y D5 | Y F25 | P the cost card reprices as you edit | yes | – | nothing | OWNER |
| 40 | Who is on right now | Y D3 D26 | Y F6 | P clocked-in list on `dashboard/staff/page.tsx`, `timesheets/page.tsx` | yes | – | nothing | OWNER |
| | **TIME AND ATTENDANCE** | | | | | | | |
| 41 | Clock in and out on your own phone | Y D16 | Y F6 F13 | W `api/staff/portal/clock`, `components/staff-app/Clock.tsx` | yes | – | nothing | STAFF |
| 42 | Clock on a shared tablet or the till with a PIN | Y D28 | Y F6 | W `api/staff/timesheets/clock-in`, POS terminal | yes | – | nothing | STAFF |
| 43 | A kiosk screen of its own (today's shifts, tap name, PIN) | Y D28 | Y F6 | P inside the POS only | some | S | nothing | STAFF |
| 44 | GPS stamp on a clock-in | Y D11 | Y F3 | S PIN route stores a fix if sent (`clock-in/route.ts:67`); nothing sends one | some | S | legal (consent wording) | STAFF |
| 45 | Geofence: flag or refuse outside the shop | Y D11 | Y F3 | M `businesses.lat/lng` exist | some | S | legal | STAFF |
| 46 | Photo at clock, seen by the owner | Y D12 D29 | – | M | some | M | legal | STAFF |
| 47 | Face match with liveness | Y D11 | Y F6 | M see (a) | no | – | impossible as-is | STAFF |
| 48 | Fingerprint clock | – | Y F3 | M see (a) | no | – | hardware | STAFF |
| 49 | Voice or touchless clock | Y D11 | – | M | no | M | nothing | STAFF |
| 50 | Clock works offline, syncs later | Y D11 | – | M clock needs the server's time | some, wifi drops | M | nothing | STAFF |
| 51 | Clock-in window; early start needs approval | Y D11 | – | P flagged afterwards (`lib/staff/timesheet-check.ts` late, longer, not_rostered) | some | S | nothing | STAFF |
| 52 | Refuse clock-in before minimum rest | – | Y F3 | M | some | S | nothing | STAFF |
| 53 | Break start and end as they happen | Y D11 | Y F6 | W `lib/staff/time-clock.ts` | yes | – | nothing | STAFF |
| 54 | Stop an early return from a break | Y D8 | – | M | some | S | nothing | STAFF |
| 55 | Missed or short break flagged | Y D8 D11 | – | W `timesheet-check.ts` missed_break (meal break only) | yes | – | nothing | OWNER |
| 56 | Questions at clock on or off (break taken, hand-wash, injury) | Y D29 | Y F3 | M | some | S | nothing | STAFF |
| 57 | Timesheet made from the clock, priced | Y D11 | Y F3 | W `lib/staff/timesheets.ts` | yes | – | nothing | OWNER |
| 58 | Review: problems first, clean ones in one tap | Y D12 | Y F13 | W `components/staff/TimesheetReview.tsx`, `api/staff/timesheets/review` | yes | – | nothing | OWNER |
| 59 | Auto-approve inside a tolerance | Y D12 | – | P one tap for all clean; never automatic | some | S | nothing | OWNER |
| 60 | Rounding rules | Y D2 | – | M see (a) | no | – | legal | OWNER |
| 61 | Edits keep a history; staff agree to a change | Y D29 D15 | Y F3 | P edit works (`api/staff/timesheets/[id]`); the old value is overwritten | yes, records law | S | DDL or `audit_logs` | OWNER |
| 62 | "Running late" told to the owner as it happens | Y D12 D16 | Y F3 | P found at review; owner push exists (`lib/push/notifyOwner.ts`) but is not wired to this | yes | S | nothing | OWNER |
| 63 | Missed clock-out handled | Y D12 | – | W `timesheet-check.ts` no_clock_out | yes | – | nothing | STAFF |
| 64 | Unrostered clock-in handled | Y D12 | – | W not_rostered | yes | – | nothing | OWNER |
| 65 | Overtime warned before it happens | Y D18 | Y F3 | P hours so far shown in cover; no "this takes Sam past 38 h" on the roster | yes | S | nothing | OWNER |
| 66 | Staff see their hours and pay at award rates | Y D16 | Y F30 | W `api/staff/portal/timesheets` | yes | – | nothing | STAFF |
| 67 | Staff query a timesheet | – | Y F3 | M they can only message | some | S | nothing | STAFF |
| 68 | Export timesheets | Y D12 | – | W `api/staff/timesheets/report`, `payroll/[id]/export` | yes | – | nothing | OWNER |
| 69 | Time split by job or project | – | Y F4 | M | no | M | DDL | OWNER |
| | **LEAVE** | | | | | | | |
| 70 | Request and approve leave | Y D14 | Y F5 | W `api/staff/portal/leave`, `api/staff/leave/[id]` | yes | – | nothing | STAFF |
| 71 | Balances the staff member can see | Y D14 | Y F5 | W owner sets a real figure, approved leave comes off (`lib/staff/leave-balance.ts`); 0 rows | some, permanents only | – | nothing | STAFF |
| 72 | Automatic accrual | Y D14 | Y F5 | P job runs (`api/cron/leave-accrual` via `cron/dispatch/h01`) but writes `staff_leave` credits and `staff_members.leave_balance_days`, not `staff_leave_balances` that the screens read | some | M | legal (accrual basis) | OWNER |
| 73 | Custom leave types and rules | Y D14 | Y F5 | P fixed list in the table's CHECK (9 types) | no | S | DDL | OWNER |
| 74 | Dates nobody may take off | Y D14 | Y F5 | M | some, Christmas week | S | nothing | OWNER |
| 75 | Evidence attached to leave | Y D30 | – | M see (a) | no | – | legal | STAFF |
| 76 | Time off in lieu | Y D17 | – | M | no | M | legal | OWNER |
| 77 | Team leave calendar | Y D14 | Y F5 | P list on `dashboard/staff/leave`; shifts affected in `attention.ts` | some | S | nothing | OWNER |
| 78 | Leave liability and low-balance flags | Y D14 | Y F3 | M | no | S | nothing | OWNER |
| 79 | Holiday bidding | – | Y F5 | M | no | – | nothing | OWNER |
| 80 | Long service leave tracked | – | – | M a type label only; see (b) | some, 7-year staff | M | legal | OWNER |
| | **JOBS AND TALK** | | | | | | | |
| 81 | Jobs on a shift, ticked off | Y D10 | Y F8 | W `shift-answers.ts` | yes | – | nothing | STAFF |
| 82 | Reusable checklists (open, close, clean) | Y D10 | Y F8 | P typed per shift; POS has audit checks with photos (`dashboard/audit-checks`, `pos/close`) not joined to shifts | yes | M | nothing | STAFF |
| 83 | Done / not done board; owner told on completion | Y D10 | Y F8 | P seen on the shift only | some | S | nothing | OWNER |
| 84 | Jobs matched to skills and counted in the forecast | – | Y F8 | M | no | M | nothing | OWNER |
| 85 | News feed with files and video | Y D13 | Y F12 | P text only (`api/staff/announcements`, 0 rows) | some | S | nothing | OWNER |
| 86 | "I have read this" on a notice or policy | Y D16 D22 | – | P per-person read on messages (`staff_message_reads`); no must-read | yes | S | nothing | STAFF |
| 87 | Staff start a chat, one-to-one or group | Y D13 | Y F30 | P owner writes, staff reply, handover to all (`api/staff/portal/messages`) | some | M | nothing | STAFF |
| 88 | Polls, pins, edits in chat | add-on D2 | – | S `team_poll_votes`, `lib/team/polls.ts`; no route | no | S | nothing | STAFF |
| 89 | Message put into the staff member's language | – | – | W `components/staff/StaffTranslateHelper.tsx` (Aria ahead) | yes | – | nothing | OWNER |
| 90 | Handover note to the next shift | – | – | W `lib/staff/messages.ts` HANDOVER | yes | – | nothing | STAFF |
| 91 | Text messages for roster and leave | Y D29 | – | W ClickSend in publish and leave routes | yes | – | nothing | OWNER |
| 92 | Push notices to the staff phone | Y D16 | Y F13 | M owner push exists (`owner-sw.js`, `api/owner/push`); none for staff; `push_subscriptions` 0 rows | yes | M | key (VAPID) | STAFF |
| 93 | Staff directory | Y D16 | Y F30 | M staff cannot read each other by design | no | S | legal (privacy) | STAFF |
| 94 | Emergency contacts report | Y D15 | – | P fields on the profile; no list | some | S | nothing | OWNER |
| | **MOOD AND THANKS** | | | | | | | |
| 95 | Mood at clock-off | Y D25 | – | S `team_mood` and the k≥4 weekly view; no code | some | S | nothing | STAFF |
| 96 | Custom pulse questions by role | add-on D25 | Y F18 | M | no | M | nothing | OWNER |
| 97 | Thanks from one staff member to another | Y D25 | Y F12 | S `team_kudos`; no code | some | S | nothing | STAFF |
| 98 | AI summary of thanks and themes | Y D26 | Y F18 | M | no | S | nothing | OWNER |
| 99 | Engagement, eNPS, onboarding and exit surveys with heat maps | – | Y F18 | M see (a) | no | – | nothing | OWNER |
| | **PEOPLE RECORDS** | | | | | | | |
| 100 | Staff record: contact, emergency, role, type, start | Y D19 | Y F11 | W `dashboard/staff/[id]/page.tsx`, `api/staff/members` | yes | – | nothing | OWNER |
| 101 | Staff update their own details, bank, super | Y D17 D29 | Y F11 | M `api/staff/portal/me` reads only | yes | M | nothing | STAFF |
| 102 | Invite, set password, login link | Y D21 | Y F16 | W `lib/staff/invites.ts`, `api/staff/[id]/send-login-link` | yes | – | nothing | OWNER |
| 103 | Custom fields | Y D29 | – | P `staff_members.custom_fields`; no screen | no | S | nothing | OWNER |
| 104 | Manager roles and custom permissions | Y D29 | Y F26 | P till roles (`lib/pos-permissions.ts`); team side is owner-only since STAFF-LOCK-1 | yes at 10+ staff | M | DDL | OWNER |
| 105 | Log of who changed pay, leave, rosters | Y D2 | Y F26 | P `lib/audit.ts` exists; no route under `api/staff` calls it | yes | S | nothing | OWNER |
| 106 | Two-step login, single sign-on | Y D29 | Y F26 | P owner MFA (`components/security/MfaPanel.tsx`); none for staff | no | M | nothing | OWNER |
| 107 | Org chart, positions, workforce planning | – | Y F11 F25 | M see (a) | no | – | nothing | OWNER |
| 108 | HR help desk and cases | – | Y F12 | M | no | – | nothing | OWNER |
| 109 | Staff home page | – | Y F12 | W `lib/staff/portal-home.ts` | yes | – | nothing | STAFF |
| 110 | Visa and work-rights record with expiry | Y D21 | – | P fields and a tab on the profile; expiry inside 30 days reaches the daily briefing (`api/aria/daily-briefing/route.ts:278`); no VEVO lookup, see (a) | yes, students and working-holiday staff | S | nothing | OWNER |
| 111 | Pause a seasonal worker | Y D17 | – | P status field | no | S | nothing | OWNER |
| 112 | Leaving: how and when employment ended | – | Y F29 | P `end_date`, status; no reason or who ended it | yes, records law | S | DDL | OWNER |
| 113 | Bulk import of staff and rates | Y D3 | – | M | no | S | nothing | OWNER |
| | **PAPERS AND STARTING** | | | | | | | |
| 114 | Certificates with expiry and reminders | Y D22 | Y F21 | W `api/staff/portal/documents`, `components/staff/StaffPapers.tsx`, `lib/staff/doc-types.ts` (0 rows; reminders in-app only) | yes | – | nothing | STAFF |
| 115 | Ask a staff member for a document | Y D22 | – | P they can add one; the owner cannot request | some | S | nothing | OWNER |
| 116 | Shop handbook and policies library | Y D22 | Y F14 | M (a lesson in Training is the nearest) | some | M | nothing | OWNER |
| 117 | Signed-as-read tracking on policies | Y D22 | – | M | some | S | DDL | STAFF |
| 118 | Contracts sent and signed on the phone | add-on D22 | Y F16 | M | some | M | legal + DDL | OWNER |
| 119 | Starter pack on the phone: details, bank, tax, super, contact | add-on D21 | Y F16 | P invite sets a password only (`api/staff/portal/accept-invite`) | yes | L | legal (TFN handling) | STAFF |
| 120 | Starter progress the owner can see | add-on D21 | Y F16 | M | yes | S | nothing | OWNER |
| 121 | Welcome video, buddy, day-one tasks | – | Y F16 | P by hand through Training | some | S | nothing | STAFF |
| 122 | Fair Work statements given and recorded | – | – | M see (b) | yes, required | S | DDL | OWNER |
| 123 | Document versions and review routing | – | Y F14 | M | no | – | nothing | OWNER |
| | **HIRING** | | | | | | | |
| 124 | Job ad drafted by AI | add-on D20 | Y F15 | M | some | S | nothing | OWNER |
| 125 | Careers page, link, QR to apply | add-on D20 | Y F15 | M | some | M | DDL | OWNER |
| 126 | Posted to job boards | add-on D20 | Y F15 | M see (a) | some | L | key | OWNER |
| 127 | Screening questions, video answers | add-on D20 | Y F15 | M | no | M | legal (privacy) | OWNER |
| 128 | Applicant stages: new, shortlisted, interview, offer | add-on D20 | Y F15 | M | some | M | DDL | OWNER |
| 129 | AI scoring of candidates | – | Y F15 | M see (a) | no | – | impossible as-is | OWNER |
| 130 | Texting candidates | add-on D20 | Y F15 | M | some | S | wording | OWNER |
| 131 | Interview booking | add-on D20 | Y F15 | M (the bookings engine could carry it) | some | S | nothing | OWNER |
| 132 | Offer to first shift in one flow | add-on D20 | Y F16 | M | some | M | nothing | OWNER |
| | **GROWTH** | | | | | | | |
| 133 | Notes about a person tied to a shift, private or shared | Y D24 | Y F17 | M | some | M | DDL | OWNER |
| 134 | AI summary of 30–90 days of notes | Y D24 | – | M | no | S | nothing | OWNER |
| 135 | Goals, review cycles, calibration | – | Y F17 | M see (a) | no | – | nothing | OWNER |
| 136 | Career paths, mentors, succession, flight risk | – | Y F20 F22 | M see (a) | no | – | nothing | OWNER |
| 137 | Pay-review cycles, pay equity | – | Y F19 | M see (a) | no | – | nothing | OWNER |
| 138 | On-time and no-show record per person | Y D15 | Y F3 | P `lib/staff/reports.ts` attendance | yes | S | nothing | OWNER |
| | **LEARNING** | | | | | | | |
| 139 | Courses, lessons, quizzes, pass mark, certificate | Y D29 | Y F21 | W `api/training/*`, `api/staff/portal/training` (10 courses, 0 enrolments) | yes | – | nothing | STAFF |
| 140 | Course drafted by AI from your own material | – | Y F21 | P from a recipe only (`api/training/draft-from-recipe`) | some | S | nothing | OWNER |
| 141 | Ready-made library | – | Y F21 | P `api/training/starter-library` | some | – | nothing | OWNER |
| 142 | No shift or clock-in until a course is done | Y D9 (swaps only) | – | M | some | S | nothing | OWNER |
| 143 | Recipe sign-off per person | – | – | S `staff_recipe_training` (0 rows), `api/recipes/training` | some | S | nothing | STAFF |
| | **PAY** | | | | | | | |
| 144 | Pay run from approved timesheets | add-on D17 | Y F9 | P `lib/staff/payroll.ts` builds it with tax, super and award penalties; no leave, allowances or deductions; 0 runs ever | yes | M | nothing | OWNER |
| 145 | Award penalties and overtime | add-on D18 | Y F9 F26 | W four awards in `lib/staff/award-pay.ts`; unread casual overtime cells are flagged, never guessed | yes | – | nothing | OWNER |
| 146 | Classification level per person | add-on D18 | Y F9 | M floors at the lowest adult level; `award_classification` empty for all 6 | yes | M | legal (who sets the level) | OWNER |
| 147 | Junior rates by age | add-on D18 | Y F9 | M `award-pay.ts` says so; date of birth empty for all 6 | yes, cafés hire teenagers | M | nothing | OWNER |
| 148 | Allowances (meal, split shift, laundry, tools) | add-on D17 | Y F9 | M `allowances_cents: 0` | some | M | nothing | OWNER |
| 149 | Minimum-engagement top-up; missed-meal-break extra | add-on D18 | Y F9 | M | yes | S | nothing | OWNER |
| 150 | Deductions, salary sacrifice, court orders | add-on D17 | Y F29 | M | no | M | legal | OWNER |
| 151 | Tax withheld from the ATO's schedule | add-on D17 | Y F9 | W `lib/staff/pay-tax.ts` (scales 1 and 2) | yes | – | nothing | OWNER |
| 152 | Study loans, no-TFN rate, working-holiday and foreign-resident tax | – | Y F29 | M `pay-tax.ts` lists them as not covered | yes, students and backpackers | S | nothing | OWNER |
| 153 | Super worked out at 12% | add-on D17 | Y F9 | W `pay-tax.ts` superRateFor | yes | – | nothing | OWNER |
| 154 | Super fund per person, paid through a clearing house | Y D11 | Y F9 | M no fund fields anywhere; `super_obligations` is quarterly (1 row) | yes | L | key + DDL; see (a) | OWNER |
| 155 | Payday Super: due date per pay day | Y D12 | Y F9 | M | yes, law since 1 Jul 2026 | M | DDL | OWNER |
| 156 | STP lodged with the ATO | add-on D17 | Y F9 | M a checklist tells the owner to lodge elsewhere (`dashboard/staff/payroll/page.tsx:326`); `stp_lodged_at` unused | yes | L | see (a) | OWNER |
| 157 | Payslip in the staff app | add-on D17 | Y F9 F13 | P owner-only print page (`staff/payslip/[run_id]`); staff cannot open their own; see (b) for what it lacks | yes, required | M | nothing | STAFF |
| 158 | Bank file to pay everyone | – | Y F29 | P `generateABA` refuses: no business bank account in the schema | yes | S | DDL | OWNER |
| 159 | Send the pay run to Xero or MYOB | Y D27 | Y F9 | P Xero CSV (`lib/staff/payroll-csv.ts`); "Connect Xero" is a link to xero.com (`dashboard/staff/page.tsx:997`) | yes | M | key | OWNER |
| 160 | Leave paid in the pay run, with loading | add-on D17 | Y F9 | M | some | M | legal | OWNER |
| 161 | Final pay, unused leave, redundancy | – | Y F29 | M | some | M | legal | OWNER |
| 162 | Year-to-date totals | add-on D17 | Y F9 | W `lib/staff/approve-payroll-run.ts` | yes | – | nothing | OWNER |
| 163 | Rate history with start dates | add-on D17 | Y F9 | P `api/staff/members/[id]/pay-rates`; `staff_pay_rates` 0 rows | some | S | nothing | OWNER |
| 164 | Paid against award check | Y D2 | Y F26 | W never-below-award in `award-pay.ts`, `lib/staff/roster-underpay.ts` | yes | – | nothing | OWNER |
| 165 | Award rates kept current | add-on D18 | Y F9 | P hand-kept with a read date; nothing warns when it is stale | yes | S | nothing | OWNER |
| 166 | Pay before pay day, wallet, card | Y D27 (partners) | Y F27 (US page) | M see (a) | no | – | impossible as-is | STAFF |
| 167 | Several companies, 160 countries, payroll tax, managed payroll | add-on D17 | Y F9 F10 | M see (a) | no | – | nothing | OWNER |
| 168 | Tips shared out | – | – | M the till records tips (`api/pos/sale-payments`); nothing shares them; see (c) | some | M | legal | OWNER |
| | **REPORTS, AI, PLATFORM** | | | | | | | |
| 169 | Ready reports: attendance, labour against sales, overtime, leave | Y D15 | Y F23 | P attendance, timesheet report, weekly labour email (`reports.ts`), labour actions (84 rows); no overtime or leave report | yes | S | nothing | OWNER |
| 170 | Report builder, scheduled emails, alerts | add-on D15 | Y F23 | P Ask Aria and the Reports Center cover sales; staff data not checked here | some | M | nothing | OWNER |
| 171 | Daily list of what needs the owner | Y D26 | – | W `lib/staff/attention.ts`, `NeedsYou.tsx` | yes | – | nothing | OWNER |
| 172 | Assistant that edits rosters and approves timesheets on a yes | Y D26 | Y F24 | P Ask Aria proposes; no chat path to timesheets | some | M | nothing | OWNER |
| 173 | Assistant for staff: "what am I paid Sunday, how much leave" | – | Y F24 F30 | M | some | M | nothing (cost line) | STAFF |
| 174 | Installable phone app | Y D16 | Y F13 | W web app that installs (`src/app/staff/manifest.webmanifest/route.ts`); not in the app stores | yes | – | nothing | STAFF |
| 175 | Till, accounting and job-board links; open API | Y D27 | Y F1 | P the till is Aria's own; the rest as rows 126, 159 | some | – | key | OWNER |

## (a) Impossible or wrong to build as they are, and the honest substitute

| Their feature | Why not | What Aria does instead |
|---|---|---|
| Face match, liveness, fingerprint (47, 48) | Biometric templates; ruled out | The till or shop tablet shows a code that changes every 30 seconds; the phone must scan it to clock in. Proves presence with no location and no face. Photo seen by the owner only as an option |
| STP lodging (156) | Reports must come from STP-enabled software kept current by a registered provider [A2]; Aria is not one | A pay-event summary per pay day, a connector to an STP-enabled payroll product that stays off until connected, and a dated "lodged" tick on the run |
| Super paid to funds (154) | Moving money to funds needs a clearing house; the ATO's free one closed on 1 Jul 2026 [A1] | Per pay day: each person's super, fund and due date, handed to a connected clearing house. Aria never holds money |
| Pay before pay day, wallet, card (166) | Lending and stored money; Dayforce's card page is American (Green Dot) [F27] | "Earned so far" at award rates (built). Nothing is advanced |
| Benefits enrolment, FMLA, Fair Workweek pay, US court orders (F28, F5, D2) | American law | Australian equivalents: super choice, leave types under the NES, award roster notice |
| VEVO lookup inside Aria (110) | Needs organisation access to the government service (not checked today) | Visa type, expiry and limits on the record, an owner tick "checked on VEVO on this date", a reminder before expiry |
| Background checks (F15) | A paid third party | A certificate row with an expiry (police check, working with children) |
| AI scoring of candidates, flight-risk scores (129, 136) | No feature may reject a person or guess at one | AI summarises an application against criteria the owner wrote. No ranking, no scores on named staff |
| 25,000 job boards (126) | Needs a partner account | Built to plug in, off until a key is added. Until then: link, QR on the door and receipt, and the shop's own customers (see c10) |
| Hardware clocks, store apps (48, 174) | Hardware and app-store accounts | The till and any tablet are the kiosk; the web app installs |
| Rounding clock times (60) | Can underpay | Pay the exact minutes |
| Medical certificates on file (75) | Health information | Owner ticks "evidence seen on this date"; no file kept |
| Surveys with heat maps (99) | Under eight staff nothing is anonymous | Mood shown only when four or more answered (the live view already enforces it) |
| Org charts, succession, calibration, pay cycles, 160 countries, WGEA (107, 135–137, 167) | Built for thousands of staff | A pay-review reminder each 1 July and on birthdays; a "who can cover whom" map from skills |
| Manager log book (Homebase, HotSchedules) | Your decision | Not built |

## (b) Australian musts, from official pages only

Read 23 Dec 2026 through a summariser; award pages were read to their first 100,000 characters only. One Fair Work page could not be read at all
(junior wage changes to the Retail, Fast Food and Pharmacy awards: site error twice) so the junior rows are marked unverified where they rely on it.

| # | Rule (source) | Does Aria cover it? |
|---|---|---|
| 1 | **Payslip within 1 working day of pay day**, paper or electronic. Must show: employer and employee names, ABN, pay period, payment date, gross and net, ordinary hourly rate with hours and amount, each loading, penalty and allowance separately, deductions with where they went, super amount and fund name [W1] | **No.** The page (`staff/payslip/[run_id]`) is owner-only and nothing sends it. It shows names, ABN, period, one "Ordinary hours" line, tax, super amount, net, YTD. It lacks payment date, separate penalty and loading lines, and the fund name |
| 2 | Family and domestic violence leave must never appear on a payslip [W1] | Not built; no leave lines exist. Must hold when leave pay is added |
| 3 | **Records for 7 years**, in English, changed only to correct an error: hours for casuals, overtime start and finish, pay, leave taken and balance, super paid with date and fund, how employment ended. Staff may ask for theirs [W2] | **Partly.** Timesheets and runs are stored. Timesheet edits overwrite. No super payment record, no ending record, no copy for the staff member |
| 4 | **Fair Work Information Statement** to every new employee; **Casual Employment Information Statement** to casuals before or soon after starting, again after 12 months in a business under 15 staff (6 and 12 months, then yearly, in larger ones) [W3][W4][W5] | **No.** Nothing gives or records either. All 6 Sip staff are casual |
| 5 | **Right to disconnect**, small business from 26 Aug 2025: staff may refuse contact outside working hours unless refusing is unreasonable [W6][W7] | **No.** Roster and leave texts go out whenever the owner taps. No quiet hours |
| 6 | **Casual to permanent ("employee choice")**: after 6 months (12 in small business) a casual may give notice; the employer must consult, then answer in writing within 21 days, with reasons if refusing [W8] | **No.** No tenure flag, no notice or answer record |
| 7 | **Breaks.** Hospitality: unpaid meal break of 30 min on shifts over 6 h (optional 5–6 h), paid 20 min rest over 8 h, 50% extra if the meal break is not given [W10 cl. 16]. Restaurant: 5–10 h one unpaid 30 min; over 10 h two paid 20 min as well [W9]. Fast Food: 10 min paid from 4 h, meal break from 5 h [W11][W12]. Retail: 10 min paid from 4 h, meal break over 5 h, two rests from 7 h [W13 cl. 16.2] | **Partly.** One rule (30 min past 5 h) for every award; paid rest breaks not planned; the 50% extra is not paid |
| 8 | **Minimum engagement.** Casuals: 2 h Hospitality and Restaurant [W10 cl. 11.3][W14 cl. 11.3]; 3 h Fast Food and Retail [W12 cl. 11.3][W13 cl. 11.2], 1.5 h for a school student 3–6:30 pm on a school day [W13 cl. 11.3]. Part-time: 3 h | **Partly.** The auto-scheduler never goes under 3 h. A shorter hand-made shift is not flagged or topped up |
| 9 | **Rest between shifts.** 10 h Hospitality and Restaurant (8 on a changeover) [W10 cl. 15.5(e)][W14 cl. 15.1(e)]; 12 h Retail, 10 by agreement, double time until met [W13 cl. 16.6]; none seen for Fast Food in the part read | **Partly.** Applied to auto-built weeks; hand edits and swaps are not checked |
| 10 | **Roster.** Names with start and finish times, posted where staff can see it; changed by agreement or 7 days' notice [W10 cl. 15.5][W14 cl. 15.3]; Retail 7 days in writing, 14 if the person disagrees [W13 cl. 15.9(e)] | **Partly.** Published to the app. No printable roster, no warning inside 7 days |
| 11 | **Junior rates.** Hospitality and Restaurant: under 17 50%, 17 60%, 18 70%, 19 85%, 20 adult; a junior serving alcohol gets the adult rate [W10 cl. 18.4, 13.5][W14 cl. 18.2, 13.5][W15]. Fast Food: under 16 40% up to 90% at 20 [W12 cl. 15.2]. Retail levels 1–3: a new table from 1 Dec 2026 moving 18–20 year olds toward adult rates by 1 Jul 2029 [W13 cl. 17.2] (**unverified in detail**) | **No.** No junior rate; date of birth empty for all. Everyone is priced at the adult minimum, which never underpays but overstates a junior's cost |
| 12 | Part-time hours agreed in writing (days, hours, start and finish) [W11][W9] | **No.** Not recorded (Sip has no part-timers) |
| 13 | **STP**: report on or before each pay day from STP-enabled software; from 1 Jul 2026 both qualifying earnings and super liability, year to date; the old form accepted until 30 Jun 2027 [A2] | **No.** See (a) |
| 14 | **TFN declaration**: with STP software the paper form is not lodged; no TFN means the top rate (after 28 days if they have applied); keep it securely under the TFN Rule; do not ask for it by email; pass it to the super fund [A3] | **No.** `staff_members.tax_file_number` is a plain text field the owner types (empty for all). No top-rate path in `pay-tax.ts` |
| 15 | **Payday Super**, from 1 Jul 2026: 12% of qualifying earnings each pay day, in the fund within 7 business days; the ATO clearing house is closed [A1] | **Partly.** 12% is worked out per run. No due date per pay day, no fund, no payment path; the earnings base has not been checked against "qualifying earnings" |
| 16 | **Super choice**: offer the standard choice form; if no choice, ask the ATO for the stapled fund; default fund only if there is none [A4] | **No.** No fund fields |
| 17 | **Victoria, under 15s**: a free licence before any work; school term 3 h a day and 12 h a week, holidays 6 h and 30 h; 6 am–9 pm only; 30 min rest every 3 h; 12 h between shifts; supervisor with a Working with Children clearance; records of dates, hours and places; 13 is the youngest in retail and hospitality [V1][V2] | **No.** No age on file, no rule. Whether a family business is exempt was not on the pages read: check before building |
| 18 | **Victoria, long service leave**: after 7 years, weeks worked ÷ 60; casuals count unless gaps pass 12 weeks; records kept until 7 years after leaving; paid out on leaving; cashing out is an offence [V3] | **No.** A leave-type label only |
| 19 | Victoria, portable long service: community services, contract cleaning and security only [V4] | Nothing to build for cafés or shops |

## (c) Ten mechanics worth taking, done Aria's way

1. **Tip pool by rule** (7shifts [O1]: a rule says where tips come from and who shares; hours do the split). Aria already has each tip at the till and each
   person's minutes. The owner picks one rule; each staff member sees "your share of Saturday's $84 was $21, for 5 of 20 hours". Tax handling is your decision.
2. **A question at the end of the shift** (Tanda [O2]). Aria asks about what the till saw: "We sold out of oat milk at 9:40. Did that hold you up?" A yes feeds the par level, not a survey chart.
3. **Roster check before publishing** (Tanda [O3]: overtime, skills, max hours, leave clashes, award breaks). Aria says each one in a sentence with the fix and its cost:
   "Mia closes Sunday and opens Monday, 9 hours apart. Start Monday at 8: no extra cost."
4. **Pay you can see building** (Employment Hero [O4]: earned wages, perks). Aria lends nothing. It shows earned-so-far (built) and the shop's own perks: staff meal and discount rules on the till, tied to the person.
5. **Groups that keep themselves** (Homebase [O5]: "everyone working today"). In Aria the audience is the roster: "who's on tomorrow morning", with the delivery due and the busy hour attached.
6. **Late alert with its cost** (Homebase [O5]). "Sam is 12 minutes late. Fridays 7 to 8 average 41 sales with two on." One tap to find cover.
7. **Rewards staff can spend** (Connecteam [O6]: bought tokens, gift cards). Aria's thanks carry something the shop makes: a coffee, a meal, first pick of an open shift, redeemed at the till as a line whose cost is known from the recipe.
8. **Skill tags that gate a shift** (When I Work [O7]). Aria works the tag out from what is sold: hours that sell alcohol need an RSA; a junior on those hours is costed at the adult rate.
9. **One rule, enforced everywhere** (Rippling [O8]: a policy in one app blocks an action in another). "Nobody closes alone until they have done the closing course." Aria applies it in the scheduler, swaps, open shifts and the clock, and first shows what it would have stopped last month.
10. **Hours against need before publishing** (Fourth/HotSchedules [O9]). Aria draws people-needed against people-rostered per hour from its own till, then after the week says what the gap cost and adjusts its own sales-per-person figure.
    Also from Employment Hero's referrals [O4]: "we're hiring" shown to the shop's own regulars on the receipt and customer app, opt-in.

## (d) Ideas none of them have

1. **Stock writes the jobs.** A delivery due Tuesday at 7 puts "receive the dairy order" on the opener's shift; milk near its date puts "use first" on the next one.
2. **Prep is part of the roster.** Forecast sales × recipes = prep minutes, added to people needed. Nobody else knows the recipe.
3. **Cover, or run one short, both in dollars.** Beside the cost of cover: what that hour took the last times it ran one short.
4. **A clock of duties per person.** Birthday next week moves a junior rate; twelve months as a regular casual makes a statement due; an RSA lapses before a rostered bar shift. All in "Needs you", each with its Fair Work link.
5. **Every shift explains itself to the person.** "You're on Saturday 7 to 1: 8 to 11 averages 62 sales and you're one of two who can run the machine."
6. **Pay explained line by line.** Tap a shift: "4 h ordinary, Sunday rate, evening band, total $186.40", with the award clause. Ends most pay arguments.
7. **Fair share of the shifts nobody wants.** Closes, Sundays and public holidays over eight weeks, balanced by the scheduler and visible to the team.
8. **Regulars meet faces they know.** The till knows who served whom: keep the person who knows the 7:30 crowd's orders on at 7:30.
9. **Handover fills itself from the till.** Voids, sold-out items and the cash difference are already there; staff add one line. (Close to the log book you declined: say if it crosses the line.)
10. **First-shift pack.** A buddy rostered beside them, three lessons drawn from what sells in that hour, and the ten orders they will hear most.
11. **Leave answered with a plan.** A leave request arrives with who covers, what it costs and how busy those dates were last year.
12. **A lesson from a pattern, shown to the person first.** Repeated voids on one modifier become a two-minute lesson from the owner's own menu. Never a mark against anyone.

## Sources

**Deputy.** D1 [Features](https://www.deputy.com/au/features) · D2 [Plans](https://help.deputy.com/hc/en-au/articles/4755605465743-Pricing-plans) · D3 [Rostering](https://www.deputy.com/au/features/scheduling-software) · D4 [Auto scheduling](https://www.deputy.com/au/features/auto-scheduling) · D5 [Smart scheduling](https://www.deputy.com/au/features/smart-scheduling) · D6 [Micro-scheduling](https://www.deputy.com/au/features/micro-scheduling) · D7 [Demand forecasting](https://www.deputy.com/au/features/demand-forecasting) · D8 [Break planning](https://www.deputy.com/au/features/break-planning) · D9 [Shift swapping](https://www.deputy.com/au/features/shift-swapping) · D10 [Tasking](https://www.deputy.com/au/features/tasking) · D11 [Time clock](https://www.deputy.com/au/features/employee-time-clock) · D12 [Time tracking](https://www.deputy.com/au/features/time-and-attendance) · D13 [Communication](https://www.deputy.com/au/features/collaboration) · D14 [Leave](https://www.deputy.com/au/features/leave-management) · D15 [Analytics](https://www.deputy.com/au/features/analytics) · D16 [Mobile](https://www.deputy.com/au/mobile) · D17 [Payroll](https://www.deputy.com/au/payroll-software) · D18 [Awards](https://www.deputy.com/au/award-interpretation) · D19 [HR](https://www.deputy.com/au/hr-software) · D20 [Hire](https://www.deputy.com/au/hr-software/hire) · D21 [Onboarding](https://www.deputy.com/au/hr-software/employee-onboarding) · D22 [Documents](https://www.deputy.com/au/hr-software/document-management) · D23 [HR reporting](https://www.deputy.com/au/hr-software/hr-reporting) · D24 [Performance](https://www.deputy.com/au/features/performance-management) · D25 [Engagement](https://www.deputy.com/au/features/employee-engagement) · D26 [AI](https://www.deputy.com/au/ai) · D27 [Integrations](https://www.deputy.com/au/integrations) (page 1 of 4 read) · D28 [Time Clock app](https://help.deputy.com/hc/en-au/articles/13709060685967-Deputy-Time-Clock-app-feature-overview) · D29 [Business settings](https://help.deputy.com/hc/en-au/articles/4621850870543-Business-Settings-and-how-to-customize-them-across-your-whole-organization) · D30 [Help centre](https://help.deputy.com/hc/en-au)

**Dayforce.** F1 [Platform](https://www.dayforce.com/au/how-we-help/dayforce) · F2 [Suite](https://www.dayforce.com/au/brand/dayforce-suite) · F3 [Time and attendance](https://www.dayforce.com/au/how-we-help/dayforce/agile-workforce-management/time-attendance) · F4 [Scheduling](https://www.dayforce.com/au/how-we-help/dayforce/agile-workforce-management/scheduling) · F5 [Absence](https://www.dayforce.com/au/how-we-help/dayforce/agile-workforce-management/absence-management) · F6 [Time clocks](https://www.dayforce.com/au/how-we-help/dayforce/agile-workforce-management/dayforce-time-clocks) · F7 [Labour planning](https://www.dayforce.com/au/how-we-help/dayforce/agile-workforce-management/labor-planning) · F8 [Tasks](https://www.dayforce.com/au/how-we-help/dayforce/agile-workforce-management/task-management) · F9 [Payroll](https://www.dayforce.com/au/how-we-help/dayforce/pay-accurately-and-efficiently) · F10 [Global payroll](https://www.dayforce.com/au/how-we-help/dayforce/pay-accurately-and-efficiently/global-payroll) · F11 [HR](https://www.dayforce.com/au/how-we-help/dayforce/streamline-hr-and-empower-people/hr-software) · F12 [People experience, Hub](https://www.dayforce.com/au/how-we-help/dayforce/streamline-hr-and-empower-people/people-experience) · F13 [Mobile](https://www.dayforce.com/au/how-we-help/dayforce/streamline-hr-and-empower-people/hr-software/mobile-app) · F14 [Documents](https://www.dayforce.com/au/how-we-help/dayforce/streamline-hr-and-empower-people/hr-software/document-management) · F15 [Recruiting](https://www.dayforce.com/au/how-we-help/dayforce/attract-develop-and-retain-top-talent/talent-acquisition/recruiting) · F16 [Onboarding](https://www.dayforce.com/au/how-we-help/dayforce/attract-develop-and-retain-top-talent/talent-acquisition/onboarding) · F17 [Performance](https://www.dayforce.com/au/how-we-help/dayforce/attract-develop-and-retain-top-talent/talent-management/performance) · F18 [Engagement](https://www.dayforce.com/au/how-we-help/dayforce/attract-develop-and-retain-top-talent/talent-management/engagement) · F19 [Compensation](https://www.dayforce.com/au/how-we-help/dayforce/attract-develop-and-retain-top-talent/talent-management/compensation) · F20 [Succession](https://www.dayforce.com/au/how-we-help/dayforce/attract-develop-and-retain-top-talent/talent-management/succession-planning) · F21 [Learning](https://www.dayforce.com/au/how-we-help/dayforce/attract-develop-and-retain-top-talent/talent-management/learning) · F22 [Career Explorer](https://www.dayforce.com/au/how-we-help/dayforce/attract-develop-and-retain-top-talent/talent-management/career-explorer) · F23 [Reporting](https://www.dayforce.com/au/how-we-help/dayforce/make-data-driven-hr-decisions) · F24 [AI](https://www.dayforce.com/au/how-we-help/dayforce/leverage-ai-for-efficiency) (the page names an AI Assistant and agents, not "Co-Pilot") · F25 [Workforce planning](https://www.dayforce.com/au/how-we-help/dayforce/strategic-workforce-planning) · F26 [Compliance](https://www.dayforce.com/au/why-dayforce/compliance) · F27 [Wallet](https://www.dayforce.com/how-we-help/dayforce/pay-accurately-and-efficiently/dayforce-wallet) (US page; no Australian Wallet page found) · F28 [Benefits](https://www.dayforce.com/how-we-help/dayforce/streamline-hr-and-empower-people/employee-benefits-management) (US page) · F29 [Australian payroll guide](https://help.dayforce.com/r/documents/Payroll-Administrator-Guide/Overview-of-Australian-Payroll) (first 100,000 characters) · F30 [Employee app guide](https://help.dayforce.com/r/documents/Dayforce-Mobile-App-Guide-Android/Employee-Guide)

**Fair Work.** W1 [Pay slips](https://www.fairwork.gov.au/pay-and-wages/paying-wages/pay-slips) · W2 [Record-keeping](https://www.fairwork.gov.au/pay-and-wages/paying-wages/record-keeping) · W3 [Information statements](https://www.fairwork.gov.au/employment-conditions/information-statements) · W4 [Casual statement](https://www.fairwork.gov.au/employment-conditions/information-statements/casual-employment-information-statement) · W5 [Casual employment changes](https://www.fairwork.gov.au/about-us/workplace-laws/legislation-changes/closing-loopholes/casual-employment-changes) · W6 [Right to disconnect](https://www.fairwork.gov.au/about-us/workplace-laws/legislation-changes/closing-loopholes/right-to-disconnect) · W7 [Small business start](https://www.fairwork.gov.au/newsroom/news/start-right-disconnect-and-casual-changes-small-businesses) · W8 [Becoming permanent](https://www.fairwork.gov.au/starting-employment/types-of-employees/casual-employees/becoming-a-permanent-employee) · W9 [Restaurant award summary](https://www.fairwork.gov.au/find-help-for/fast-food-restaurants-cafes/restaurant-cafes-industry) · W10 [Hospitality Award MA000009](https://awards.fairwork.gov.au/MA000009.html) · W11 [Fast food summary](https://www.fairwork.gov.au/find-help-for/fast-food-restaurants-cafes/fast-food-industry) · W12 [Fast Food Award MA000003](https://awards.fairwork.gov.au/MA000003.html) · W13 [Retail Award MA000004](https://awards.fairwork.gov.au/MA000004.html) · W14 [Restaurant Award MA000119](https://awards.fairwork.gov.au/MA000119.html) · W15 [Junior pay rates](https://www.fairwork.gov.au/pay-and-wages/minimum-wages/junior-pay-rates) · not readable: [Junior wage changes](https://www.fairwork.gov.au/about-us/workplace-laws/award-changes/major-award-changes/junior-wage-changes-to-retail-fast-food-and-pharmacy-awards)

**ATO.** A1 [Payday Super](https://www.ato.gov.au/businesses-and-organisations/super-for-employers/about-payday-super) · A2 [STP under Payday Super](https://www.ato.gov.au/businesses-and-organisations/super-for-employers/paying-super-on-payday/single-touch-payroll-reporting-under-payday-super) (the STP Phase 2 guideline page fetched was an index and stated no rules) · A3 [TFN declaration, payer obligations](https://www.ato.gov.au/forms-and-instructions/tfn-declaration/payer-information-and-obligations) · A4 [Which super fund to pay](https://www.ato.gov.au/businesses-and-organisations/super-for-employers/paying-super-on-payday/where-to-pay-super)

**Victoria.** V1 [Child employment hours](https://www.vic.gov.au/child-employment-work-hours-spotlight) · V2 [Child employment warning](https://www.vic.gov.au/child-employment-watchdog-issues-warning-businesses-ahead-summer-holidays) · V3 [Long service leave](https://business.vic.gov.au/business-information/staff-and-hr/long-service-leave-victoria/long-service-leave-an-overview) · V4 [Portable long service](https://www.plsa.vic.gov.au/worker-information/how-the-portable-long-service-benefits-scheme-works)

**Other tools.** O1 [7shifts tip pooling](https://www.7shifts.com/tip-pooling/) · O2 [Tanda shift feedback](https://www.tanda.com/features/employee-feedback) · O3 [Tanda rostering](https://www.tanda.com/features/rostering-software-australia) · O4 [Employment Hero Work app](https://employmenthero.com/products/work-app/) · O5 [Homebase team communication](https://www.joinhomebase.com/team-communication) · O6 [Connecteam rewards](https://help.connecteam.com/en/articles/5956739-starting-guide-to-rewards) · O7 [When I Work auto scheduling](https://wheniwork.com/solutions/automated-scheduling-software) · O8 [Rippling policies](https://www.rippling.com/platform/policies) · O9 [Fourth / HotSchedules workforce management](https://www.fourth.com/solution/workforce-management-software)
