# RUN — TEAM-6, parts A and B: the shift line, and drawing on the schedule (25 December 2026)

Branch `team-5`, on top of `5a5bfa61`. Spec: SPEC-6-FEEL. Not pushed. No database change. No message sent. No new dependency. No LLM call: +$0.0000/business/day.

## The three things to know
1. **You draw a shift where you want it.** Press and drag on someone's row and it is on the draft when you let go. The old form is gone.
2. **There is no "apply".** The panel works on the real shift, the row moves with it, and Undo goes back up to 60 steps. Staff still see nothing until you save and publish.
3. **Parts C to F are not started:** the right-click menu, a slimmer top bar, more people on a screen, speed with 60 people, and the drawer.

## Moves to add an ordinary shift
| How | Moves |
|---|---|
| Drag on a row (phone: hold, then drag) | 1 |
| Click or tap an hour: the shop's usual length from there, kept inside the time they are free | 1 |
| Tap a day in Week (phone) or 4 weeks, then a usual shift | 2 |
| The same shift on another day | 1 more tap |

## Where each old control went (nothing was dropped)
| Old | Now |
|---|---|
| Add shift form: person | The row you draw on; "Give it to someone else" in the panel, best first with cost and reason, and a name search |
| Form: start, finish | Drag either end, or type in the two time boxes |
| Form: break minutes, break time | Drag the break or either edge of it. Tap the bar, then "Break here"; tap a break, then "Take the break out" |
| Form: area, notes, jobs to do | Area and Job boxes; "Add a comment or jobs to do" |
| 15 min earlier, later, shorter, longer | Drag, or the arrow keys |
| Day before, Day after | The arrows either side of the name |
| Give it to someone, Take it off | On the panel |
| Swap, Copy or repeat, Lock, Mark absent, Move to open shifts | Panel, More |
| Parts and break | The line itself: tap a part for its area, "+" on the bar splits it, "+" beside an end adds an hour |
| Repeating weeks | Panel, More, Every week; and on the person as before |
| Undo absent, Find cover, Unlock | On the panel when the shift is absent or locked |
| Fix buttons on a problem | On the panel, under the problem |
| Plain grid when the schedule cannot load | Opens the same panel |

New: a job can be picked for a shift. The old form always used the person's own job.

## Decided here
- Usual shifts are times used at least twice in this week and the saved templates, with the last one you placed first. Never made up.
- A click where someone is not free places nothing and says so. Drawing there still works, and the panel says what is wrong.
- A break's edge drags down to 15 minutes. Typed start and finish times are kept to the minute.
- A job belongs to the whole shift; an area can be set for each part. That is how shifts are stored now.

## Found by using it, and fixed
- **Undo sometimes did nothing.** It had stored the new week instead of the old one.
- A break's edge could be dragged to 5 minutes, off the quarter hour (found by 4,000 random drags).
- Opening the panel cut off the morning in Day view. The day now shrinks to fit.
- The two floating chat buttons covered the panel. They wait until it is closed.

## Checks
- **Mutations:** 18 tried. 17 turned a test red. The other was a line that did nothing, now removed.
- **Clock change days:** paid hours match what the server counts. Both count by the clock on the wall, so a shift across the change itself is an hour out from the hours really worked. That was so before and is not changed.
- **Browser, pretend shop:** `team6-flow.mjs`, real touches at 384x832 (13 of 13) and a real mouse at 1366x768 and 1440x900 (14 of 14 each). The phone run was before the last fix, which is for wide screens only.
- Every picture was looked at.

## Not done, not tested
- The older browser scripts (batch 1, 5B, 5C, 5D) still tap the old sheet and have not been moved over. They should be, after part C settles the controls.
- Not tried on a real phone. The buzz at each hour cannot be tested here.
- Not smooth enough yet on a big team: the whole schedule redraws as you drag in the panel. That is part F. Drawing on a row moves only the new bar.

## Gates
Parts A and B: tsc 0 errors, vitest 7,946 of 7,946, build exit 0, eslint and canon rail clean.
