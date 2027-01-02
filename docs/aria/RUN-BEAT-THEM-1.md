# RUN — BEAT-THEM-1 (2 Jan 2027)

Four mechanics seen in other industries, rebuilt as our own. Plans: the doc "Aria Beat-Them Plans". Branch `beat-them-1` from main `94cd1e3`.
Not merged, not live. No DDL, no production writes, no messages sent, no AI calls (+$0.0000/business/day).

| phase | what already existed | what is new | where it opens |
|---|---|---|---|
| 1 Table shuffle | waitlist, free-table checks | finds the fewest bookings to move so a refused party fits (at most 3), moves them on a press, all or none, Undo | Bookings > Waitlist |
| 2 Rain plan | weather tips in words | hourly rain for the shop's address, brings outdoor bookings in, lists who to ask with a message to copy, wet-day takings beside dry ones | Bookings > Calendar and List |
| 3 Markdown that learns | fixed percent by rule, near-expiry list | smallest discount that cleared the item, owner's lowest margin, last night's result | POS > EOD Markdown; staff stock app > Fresh > Markdown |
| 4 Real shops like yours | tax office ranges | opt-in group figures, hidden until 8 other owners share the same figure | Dashboard > You and shops like yours |

## Decisions
- All four keep their settings in `agent_settings` (`table_moves`, `markdown_learning`, `peer_sharing`). No new table.
- A booking moves only if Aria seated it herself. That is recorded from this release on, so **bookings taken before it never move**, nor do ones typed in by staff.
- D17 (markdowns): nothing changes until the owner types a lowest margin. Aria sets no default. Offers to regulars are NOT built.
- MOAT-4 (pooling): off until the owner presses "Share and compare". Stopping deletes the figures at once.
- The founder said "build all of them now" on 2 Jan 2027. That was read as yes to building D17 and MOAT-4, not as yes to going live.

## Gates
tsc 0 (full) · build exit 0 with types and lint checked separately (`BENCH_BUILD=1`): the build's own type step needs more memory than this 8 GB machine has · canon rail pass · vitest: see the commit.
Mutation checks, each red then put back: chosen table ignored; rain hour off by one; floor ignored; small group shown.
Screens rendered at 375 px in Chrome with sample data: no errors, no overflow.

## Not checked
- No signed-in browser and no real forecast call: this machine cannot reach either. `check:live` was not run.
- Two people pressing at the same second: the moves are checked again after they are made and put back on a clash, but they are separate writes. One database step would close that last gap (DDL).

## Found
- FIXED, in the function being changed: the markdown rules screen saves Sunday as 0, the staff app looked for 7, so Sunday rules never showed there.
- `cron/industry-benchmarks` already pools weekly sales figures across customers **without asking them** (shown from 5 businesses; the table holds 0 rows today). Not touched. Founder decision: put it behind the same yes?
- Open-Meteo's page lists commercial use under a paid key. Aria already used the free address in several places. The rain plan uses a paid key when `OPEN_METEO_API_KEY` is set; the older callers do not.
- The peer comparison names "shops in your group" by kind only, not by size.

# BEAT-THEM-2 (2 to 3 Jan 2027, same branch)

The founder asked whether the four beat their direct rivals. They did not all. Three were upgraded. Still not merged, not live, no DDL, no AI calls (+$0.0000/business/day).

| upgrade | rival it answers | what is new |
|---|---|---|
| Table shuffle by itself | SevenRooms, OpenTable | Owner's choice, default "Ask me". On "by itself" the booking page, website chat and phone offer a time that looks full when up to 3 others can move, and move them as the booking is taken. Put back if the booking fails. Only where Aria picks the table. Nobody within an hour of their time. |
| Markdown by the minute | Wasteless | For items that go tonight: leave it, start small, keep, go lower, or stop, from what usually sells between now and closing on this weekday, what is left, and the speed since it was marked. Staff press "I marked it down"; a markdown rung at the till counts too. |
| Rain plan: orders and roster | nobody found doing both | Changes a DRAFT order line by the rainy day's own difference only. One shift on a DRAFT roster may end 1 or 2 hours sooner (two others stay, still three hours long, rainy hours at least 20% down over 5 or more wet days). Published roster: a message to ask instead. Owner only. Each has Undo. |

Fixed from BEAT-THEM-1: the move log kept a guest's name as its label, outside the reach of a privacy deletion. It now keeps "a party of 6".

