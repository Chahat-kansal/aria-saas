# RUN-TEAM-2: the staff side (phone app, wall tablet, notices)

## SUMMARY (23 Dec 2026, batch A)

Branch `team-2`, worktree `/home/claude/wt/team2`. Not pushed. No DDL, no production write, nobody messaged, no row deleted.
No AI call added: **+$0.0000/business/day**.

**What now works end to end (tests, and real buttons in a browser against a pretend database; never the live database)**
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
- **A question about hours.** On the timesheet check the owner taps Ask Sam; Sam answers under Hours in the app; the answer shows on that
  timesheet. Kept on the timesheet itself. Nothing is texted.
- **Availability**: a one-off can be removed; days and times are checked; saving a "can't work" on a day already rostered says so.

**What pressing the real buttons found (all fixed, each with a test that goes red without the fix)**
- Every phone and tablet clock tap would have **failed on the live database**: a look-up was written in a form the database refuses for a json
  column. The first pretend database accepted it, so 40 tests were green. Both pretend databases now refuse what the real one refuses.
- With no service worker installed, an offline tap sat on "Saving…" for ever.
- The first tap after "I agree" sent no location.
- A tap kept on a phone could have been recorded under the next person to sign in on it. It is now marked with whose it is and refused otherwise.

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

- `team2.test.ts` (41 tests), `availability-rules.test.ts` (5) and `hours-questions.test.ts` (2, rendered HTML), against a small database that
  refuses what the live one refuses: unknown columns on `staff_messages`, `push_tokens` and `pos_timesheets`, a notice sender who is not a
  staff member, a `push_tokens.platform` outside ios/android/web, a second row with the same id, and a json filter that is not json text.
- **14 mutations, all red**: an evening notice buzzing at once (6 tests red); no first-run guard; a notice buzzing every staff phone instead of
  its person's; no look-up of a tap already recorded; coordinates kept; a shared tablet counted as "one phone"; no lock after five wrong PINs;
  the owner's phone getting staff notices; a finish before the start accepted; anyone answering a question on somebody else's timesheet; the
  owner stacking questions; notices listed as messages; the look-up handed an array again (5 red); the owner's Ask button losing the name.
- One older test was rewritten, not deleted (`team1-screens.test.ts`): "never asks for a location or a camera" became "never watches a
  location or opens a live camera; only the clock card asks, behind the owner's switch and the person's agreement". The reason is in the test.
