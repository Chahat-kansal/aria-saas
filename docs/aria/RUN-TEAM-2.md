# RUN-TEAM-2: the staff side (phone app, wall tablet, notices)

## SUMMARY (23 Dec 2026, batch A)

Branch `team-2`, worktree `/home/claude/wt/team2`. Not pushed. No DDL, no production write, nobody messaged, no row deleted.
No AI call added: **+$0.0000/business/day**.

**What now works end to end (tests, not yet a live database)**
- **Notices.** A staff member's inbox shows: roster out or changed (what moved, what was added, what they are no longer on), an open shift
  they could take, a colleague asking them, the answer to their own request, leave answered, a question on their hours, a certificate about
  to lapse, a must-read announcement. The owner gets the mirror: "Sam can't work Sat 9:00", a swap ready for a yes, leave asked for.
- **Right to disconnect, built in.** The inbox shows a notice as soon as the person opens the app. The *buzz* waits: outside 8 am to 8 pm at
  the venue it is held to the morning, or to the person's own shift if that starts earlier. Each person can choose "only on days I work".
  Two things go straight through, and say why on the notice: the owner's explicit "send now" with a typed reason, and a change to a shift
  that would otherwise arrive with under 12 hours' warning.
- **Clock with no signal**, on a phone and on a wall tablet. The tap is kept on the device with the device's time, sent when the connection is
  back (by the app, or by the browser itself on Android), and recorded once however often it is sent. The owner's timesheet line reads
  "Clocked offline. Clocked in: the phone said 08:58, it reached us at 09:40."
- **A wall tablet clock** at `/staff/kiosk`: names, PIN, one big button. It runs on its own key, not on a login.
- **Clock checks, off by default**: a location check that keeps only the distance from the venue, and an optional photo only the owner can
  open. A staff member reads a plain notice and agrees once. Three plain-rule "buddy clock" questions go to the owner.
- **Availability**: a one-off can be removed; days and times are checked; saving a "can't work" on a day already rostered says so.

**Three things to know**
1. **Phones do not buzz yet.** Web push needs `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` (and `NEXT_PUBLIC_VAPID_PUBLIC_KEY`). Until then the
   inbox works and the app says nothing about notifications.