Gates: tsc 0 · build 0 (`BENCH_BUILD=1`, types and lint apart) · canon rail pass · vitest by the pre-push hook. Mutations red: guests not put back; pace ignored; two-stay-on ignored.

Not done: joining two tables for one party (a booking holds one table: DDL) · Canopy and phone screens · the order changes read `pos_purchase_order_items` only, so a draft built on the order page (`pos_purchase_order_lines`) is not in them · weather and local events in the markdown · three hours as the shortest shift is our own guard, not award advice.
Not checked: signed-in browser, real forecast, `check:live`, a real shop's figures. The live data has 1 discounted sale line, so markdown timing has almost nothing to learn from yet.

# PROOF (3 Jan 2027) — the real app, clicked through

A production build ran on this machine against a real Postgres with the live table structure and functions (516 tables, no live data), real PostgREST, and Chrome signed in as an owner. Stand-ins: sign-in, the weather answer (in the documented shape) and the text provider (caught, nothing sent). Clock set to a Sunday afternoon.

18 steps passed: refused when full · asked-first stays refused · staff make room and book · undo refused while in use · undo · by itself on the booking page · booked online and others moved · waitlist held and texted · rain card with the real roster · brought inside · draft order · draft roster · all undone · markdown starts small, waits, goes lower · no price changed · sharing on and off.
Four groups booking one time at once, eight rounds: no table given twice.

Found by it and fixed:
- **Already live before this branch:** when the last table went to somebody else in the same moment, the guest was told "confirmed" and nothing was saved. The database answers with an empty booking, which was read as a booking.
- The rain card counted `staff_shifts` only, so a roster saved the usual way showed as nobody rostered.

Still not proven: a real forecast (the address cannot be reached from here), row security (the test database had none; these routes check the shop themselves), the staff stock app's own button, and a real shop's trading.

## The race, and the one database step
Four groups at one time: with moving and booking as two steps, one table went out twice in 1 of 8 rounds. `ddl-pack/36_move_bookings_atomic.sql` does both in one step with the tables locked. With it: 30 rounds, 120 tries, 30 guests told "booked", 30 bookings saved, no table twice.
**36 is NOT applied.** It needs the founder's yes. Until then "Make room by itself" refuses to switch on and says so, and a person's press works the older way (steps 1 to 5, 9, 10 and 13 passed without the function too).

Went live without the call to 36: the schema rail refuses code for a function that is not in the live database, and it is right to. `src/lib/bookings/move-in-one.ts` says "not there" until then; the version that calls it is `ddl-pack/36_move-in-one.ts.txt`. To finish: apply 36, add it to `scripts/db-shape/functions.json`, swap that file in.

# BEAT-THEM-3 (3 Jan 2027) — the founder: "yes fix everything build everything prove everything"

| what | how |
|---|---|
| Making room by itself can be turned on | `move_bookings_atomic` applied to the live database (20270102153430), the founder's yes. Called from `src/lib/bookings/move-in-one.ts`. Still off in every shop until its owner turns it on. |
| The rain plan changes orders made on the order page | `pos_purchase_order_lines`: by the item, or whole cases with one always left. A case of unknown size is left alone. |
| Weekly group figures ask first | `cron/industry-benchmarks` holds only shops whose owner pressed "Share and compare". It held 0 rows before. |
| A paid weather key | With `OPEN_METEO_API_KEY` every forecast uses the paid address (`src/lib/weather-address.ts`). Without it nothing changes. Address lookup is not changed: a paid address for it could not be confirmed. |
| The staff app's Markdown tile | It opened the expiring list; the markdown screen was only behind Production. Found by the walk-through. |
| The reports check on the live site | `tests/e2e/05-reports.spec.ts` matched two headings ("Reports", "All reports"). The page was right. |

**Proven on the live database**, rolled back, nothing left behind: refused when full; a clash refused and nobody moved; the large table freed and booked from the booking page, website chat, phone and by staff; no table twice; an old plan refused; another shop refused. `anon` and signed-in users cannot call the function.

The slowdown of 3 Jan, 1:55 to 2:16 am: the test suites on GitHub visit the live site on every push to `main`, and several overlapped. OWNER-ONLY made them take turns. The database has 224 MB of shared memory and 60 connections.

Not done: joining two tables for one party (a booking holds one table: needs a database change and its own yes) · Canopy and phone screens · weather and events in the markdown.
