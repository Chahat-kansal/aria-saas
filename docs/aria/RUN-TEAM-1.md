# RUN-TEAM-1: the team feature and the staff app

## SUMMARY (23 Dec 2026)

Branch `team-1`, worktree `/home/claude/wt/team1`. Not pushed. No DDL, no production write, nobody messaged. No AI call added: $0.0000/business/day.

**What now works end to end**
- Staff, on their phone at `/staff/portal`: clock in, break, back, out; say yes or "I can't" with a reason; offer or swap a shift; ask for an
  open one; tick jobs on a shift; leave a handover note; see what moved, hours, and pay at award rates; keep certificates with expiry.
- Owner, on the Staff page: a "Needs you" list, worst first. "Find cover" shows who is free and what each costs for that exact shift.
  Timesheets show only problems, each in a sentence; clean ones go in one tap.

**Three things to know**
1. **Approve `ddl-pack/18_team1.sql`.** Today a staff login can change its own pay rate and approve its own leave by talking to the database
   directly. No screen offers it, but nothing stops it.
2. **Super is stored as 11.5% for all 6 people. The rate has been 12% since 1 July 2025** (ATO). No pay run exists yet. I did not change it.
3. No roster has ever been published, so late, unrostered and cover only come alive once you publish a week.

## Phases

| Phase | Commit | State |
|---|---|---|
| P0 gap audit | `7c4fcec9` | done, `TEAM-1-GAP.md` |
| P1 broken things | `ec3e1858` | done |
| P2 staff app | `59a199f5` + finish commit | done |
| P3 owner side | `cad781cb` + finish commit | done |
| P4+ | | not started: polls, kudos, geofence, e-sign |

## P1: what was broken

- Confirm: refused by the database's rules. Now a server route writes it after checking the login and that the shift is theirs. It can only record
  their own answer. An owner saving an old copy of the week used to wipe answers; now they are read from the stored week. Moved shift = asked again.
- Swap: every one failed on a CHECK. Now on `shift_swaps`, which had no code. Nothing moves until the owner approves; a failed approval goes back to waiting.
- **Declining leave never worked** on either owner screen: 'declined' is not a value the table takes. Found on the way, fixed.
- Owner's availability form wrote 4 columns that do not exist. Staff availability answered ok after a failed save.
- Leave balances invented 20 + 10 days for everyone not casual. Now the owner sets a figure and approved leave comes off it.
- Late and rostered-vs-worked compared with an empty table, so nobody was ever late. Same for the connected-AI roster tool.
- A shift added by hand from the Schedule tab belonged to nobody. It now finds the person, or says no one matches.
- Editing a timesheet changed the pay shown but not the hours payroll pays.
- UTC: evening and weekend rate at clock-in, the PIN welcome line, pay run period, labour and attendance reports, the weekly email's week.
- Publishing again texted everybody. Now only people whose shift is new or moved; the owner is told who lost a shift or could not be reached.
- A team message opened by one person showed as read for all.

## Where things are kept (no new tables)

- Answers, jobs, moved and removed shifts: on the shift inside `pos_rosters.shifts`. Open shifts: `staff_shifts`, status `open`.
- Swap details: JSON in `shift_swaps.notes`. Break times: entries in `pos_timesheets.allowances`, which no code read before.
- Certificate files: private `aria-files` bucket, opened by a one-minute link for the owner or the person only.

## Proof

- `team1.test.ts` (27) and `team1-screens.test.ts` (7), against a small database that refuses what the live one refuses. 16 mutations, all red
  (one stayed green at first: approving before a colleague's yes. The test was tightened and it went red).
- Real buttons in Chromium at 375px with the phone set to Perth and the venue in Melbourne (`scripts/phone-pass/team-flow.mjs`): all 8 staff steps, and the
  owner's see, find cover, put on and open shift. The last three were run on a light page holding the same component, because the box ran out of memory
  on the full dashboard. Approving a claim saved on the full dashboard, but its message took longer than the script waited.
- NOT seen on screen: the owner's leave page around the balances panel, the roster page's new jobs box, and adding a certificate. Not run against the live database. No `next build` (Vercel does it).

## Parked, for you

- Geofence and photo at clock-in: needs your wording for the staff notice. Nothing asks for a location or camera.
- Super rate, above. `payroll.ts` and the column default both say 11.5.
- Telling someone by text that their shift was removed: new message wording. The owner is told who instead.
- Phone clock-in is on for everyone with a login, and the owner approves every timesheet. Say if you want a switch.
- `/staff-portal` (email code, 0 sessions ever) is a second portal. Keep `/staff/portal`; retiring the other is your call.
- `/staff/portal/loyalty` shows "Not available" to everyone and nothing links to it. Left alone.
- Its login email says the code lasts 24 hours; it lasts 30 minutes.

## Still short of Deputy and Dayforce

Automatic leave accrual, push notifications, offline clock, geofence and face check, e-signed onboarding, Aria-built report builder, one-to-one staff chat
(staff can reply and leave handovers, not start a chat), shift bidding, on-demand pay, performance reviews, SMS or email when a swap is waiting.

## Gates (final tree, main and phone-pass merged in)

Full `tsc --noEmit` through the queue: exit 0. vitest, the folders this touched: 867 passed, exit 0 (the full suite is the coordinator's). eslint on changed files:
exit 0. Canon rail against main: exit 0.