- Gates on the final tree: scoped type-check of every changed file and every consumer of the shared ones (97 files) exit 0; vitest on the
  touched folders plus the repo-wide route, screen and database-shape rails: 91 files, 1031 tests, exit 0; eslint on changed files exit 0;
  canon rail against main: pass. No `next build` (the coordinator's).
- **The full-repo type-check has NOT run on this branch.** Three tries ran out of memory while other teams were on the box (exit 137, then a
  heap abort); a fourth waited in the queue behind other teams and was withdrawn at hand-back (its log says `TSC_EXIT=99`, although the task
  wrapper reported "exit code 0"). The scoped check covers every file this branch changed and every file that imports the shared ones.

### Seen on a screen (real buttons, Chromium, pretend database, `scripts/phone-pass/team2-flow.mjs`)

Every step checks the page is no wider than the screen; the steps marked * also check that no control is under 44px.

| Part | Screen | Steps | Result |
|---|---|---|---|
| `clock` | phone 384px | home with nobody on the clock*; no signal: clock in kept on the phone; break and back kept too, in order; back in range: all three sent once, each with the phone's time and the arrival time; the queue sent again changes nothing; the notice is read before the first tap that would take a location*; "I agree" and the clock-out goes through; a distance was kept (`distance_m 0, inside true`), no coordinates, and the agreement with its wording is on the person's record | 8 of 8 |
| `tablet` | phone 384px then tablet 820px | the owner's set-up page*; set a tablet PIN for someone; set the venue point and switch the location check on; "Make this tablet the clock"; a wrong PIN is refused; name, PIN, clock in; no connection: a break is kept on the tablet and no PIN is asked; connection back: sent once, marked "PIN not checked", and nothing about location was asked of the tablet; the set-up page then shows the tablet and the "Clocked offline" line | 9 of 9 |
| `inbox` | phone 384px | notices above messages*; a notice opens the screen it is about; a can't-work on a rostered day says so and can be taken back; a weak tablet PIN is refused in words, a good one saved | 4 of 4 |
| `hours` | phone 384px | the manager's question shows on Hours*; answering it stores the answer beside the question; a new question raises a notice in the inbox | 3 of 3 |

**NOT seen on a screen:** the owner's "Ask Sam" button where it lives, on the dashboard's timesheet check. The dashboard drew a blank page
under the pretend database (TEAM-1 hit the same wall). Its rendered HTML is asserted in `hours-questions.test.ts` and the route and store behind
it are tested. Also not seen: the photo path (needs a camera), the "Turn on" notifications card (needs keys), dark mode (the staff app has
one light theme; the owner pages follow the dashboard's own colours).

**NOT exercised at all:** the live database (constraints and columns were read, nothing was written); a real push to a real phone; Background
Sync in a real Android browser (service workers are blocked in the test browser, so "sent when back" was the app's own send); a real tablet.

## Phases

| Phase | Commit | State |
|---|---|---|
| A1 notices and push, A2 offline clock and wall tablet, A3 clock checks | `2b8ed154` | done; push inert until keys; checks off by default |
| A4 availability | `85b0f2b3` | done |
| A1b a question about hours, both ends | `fa675aa6` | done |
| A2 fix: the look-up the live database would have refused | `b7dda7fb` | done |
| A2/A3 fixes from the browser pass | `52e914f3` | done |
| Rendered test for the question, stored dates read one way, this log | the commit after `52e914f3` | done |
| B5 chat, B6 bidding, B7 self-service | see git log after `fa722369` | done |
| B8 Wallet, B9 install and kiosk polish | | not started |

## BATCH B, first half (24 Dec 2026): chat, bidding, self-service

**Cost of the one AI call: about $0.0028 per business per day** (mid; high $0.028), `team2_chat_translate` in `scripts/ai-cost-model.json`. An estimate, not measured.
No DDL, no production write, nobody messaged. No key set, so no real translation was made: the call is tested with a stand-in.

### B5 team chat (`/staff/portal/chat`; the owner's side `/staff/team`)
- Everyone, groups, one-to-one. Old owner messages, replies and handovers are in the same chat, because they are the same table.
- **Translate** is a tap on one message, into 20 languages. Haiku through the gateway, logged. Saved per message and language, and per
  identical text within the business. The original always stays. A message about allergens or diets is refused, before the call when the
  words are English and after it otherwise (RULE 6).
- Must-read (owner only): opening is not confirming; the owner sees who has confirmed and who has not.
- Polls: counts only after you vote, never names. The owner can mark one "I will do what wins". Closing posts the result.
- Thanks: one a day per person (the database holds that). Mood: once a week, stored with the week and nothing else, not even the time;
  shown only after the week ends and only with four or more answers.
- Removing hides a message everywhere, its copy in notices included, and keeps the row with who removed it.
- **Two staff writing to each other is not shown on the owner's screens.** The owner's old message list used to show everything. The owner
  still owns the database, so the app does not promise secrecy; it says "Only the two of you see this in the app."
- No text or email is ever sent. (The older dashboard "Messages" page still texts a broadcast by SMS, as before. Not changed.)

### B6 open shifts
- The owner says per shift: a skill, a certificate, and "I pick" or "First who fits gets it" with an optional cost limit.
- "First who fits" never fires for someone over 38 hours that week, under 18 or with no birth date on file, with no pay rate, over the cost
  limit, or with a certificate the owner has not checked. Those come to the owner with the reason. **Today no one at Sip has a birth date on
  file, so every claim there would come to the owner.** Staff can add their own under My details.
- The owner's "See who asked" lists everyone with their exact cost, hours that week and anything to look at.
- When a shift goes, everyone else who asked is told. Before this their request waited for ever (one TEAM-1 test asserted that; rewritten).
- Last-minute list: a person opts in; then open shifts may buzz them at any hour.
- Skills had no way to be given to anyone by hand. They do now, on `/staff/setup`.

### B7 my details (`/staff/portal/details`)
- Phone, email, emergency contact and preferred name save at once. A birth date can be added once; after that only the owner changes it.
- **A new bank account or super fund is a request.** Pay stays on the old one until the owner confirms on `/staff/setup`, with a fresh proof
  it is them (the existing step-up), for the exact request they were shown. The owner is warned if the phone or email changed in the last 30
  days and is given the OLD number to ring. The full number is dropped from the request once decided, and is never in a notice or the audit log.
- The person is told in the app. **A text to their old number is built and OFF**; the owner turns it on and can edit it:
  "Hi {name}, someone asked to change the bank account your {business} pay goes to. It has not changed yet. If this was not you, tell your
  manager in person today."
- Tax: residency, tax-free threshold and study loan are asked. **The tax file number is not asked for or stored; a request that carries one is
  refused.** Residency and threshold rules from the ATO's declaration page (ato.gov.au, "Print whole section Tax file number declaration", read
  23 Dec 2026). `tax_free_threshold` changes only when the owner taps "Use it for their pay". Aria's tax working does not cover foreign
  residents, working holiday makers or study loans; the owner is told so for that person.
- The super fund is written to `custom_fields.hr.super_fund`, where TEAM-3's payslip and super file read it. Writes to that json now only land
  if nothing else changed it in between, so TEAM-3's pay items cannot be lost to one of ours.

### Proof
- `chat.test.ts` (11) and `bids-self-service.test.ts` (13). 17 mutations red. One stayed green at first (the translation saved to the message was hidden by the
  second cache); the test was tightened and it went red.
- Real buttons at 384px, pretend database: chat 7 of 7 (translation shown was a saved one), bids 2 of 2, self-service 7 of 7.
- **Not seen on a screen:** a photo in the chat, a real translation, a confirmed step-up in the browser (refusing without one was seen; confirming is in a test).
- **Batch A had left one red test** outside the folders it ran: `catch-sweep` forbids a raw file input, and the clock photo used one. Fixed:
  `src/components/catch/CameraShot.tsx` (the till batch fixed the same thing; its version is kept).

- **One batch A test was a time bomb:** it broke when the date passed midnight on 23 Dec ("expires in 12 days" became 11). `team2.test.ts` and
  `chat.test.ts` now run with the clock held still. Nothing in the product was wrong.
- Gates: scoped type-check 0; vitest 119 files, 1300 tests, that one failure, fixed and the staff folder re-run green (259); eslint 0; canon rail pass.
  The full-repo type-check and `next build` were not run here.

### For you
- `21_team2.sql` has three more drafts: a staff login can insert a message posing as a must-read or notice; can read a removed message; and can write
  another person's vote or thanks. No screen offers any of these.

## After the `ship-till` merge (24 Dec)

- Merged `ship-till` at 44384ffe. One conflict (`Clock.tsx`): the till batch's `CameraShot.tsx` is kept, `CameraInput.tsx` dropped.
- `requireOwner()` now asks TEAM-3's `team-actor.ts`, so who counts as the owner is decided in one place. It accepts only the owner: a manager with
  granted permissions and a till login are both refused. Bank and super confirmation is still owner only with a fresh proof.
- **Why the dashboard drew blank under the pretend database:** the app's security header (`connect-src`) lets a page talk to `*.supabase.co` only. The
  browser refused `127.0.0.1`, no business loaded, and `DashboardShell` drew nothing. Scripts that open `/dashboard` or `/pos` need `bypassCSP: true`
  (now written in `start.sh`).
- **The same blank page could reach a real owner** whose connection drops while the business loads. It now says "Your business did not load" with Try
  again and Sign in (`DashboardShell.tsx`, a shared file).
- **"See who asked" was hidden when it mattered:** the list shows five rows, the single requests came first, so with several people asking the choice
  sat behind "Show more". Shifts people asked for now come before the single requests.
- **Correction: "canon rail pass" in the B5-B7 gates above was wrong.** The rail had five hits in this branch's own code (a database error not read), in `chat.ts`,
  `messages.ts` and `self-service.ts`. All five now read it. The owner's message list says it failed instead of showing a short list.
- `bids-route.test.ts` (4) tests `/api/staff/bids` as a route: signed-out, a till login and staff are refused; an unknown cost is said as
  unknown; another business's person or skill is not found. 3 mutations red.
- `needs-you.test.ts` draws the list and holds that order (1 mutation red); 2 more red for the message list's unread errors.
- Real buttons at 384px: bids 7 of 7 (who asked, give it to one and the other two closed, skill, certificate, first who fits, $180 limit, rules stored, the
  "did not load" page); hours 4 of 4, with the owner's Ask button and the answer on the dashboard.
- The daily brief opens over the page at its own moment; the script closes it with "Dismiss for today".

## B8 Wallet (`/staff/portal/wallet`, 24 Dec)

- A sixth tab. Shows: earned and not yet paid (before tax, estimated tax, after), early pay already in hand, next pay day, next pay from hours so far, early pay,
  tips, last pay slip and its super, leave. Each says "Unknown" or why when it cannot be worked out. All dollars come from TEAM-3's `/api/staff/early-pay/me`.
- It says "earned, not yet paid" and that Aria never holds the money. A test fails if a pay card uses balance, loan, borrow, credit, account or repay.
- **Early pay stays off until the owner turns it on.** Off: one plain sentence, no button. Turned off later: past requests stay in view and the agreement can still
  be taken back.
- Asking: amount, then the agreement word for word for that exact amount, then their typed name. Changing the amount throws the signature away.
- A goal is a comparison only, kept on the person's phone, never sent to the server, cleared at sign-out.
- Open shifts on Home say "Adds about $X before tax" for that person (`payFor` in `cover.ts`), or that the rate is not on file.
- More has "My pay slips", and "Manage" only for someone the owner has given a permission.
- Tests: `wallet.test.ts` (11), 6 mutations red. Browser at 384px: 9 of 9; the agreement stored was compared with the one shown.
- **For TEAM-3 / the founder, not changed here:**
  1. In `askEarlyPay`, signing again deletes the earlier withdrawal. Early pay given under the agreement they took back then comes off their pay again, though the new
     agreement covers only the new amount "and nothing else". The Wallet does not offer more early pay while such an amount is out; the route itself still allows it.
  2. Tax is worked out as if all unpaid hours were one pay. With two or more pays' worth unpaid, tax looks too high and the amount on offer too low.

## B9 install and wall tablet, and six checklist rows (24 Dec)

**URGENT, wider than this branch: Next keeps database reads in GET-only routes.** Found when a stopped calendar address still answered. Next 14.2.35 stores `fetch`
answers for up to a year in a route that exports only GET and never touches `cookies()` or `headers()`, even with `dynamic = 'force-dynamic'`. The service-role client uses
that `fetch`. Seen here: `cron/staff-notices` left 20 stored reads after one run. My two routes are fixed with `fetchCache = 'force-no-store'`. By a text search, 236 GET-only
routes use the service-role client, 69 of them crons. Those that also read the login are safe; the rest are not checked one by one. One-line fix for all: give the client in
`src/lib/supabase-lazy.ts` a `fetch` with `cache: 'no-store'`. That file is shared, so it is not changed here. Seen on the dev server only, not on Vercel.

- **Install:** a card on Home (once, "Not now" remembered) and under More. Android gets a button, iPhone the Safari steps, other browsers the menu words. An offline strip on
  every page but Home, which already had one. Wallet added to the icon's shortcuts.
- **Wall tablet (row 43):** its own app (`/staff/kiosk/manifest.webmanifest`): opens on the clock, fills the screen, any way up. The screen stays on. Uses the full width on its
  side. "Clocked in, Sam" clears after 12 seconds. It reloads itself between 3 and 5 am so it picks up fixes, only when idle, connected and with nothing waiting to be sent.
- **Rows 51, 52, 54, clock rules (all off):** how early, short night (the award's rest hours), full break. **Nobody is refused.** The clock says the rule; the person waits, or
  goes ahead and says why, and the owner reads it on the timesheet. A hard refusal would leave worked hours unrecorded. A tap made offline is never held up.
- **Row 56, questions at the clock:** the owner's own yes or no questions, up to four each way, and which answer they want to hear about. A question about health is refused.
  The usual "were you hurt?" is therefore not offered; the screen says to tell the manager in person.
- **Row 82, job lists:** written once; opening goes to the first to start, closing to the last to finish, daily to everyone. Ticks are kept on the shift and survive the owner
  saving the roster. The owner sees today and yesterday on `/staff/setup`. No photo proof on a job, and the till's own audit checks are not joined to it.
- **Row 36, calendar:** a private address with this person's published shifts only: no pay, notes or other names. Shown once, kept as a hash, replaced or stopped by them, and
  dead when they leave. A roster that cannot be read answers 503, so a phone never wipes its copy.
- Row 17 was already met by the notices of batch A (needs the push keys). Rows 47, 48, 49, 75, 93 are not to be built (table (a)).
- Tests: `team2-rules.test.ts` (19), 10 mutations red. Browser: 11 of 11.

## Last five rows: 117, 119, 121, 143, 173 (24 Dec)

**What TEAM-3's New starters already covered.** 119: details with emergency contact, Fair Work statements, signing, bank, tax and super, on a private link. 121: a first-day
checklist, ticked by the owner. 117: a policy signed by someone new, once. **Not covered, built here:**

- **117: folded into TEAM-3's Handbook** (`/dashboard/staff/handbook`, `/staff/portal/handbook`), so there is one list of rules, one read record and one kind of notice ("todo").
  My separate policy pages, storage and notice never shipped and are gone; nothing had been stored in them. The handbook now also: asks everyone again by default when words
  change (the owner can untick it for a small fix, and the record then says they read the earlier words); keeps every earlier wording and every earlier read; ties a read to a
  fingerprint of the exact words; says on both sides that "read" is not a signature; can start from the House rules in New starters and refuses one with a gap left in; says who has
  no staff login; leaves the owner's own staff record off the list; and shows what is left to read on the staff home page. Pages and reads saved before this still count.
- **119, the rest of it:** unfinished paperwork shows on Home with its link, and a person can open their own signed copies (TEAM-3 listed that as not built).
- **121, first days:** the owner's words, a video link, a buddy and a list the new person ticks, from a week before to three weeks after. The buddy is told.
- **143, recipe sign-off:** the owner's table on the Recipes page existed; staff could not see any of it. Off until the owner turns it on. Staff see amounts and method, never cost,
  price or allergens, and tap "I can make this. Watch me"; only the owner signs off. Uses the existing `staff_recipe_training`.
- **173, "Ask about me"** (`/staff/portal/ask`). **No model writes an answer.** Plain rules find the topic and the day; the answer is put together from that person's own roster,
  timesheets, pay slips and leave. Only when the rules cannot place a question does Haiku pick a topic and a day from a fixed list; anything else it says is thrown away.
  Allergens, prices, stock, sales, recipes and other people are refused before any call. Questions are not stored. 15 model calls a person a day.
  **Cost (RULE 11): `team2_ask_me`, +$0.0006/business/day (high $0.0135), an estimate.** No real call has been made.
- One new notice: "A recipe to sign off" (owner), under the same quiet hours.
- `my-payslips.ts`: TEAM-3's own-pay-slips read, moved so Ask and the pay slip page share one copy.
- Tests: `team2-papers.test.ts` and one more in `team3-handbook.test.ts`. Mutations red: 7 on the rows above, 7 on the joined handbook. Browser at 384px: 10 of 10, run again after the join.
- Fixed on the way: dates were cut from a UTC time, so before mid-morning "put up" and "read" showed yesterday. They now show the reader's own day (`dayOf`).
- Limits: the refusals are word lists, so some harmless questions are refused. English only.

## Day line: a third view of the roster (24 Dec)

`/dashboard/staff/roster`, "Day line". The grid and the by-area view are kept. A phone opens on Day line; a wide screen opens on the grid the
first time and afterwards on whichever was used last. No DDL. No AI call: +$0.0000/business/day. Nothing is sent to anyone.

- **People along the hours.** Phone (under 820px): one day, swipe or tap a day, people stacked, whoever starts first at the top. From 820px:
  the whole week slides sideways, names, the open-shift row and the hour strip held still. Break as a gap; a break with no time set is a dotted line.
  Can't-work hours hatched. A shift at another site shows as "Elsewhere". A line marks now.
- **Hour strip.** People on, people needed, and short stretches in words. The need comes from the scheduler itself (`peopleNeeded`), so the strip
  and the auto-built week cannot disagree: cover rules, then recent sales, then the usual minimum of 2. The page says which. Closed days, public
  holidays, days with no opening hours and weeks that are over say they are not known.
- **Who is free.** One list for a stored gap and for a short stretch (`candidatesFor` in `cover.ts`), checked against the shifts on screen. A shift
  is made at least as long as the award's shortest. One tap puts it on the draft.
- **Hours wanted.** `staff_members.custom_fields.wants`, `{person, owner}`. The owner's answer is the one used; the person's is kept and shown beside
  it, and the person sees the owner's. In the auto-built week it is a preference: past their most goes last, under their least goes first. Cover,
  skill and work rules come before it. If the owner chose "lowest cost" or "equal hours", that still comes first and hours wanted only settles ties.
- **Moving.** Mouse drag, or hold then slide with a finger; pull the end to change the length. On a phone: earlier, later, longer, shorter, day before,
  day after, give to. While moving: rest, clash, leave, availability, certificates, 38 hours, hours wanted, cost change. A problem asks before it lands.
  The full award check runs again after each change.
- **Privacy.** The roster says "On leave", or "Away sick" to the owner only. The grid, the clash lines and the price card used to print the kind of
  leave; they no longer do. No phone number is sent with the roster. The owner's call button fetches one person's number when their sheet opens.
- **Also fixed.** An edited shift counted as 0 hours until saved; it now counts its real hours. A manager with the roster permission had no names in
  the grid or the shift form, because the member list is owner only; names and jobs now come from Day line.

Checks: 1,203 tests in the staff folders; 13 mutations, all red in the end (the orderings under "lowest cost" and "past pattern" stayed green
until a test that could fail was written; the "equal hours" ordering has no test of its own); 24 browser steps at 384 and 820. Pictures in `/home/claude/reports/dayline/`. All against a pretend database.
Not run: a real phone, a real tablet, Safari, `next build`, the full suite.

## For batch B, already in place

- A new chat message already raises a notice and a buzz under the same quiet rules (`message|<id>`), so chat needs no second notifier.
- `saveOwnField` / `readOwnFields` is the one way a staff member's own settings are written; `requireOwner()` is the owner-only check.
- `custom_fields.bank_change = { status: 'waiting', asked_at }` already raises the owner notice "asked to change the bank account their pay
  goes to. It does not change until you confirm it." Item 7 writes that key; nothing writes it yet.
- The wall tablet (item 9's kiosk mode) is built: `/staff/kiosk`, PIN, big buttons, offline.