2. **The location check and the photo need your read of the staff notice before you switch them on** (wording below), and a legal check I
   could not complete: state workplace-surveillance law (NSW's Act could not be opened today). They are off.
3. **A staff login can still edit a message that was sent to it** (live rule `staff_messages_recipient_update`, UPDATE with no column
   limit). No screen offers it. A draft fix is in `ddl-pack/21_team2.sql`; it needs your approval like STAFF-LOCK-1 did.

## Where things are kept (no new tables, no DDL)

| Thing | Where | Why there |
|---|---|---|
| A notice | `staff_messages`, `thread_id` = a fixed id (staff) or another (owner). `subject` = its key, `scheduled_for` = when the phone may buzz, `sent_at` = released, `held_reason`, `override_reason` | The Team Space schema (1 Sep) added exactly these columns; no code used them |
| An owner notice | same table, `recipient_id` null, `is_broadcast` false, `sender_id` = the staff member who caused it | no staff login can read a row that is neither theirs nor a broadcast |
| A staff phone for push | `push_tokens` (platform `web`, the subscription as JSON) | `push_subscriptions` is fanned out to by owner alerts for the whole business; a staff phone there would receive the owner's decisions |
| Quiet choice, clock agreement, tablet PIN (bcrypt) | `staff_members.custom_fields`, written only by server routes | a staff login cannot write its own row (STAFF-LOCK-1) |
| Clock-check settings, tablets | `agent_settings`, `agent_type = 'team_app'` | where the owner's other switches already live |
| Offline, distance, photo | entries in `pos_timesheets.allowances` | TEAM-1 put break times there; one record of worked time |
| Clock photos | private `aria-files` bucket, `clock-photos/<business>/<person>/` | opened by the owner through a one-minute link |

## A1: notices and push

- Notices are **derived from stored state**, not sent by a route remembering to send. So a roster published from any screen, an AI tool or a
  direct edit is noticed the same way. `syncNotices(business)` runs when a person opens their inbox, after a staff member declines or asks
  for a swap (so the owner hears at once), and from a new cron every 15 minutes (`/api/cron/staff-notices`, one line added to `vercel.json`).
- **Switching it on never sets off a burst**: the first sweep for a venue records what it finds as already delivered.
- One buzz per person per release, however many notices ("2 new notices").
- Owner's side: `GET/POST /api/staff/notices` (owner only) lists what is waiting and sends one now with a reason. Shown on `/staff/setup`.
- `POST /api/staff/notices {sync:true}` lets any owner screen (for example roster publish, TEAM-3's) notify at once instead of within 15 minutes.

## A2: offline clock and the wall tablet

- `punch()` (`clock-punch.ts`) is the one way in for phone and tablet, online or replayed. A clock-in made offline is saved under the id the
  device made, so two copies arriving together cannot both be saved (the database's own primary key refuses the second).
- A device whose clock runs ahead cannot clock in the future: the arrival time is used and the line says so. A tap more than 7 days old is refused in words.
- Tablet: the owner taps "Make this tablet the clock" on `/staff/setup`; the tablet keeps a key (stored as a hash on our side) that can only list
  first names and record a tap. PINs are per person, bcrypt, separate from till PINs, locked for 10 minutes after 5 wrong tries.
  **Offline, a PIN cannot be checked, so none is asked and the timesheet says "PIN not checked".** No PIN material is ever kept on the tablet.
- `public/staff-sw.js`: opens the app with no signal from the last loaded copy, and sends the clock queue in the background where the browser allows.
  What it kept is cleared on sign-out.

## A3: clock checks

- The notice staff read (also shown to the owner, word for word, on `/staff/setup`):
  > Your manager has switched on a location check when you clock.
  > When you tap clock in, break or clock out, your phone is asked where it is, once. Only how far that is from work is kept (for example
  > "about 40 m"). The location itself is not kept, and nothing is read between taps.
  > (photo on:) When you clock in or out you take one photo. Only your manager can open it. Nothing compares faces.
  > Your manager sees this on your timesheet. It is not shared with anyone else.
  > If you would rather not, you can still clock. Your timesheet will say there was no location or photo, and your manager may ask you about it.
- Saying no never blocks a clock: hours must be recordable. The owner sees "no location: they have not agreed".
- Buddy clock questions (plain rules, no biometrics): two people on one *personal* phone within 2 minutes; a clock far from the venue;
  five clock-ins in a row on the exact rostered minute. Each appears on the timesheets it is about, which then wait for the owner, and on `/staff/setup`.

## A1b: a question about hours (the "timesheet queried" notice, both ends)

On the owner's timesheet check each line to look at has **Ask Sam**. The question is kept on that timesheet, Sam gets a notice, answers under
Hours in the app, and the owner's line then reads: You asked: "…" They answered: "…". An open question holds the timesheet out of "approve the
clean ones". One open question per timesheet; an approved timesheet cannot be asked about. Nothing is texted or emailed.
The button is two lines added to `src/components/staff/TimesheetReview.tsx` (shared with TEAM-3); the rest is in new files.

## A4: availability

Already built by TEAM-1 and earlier: repeating and one-off entry, and both the scheduler (`scheduler.ts:249`) and find-cover / open shifts /
swaps (`who-is-free.ts`) respect it. Added: remove a one-off; reject a past date, a day outside 0 to 6, or a finish before the start (these were
stored before); the same one-off twice is one entry; and a warning naming the shifts a new entry lands on, since "can't work" does not take
anyone off a published shift.

## Ideas taken further than the brief (the mechanic, changed)

- Deputy and Dayforce push when the manager acts. Here the notice is worked out from the roster the person was *last told about*, so they are
  told what changed for them, not that "the roster was updated".
- Geofencing elsewhere keeps a GPS point. Here only a distance is kept, so there is nothing to leak or subpoena about where someone was.
- Face matching on a kiosk is replaced by rules over records the owner already has, asked as questions.

## Legal facts read today

- Right to disconnect: Fair Work Ombudsman, "Right to disconnect" (fairwork.gov.au/employment-conditions/hours-of-work-breaks-and-rosters/right-to-disconnect),
  read 23 Dec 2026: an employee may refuse to monitor, read or respond to contact outside working hours unless the refusal is unreasonable;
  applies to small business employers from 26 August 2025; the page does not say an employer may not make contact.
- **UNVERIFIED**: state workplace surveillance law for the location check and the photo. `legislation.nsw.gov.au` (Workplace Surveillance Act 2005)
  would not open today. Nothing in the product claims compliance. Both checks are off by default.

## Parked, for you

- VAPID keys (above).
- The staff notice wording (above) and the surveillance-law check before switching either check on.
- Clock photos are kept until someone removes them. How long to keep them is a privacy decision; nothing deletes them.
- `ddl-pack/21_team2.sql` (draft, not applied): limit what a recipient may change on a message; one notice per key per person at the database.
- TEAM-3: one call, `POST /api/staff/notices {sync:true}` after roster publish, makes the roster notice immediate. Without it: within 15 minutes.

## Batch B, as changed by the owner on 23 Dec ("Can we build a wallet too then")

Item 8 becomes a **Wallet** tab: earned so far this pay period at award rates after estimated tax (or "unknown" with the reason), available to
take early, tips as their own line, next pay day and expected amount, payslips, super paid, leave balances, and "what this shift adds" on open
shifts. "Get paid early" calls TEAM-3's early-pay routes and stays hidden until they exist and the owner has switched early pay on. Words:
"earned, not yet paid", never a balance. No fees, no interest. Item 7 must not add a new write of a tax file number.

## Proof (batch A)

- `team2.test.ts` (40 tests) and `availability-rules.test.ts` (5), against a small database that refuses what the live one refuses: unknown
  columns on `staff_messages`, `push_tokens` and `pos_timesheets`, a notice sender who is not a staff member, a `push_tokens.platform` outside
  ios/android/web, and a second row with the same id.
- **12 mutations, all red**: an evening notice buzzing at once (6 tests red); no first-run guard; a notice buzzing every staff phone instead of
  its person's; no look-up of a tap already recorded; coordinates kept; a shared tablet counted as "one phone"; no lock after five wrong PINs;
  the owner's phone getting staff notices; a finish before the start accepted; anyone answering a question on somebody else's timesheet; the
  owner stacking questions; notices listed as messages.
- One older test was rewritten, not deleted (`team1-screens.test.ts`): "never asks for a location or a camera" became "never watches a
  location or opens a live camera; only the clock card asks, behind the owner's switch and the person's agreement". The reason is written in the test.
- Gates on the final tree: scoped type-check of every changed file and every consumer of the shared ones (96 files) exit 0; vitest on the
  touched folders plus the repo-wide route, screen and database-shape rails: 90 files, 1028 tests, exit 0; eslint on changed files exit 0;
  canon rail against main: pass. **The full-repo type-check did not complete on this box (out of memory, exit 137 and a heap abort, three
  tries). The coordinator runs it.** No `next build`.
- Browser, real buttons, pretend database: see "Seen on a screen" below.
- NOT run against the live database. Web push was never sent to a real phone (no keys). Background Sync in a real Android browser, a real
  wall tablet and a real camera were not exercised.

## Phases

| Phase | Commit | State |
|---|---|---|
| A1 notices and push, A2 offline clock and wall tablet, A3 clock checks | `2b8ed154` | done; push inert until keys; checks off by default |
| A4 availability | `85b0f2b3` | done |
| A1b a question about hours, both ends | the commit after `85b0f2b3` | done |
| Batch B | | not started |
