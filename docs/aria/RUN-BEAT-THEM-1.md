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
