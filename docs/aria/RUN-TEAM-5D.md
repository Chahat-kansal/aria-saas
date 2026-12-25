# RUN — TEAM-5, batch 2, part 3: shift tools, repeating weeks, time off from the roster (25 December 2026)

Branch `team-5`, on top of `6b89e334`. Not pushed. No database change. No message sent. No new dependency. No LLM call: +$0.0000/business/day.

## The three things to know
1. **Tap any shift, in any view, and one sheet does everything to it.** Before, Week and 4 weeks opened an older form.
2. **Repeating weeks fill drafts only.** Saving one fills 4 weeks. Carrying on by itself each day is a switch, off until you turn it on.
3. **Time off put on the roster is ordinary approved leave** in the same table as the Leave page, and it does come off the person's balance.

## What was built
| | |
|---|---|
| Parts | Work and breaks in one shift, each with its own time and area. Staff see them in their app |
| Copy or repeat | Any day over four weeks, for them or someone else. A week staff can see is left alone, and that is said |
| Swap | Says who takes what, and why it would not work |
| Move to open shifts | Takes the person off and offers the shift. Owner only |
| Absent | Whole shift or part of it, a reason, onto their leave record if wanted, and an open shift for the gap. It can be undone |
| Lock | Cannot be moved, given away, swapped by staff or drafted over until it is unlocked |
| Comment | Staff read it on the shift |
| Repeating weeks | 1 to 4 weeks that go round, from a date and maybe to one. A shift changed by hand stays changed; one taken off stays off |
| Time off | Whole days or part of a day. A whole shift stands empty so it can be filled; part of one is cut back |
| Who changed it | Each save of a week, by whom. Why someone is away is never in it |

## How it fits with what was there
- Auto rostering used to skip any week with shifts on it, so a pattern would have stopped it. It now keeps patterns and locked shifts and builds around them.
- Absent shifts cost nothing, count for no hours, and are not in the message sent when a week is published.
- Changes to a published week that are still waiting keep their locks and parts, and keep an absence marked since.
- A manager needs both rights (approve leave, edit the roster) to put time off on, and never for themselves.

## Left out
"Offer a gap to one person" from the older branch had no screen, so it was not brought over.

## Mutation checks
28 of 28 turned a test red. Two stayed green at first (parts, and a copy for the same person); both were gaps in the tests, now closed.
A test helper did not understand one kind of query, so the daily filler was never really running in one check. Fixed, and the check now proves it ran.

## Browser runs, pretend shop, 384px and 1280px
`team5d-flow.mjs`: 21 of 21 at both sizes. In the first run "who changed it" passed on the sheet's title while the list was still loading; the check now waits for a real entry, and the rerun passed.
The rerun was before one last server fix (`762febc3`: recording the history can never fail a save that worked).
Not run again since the shift sheet was rewritten: the batch 1, auto rostering and wide schedule scripts.

## Not tested, not done
- The founder looked on 25 December and finds the schedule still low level next to OneTeam, above all adding a shift. How it feels to use is the next piece of work, from a written spec. This run is about what it can do.
- Not opened as a real user on the live app. No text or email was sent.
- A part-day absence on a shift that runs past midnight can only cut the hours before midnight. The screen says so.
- If time off is cancelled later on the Leave page, the empty shift stays marked until "Undo absent" is tapped.
- "Who changed it" starts from now; older changes were never recorded.

## Gates
On `762febc3`: tsc 0 errors, vitest 7,927 of 7,927, build exit 0, eslint and canon rail clean.
The first full run had 6 failures, all one fault: the new history could turn a saved publish into an error before staff were told. That is what `762febc3` fixes.
