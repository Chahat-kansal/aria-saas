# RUN — TEAM-7, lane A: the roster, bars 3 to 16 (25 December 2026)

Branch `t7-roster`, on top of `461ae72f` (the safe save), with `t7-seed` merged for the 35-person shop and the bar checks. Spec: `SPEC-7-ROSTER.md`. Not pushed. No database change. No message sent. No new dependency. No LLM call: +$0.0000/business/day.

## Where it stands
All seven steps are built. Bar results from real runs are in the table at the end, with the build each one ran on.

## The three things to know
1. **The week by person is a grid of cells, 26px a row, all seven days in sight at 1366px.** Shifts are dragged, copied, pasted, typed or brushed onto days. A right click (or press and hold) opens a menu on a shift, an empty day or a person.
2. **Undo now survives a save.** The page read its own save back, saw harmless differences and threw the undo steps away, so nothing could be taken back after any save. A week Aria built is taken back with one press, and that is stored too.
3. **People needed is still known for the whole shop only, not per area.** Bar 13 stays red on that part. It needs one new column, `pos_staffing_rules.area_id` (uuid, can be empty, points at `staff_areas`). Not added.

## Decided here, away from the frozen spec (each one for a reason)
| Spec | Built | Why |
|---|---|---|
| Rows 30px compact | 26px | At 1366x768 the roster area is 660px tall under the app header (48px) and the Team tabs (60px), neither of them mine. 44 + 28 + 32 + an open-shifts row leaves room for 17 rows of 30px. 20 people need 26px. The spec's own target (20 in sight) wins over its row height. |
| Left column 250px | 140px name, then 42 to 88px per column | Name, hours, agreed, difference and area cannot be read in 250px. With the four default columns it is 362px. |
| "Dimitrios K." shortened | Full name, cut with "…" when too long | The full name stays in the row for search, screen readers and the bar check. Hover shows it whole. |
| Chips stacked if two | Side by side in compact rows, stacked in roomy rows | Stacking in a 26px row would make that row taller and push people off the screen. |
| "7-4" compact | "7-4" for a day shift, "9p-5a" when it is not the ordinary day shape | A night fill shift written "9-5" reads as nine to five. |
| Can work painted green | Only for people who have told the shop when they can't work | Someone who has said nothing is not known to be free. Their cells stay paper. |
| Board look everywhere | The new grid, tool row and strip only | Day view, 4 weeks, the shift panel and every sheet still use the dark colours. The sheets have a fixed dark background, so turning the page light under them would make their words unreadable. |
| Days fit the width | A day is at least 101px, so all seven fit at 1366px. On a narrower window the week scrolls under the pinned name column | Settled after the first pictures: the owner should see the whole week. |
| 250px left column | Name 132px, then slim columns for hours, agreed, difference and area | Same reason as above, tightened so the seven days fit. |
| (not in the spec) | A tray of the shop's usual shifts, 78px, on the right | It keeps the app's two round floating buttons off the last day, and gives something to drag from. |

## Where each old control went (nothing was dropped)
| Old | Now |
|---|---|
| Page title "Roster Builder" | Not on screen. Kept as a heading for screen readers. |
| Status sentence ("Published. Your staff can see this week…") | The words on the one status button, its hover, and the first line of its menu. Still read out by screen readers. Strip: "Not published". |
| Site picker | First thing in the tool row, when there is more than one site. Still asks before leaving unsaved changes. |
| Week ‹ › and the date range | Tool row, same place. |
| (new) presets | Press the date range: Today, This week, Next week, Last week, Four weeks from here, custom dates. |
| Copy last week | Tool row, copy button, first item. |
| Draft with Aria | Tool row, star button. The draft panel drops down under the tool row. |
| Save draft | The status button says "Save draft" while there are unsaved changes. Also in its menu. |
| Publish (N shifts) | The status button says "Publish N shifts" or "Publish changes". Also in its menu, so publishing with unsaved changes still works as before. |
| Roster rules | More menu. |
| Plan break times | More menu. |
| Drop my changes | More menu, when there are saved changes staff cannot see. |
| Take it back from staff | More menu, when the week is published. |
| Who changed it | More menu, once the week is saved. |
| Clear the week | More menu. |
| "Rules, breaks and more" / "Fewer choices" (phone) | The More button. |
| Day / Week / 4 weeks | Tool row: Week, By area, Day, 4 weeks. |
| What to show (columns, order, groups, filters, wide hours) | Tool row, lines button. The same sheet. One new column: Diff. |
| + Open shift | More menu, first item (owner). Also the "+" in an empty cell of the Open shifts row. |
| Undo, Redo | Tool row. Ctrl+Z and Ctrl+Shift+Z as before. |
| "Showing … only. Show everyone" | Amber "Show everyone ✕" button in the tool row. |
| Day tabs in Day view | Same row, slimmer (30px). |
| Week by hour, fitted to the screen | Replaced by the grid. The hour-by-hour week is What to show, "Wide hours in the week". |
| "Short on Monday…" sentence and the short boxes under each day | Strip: "People short N", which opens the first short day. The boxes themselves are still in Day view and Wide hours. They are no longer above the people. |
| Open shifts, pinned row | First row of the grid. It scrolls away with the people. |
| Aria's "what I built" card | Drawer, Aria. |
| Aria's reasoning banner | Same, a thin line above the tool row until dismissed. |
| Hours and wages by day | Drawer, Hours and wages. Week total on the right of the strip. |
| Cost card | Drawer, Hours and wages. |
| Type a roster | Drawer, Type it. Also More menu. |
| What is moving the sales forecast | Drawer, Hours and wages. |
| Rule check and wage target | Drawer, Problems. Count on the strip. Mark with a count on each chip. |
| Print for the wall | Drawer, Problems (as before, under the rule check), and More menu. |
| Templates button and panel | Tool row, copy button: load, delete, save week as template. |
| Availability button and table | Drawer, Availability. Also More menu. |
| Load warning and Try again | Same, a thin line above the tool row. |
| Double-booked / unavailable / on leave warnings | Drawer, Problems, above the rule check. |
| Plain grid when the schedule cannot load | Same, under the tool row. |
| Toast | Same. |
| (new) | Search people. Area filter in the tool row. Sort by a click on any column heading. Roomy rows and Dark roster in the More menu, remembered. |

## Steps (3) to (7)
| Step | What it does |
|---|---|
| (3) Add, move, copy | Drag a shift to another day or person; hold Ctrl or Alt to copy. While dragging, each row says Free, Leave, Can't, Rest. Ctrl+C, X, V. A copy goes on several days with one drag along a row. "+" on an empty day offers usual shifts or a typed one ("8-4", "7:30-3"). What could mean two shifts is asked about, not guessed. |
| (3) Menus | Shift: edit, copy, cut, paste, give, find cover, make it open, break, leave or absent, lock, comment, take off. Empty day and person have their own. |
| (4) Shift parts | Work, break and change of job on the shift panel. The cost shows only when it is known. |
| (4) Patterns | A pattern can be filled again without bringing back a shift that was taken off. |
| (5) Open shifts, needs | Open shifts are the first row. The Shape tab counts people on per hour, whole shop and per area; short hours are amber. |
| (5) Who can come | A drawer tab: who is free, their hours, overtime, cost, and one button to give it. |
| (6) Many people | Tick rows, then one bar: one entry, move, copy, leave, take off. |
| (6) Alerts | A mark on the chip and a list in the drawer. Changing a published shift inside the notice period says so, by name and days. |
| (7) Publish | One sheet to confirm, in place of the browser's box. |
| (7) Phone | Two tool rows, then a list of people for the day. The rest is behind the dots. |
| Timecard | Sent from a timecard: the person's row is ringed and a line above the week has "Back to the timecard". "Beside the roster" on the timecard opens both side by side on a laptop. |

## Faults found and fixed on the way
- A shift changed while a save was on its way was put back without a word. It is kept now, and still shows as unsaved.
- A slow re-read could put an older week back on the screen after a later save.
- Undo was lost after every save (above). If another manager's shift arrives with a save, the undo steps take it in, so undoing never removes it.
- A shift in two areas was counted twice in the by-area week. It is one shift now, with a faint second mark.
- An empty week offered no usual shifts. They come from the two weeks before as well.
- A quick mouse click on a menu item could do nothing.
- The arrow beside Publish was cut off at 1366px.

- When Week opened beside the shift panel, the shift just drawn slid under the day headings and could not be dragged (bar 6).
- A shift that leave had turned into an open shift was still drawn on the person's row (bar 8).
- The week builder could add shifts but not lengthen them, so in a week with public holidays people stayed 5 hours short of their contract (bar 11).

## Bars, from real runs only
"Before" means the run was made before the last fixes, so it does not prove them. The joined run decides.

| Bar | Last result | What changed since |
|---|---|---|
| 3, 5, 7, 12, 14 | Green, joined branch | |
| 4, 9, 10 | Green, check builder's run | |
| 6 laptop | Red (moved, but one row off) | Scroll and edge-scroll fixed. Not run again. |
| 6 phone | Green on this branch, red on the joined branch, which had older code | |
| 8 | Red, two conditions | Chip on the row fixed, not run again. Leave missing from the pay line is in the pay code. |
| 11 | Red, four conditions | Undo and short hours fixed, not run again. See below for the other two. |
| 13 | Red: need per area is not recorded | Needs `pos_staffing_rules.area_id`. |
| 15 | Red, early run on older code | Publish sheet built since. Not run again. |
| 23 | Not run on this code | Way back and side by side built. |

Parked, bar 11: a person whose first-aid certificate has run out is still rostered and flagged. Leaving them off is the owner's decision. The locked shift differs from what was stored before the build; the likely cause is the save filling in its cost, not confirmed.

Gates at the last code commit: tsc 0, 329 test files and 4,683 tests green, lint clean on the changed files. No production build was made of this last code. Not pushed.

## Round 2 (26 December)
- **Certificates.** Aria's build leaves off anyone whose certificate has run out, from the day after it runs out, and says so by name with the reason. The owner can still put them on, and the roster check flags it. Nothing in the app records which work needs which certificate (only a single open shift can ask for one), so this follows the roster check's own rule: any certificate on file that has run out, the newest of each kind, counts for all of that person's work. That includes a driver's licence.
- **Locked shifts.** Three things rewrote a locked shift on every save: it was priced again, its fields were tidied, and empty answer fields were added. An untouched locked shift on a draft is now stored byte for byte as it was. The cost kept on that one shift can be out of date; the week's total is worked out from today's prices. On a published week the shift is still rewritten, because staff answers are kept on it.
- **Overtime past the week's hours.** The cost card, the rule check, the save, the build, typed changes, "who can come", swaps, patterns and the sales plan all count the week with the pay run's own function. Full-time, part-time past agreed hours, casual and long days give the same total to the cent. Published shifts at another site count when the page says which site it is on.
- **Copy last week.** The feature was there, in the copy button's menu. The test looked for the old button, and read its number from the pop-up message. Both are fixed. The Publish label had lost a space ("140shifts"), which was a real fault in the page's words.

Gates: tsc 0. Whole suite 8,907 of 8,910. The three red are rules tripped by the pay lane's files and the reports page: `timesheets/timecard/route.ts` reads its query without a schema, `ConfirmWeek.tsx` calls fetch directly, and `reports/page.tsx` is still on the raw-fetch list though it is finished. No browser run and no production build this round.

## Round 3 (26 December)
Measured on the 35-person shop in memory, with bar 11's own sums (`roster-big-shop.test.ts`), for three weeks: a full one, one with two public holidays, an ordinary one.
- **Agreed hours, both ways.** Never more than 2 over; within 2 under, or the owner is told who and why. All 20 people judged are within 2 in all three weeks. Approved leave takes a fifth of the week off the target for each day.
- **Night fill gets nights.** Read from each person's last four weeks (two shifts in three while the shop is shut, at least three of them). They get their own nights and times, never a day shift. Someone who has fewer than three night shifts on record is treated as a day person.
- **Areas.** Every built shift carries the person's usual area from the last four weeks, or the area whose need it fills. None on record: none is guessed.
- **Leave asked for.** Other people go first. If nobody else can, they stay on and it is said by name and day. Nobody is put on such a day only to make up hours.
- **Open shifts.** Every hour still short becomes an open shift: whole hours, three or more. Building again replaces that list, Undo puts the old one back, the owner's own open shifts and any that somebody has asked for are not touched. Staff do not see them, and are not told, until the week is published; then one notice a week, not one a shift. In the full week that is 64 open shifts, because night staff no longer fill daytime holes.
- **Certificates.** `work-papers.ts` is the one rule for the build, the roster check, the owner's stop and who is free. First aid, RSA, food safety, working with children, forklift and the like keep someone off. A driver's licence, ID, visa, work rights and vaccination are said on the check and block nothing. Not recognised: said, blocks nothing.
- **Alerts.** Rest, leave, shortest shift, long day and meal break are worked out in the page by the same check, then the server's answer takes over. The test holds the two to the same words. Speed in a browser not measured.
- **Needs by area.** Works with and without `pos_staffing_rules.area_id`. Roster rules offers an area once the column is there; the Shape tab compares each area that has a rule and says unknown for the rest.
- **Press and hold.** Timed by the press and the release, not by a timer a busy phone may run late.
- **Wage target.** The strip and the Problems sentence read the sales plan. Nothing on the roster page works one out for itself.

Gates: tsc 0. Whole suite 8,990 of 8,993; the three red are in the pay and day lanes' files. No browser run, no production build.

## Round 4 (26 December)
- **Visas and work rights stop again.** This replaces the round 3 "Certificates" line. A visa, work permit, VEVO or work-rights paper that has run out keeps the person off Aria's build, shows as a breach on the roster check, and holds a publish when the owner's "certificate has run out" stop is on. Driver's licence, ID, passport and vaccination are still only flagged.
- **A draft over a published week.** The open shifts Aria puts up wait with the other changes. Staff see them, and are told, only after the next publish. The test is the time the open shift was made against the time the week last went out. Open shifts staff can already see stay up, are not opened twice, and count as cover in the next build. "Drop my changes" takes off the waiting ones only.
- One limit: an open shift staff can already see is no longer taken down by a new build. The owner takes it off by hand.

## Round 5 (26 December): Undo at once, and a quicker opening
- **Undo of a build.** The server took the 66 open shifts down 41 ms after the press. The screen only took open shifts from the next full read of the week, which took 0.9 s and was started again by each save, so they stayed for about 2 s. Now a build, its Undo and its Redo change the open shifts on screen at once (`open-on-screen.ts`, the same rules as the store), and a read that set off earlier cannot put them back. If the store fails, the owner is told and the week is read again.
- **Saves go in order.** A Redo pressed while its Undo was still being stored could be lost: both were sent at the same time. They now wait for each other, and Publish and a new build wait for both.
- **Opening the week.** The grid waited for what each hour needs, which reads weeks of sales. It is now an answer of its own (`&part=needs`), asked for after the first shifts are drawn. Until it lands, "People short" shows three dots, not 0. On the pretend 35-person shop: 419 ms for the whole answer, 17 ms for the grid's part (middle values).
- The draft panel's chart library (about 400 kB, 118 kB sent) and the timecard are fetched after the grid is up. The team list and the outlook card no longer go first either.
- The reads behind the grid go together where they went in turn.
- Not measured in a browser.

## Round 6 (26 December): two from the phone pictures
- **Words on a day bar.** The whole text is measured in the font on screen. It sits on the bar if it fits, else beside it, else the rule word is left off, else the times are shortened.
- **"38 people".** The count was of rows. By area, somebody who works in two areas has two rows. Each person is now counted once, on the phone and the laptop, from one function. Open shifts were never in it.

## Round 7 (26 December): last list before it goes live
- **False "changed with no notice".** The check compared the times a person was told, stored with seconds, with a shift cut to minutes. There is now one rule (`toldKey`, `wasTold` in roster-check.ts), to the minute, for the check, for who still has to hear, and for what publishing stores. Weeks already stored with seconds read right.
- **Many open shifts.** The open row stays one line. A day shows the times that can be read, those somebody has asked for first, and "+N" for the rest. "+N" opens the day's list. On four weeks and the phone's week: two, then "+N", which opens the day.
- **Press and hold.** The menu is drawn under the finger that is still down. The click at the end of that press landed on the menu's own items, and Edit opened the shift. The end of a press that opened a menu is now dropped until the next press, wherever it lands. The phone's own long press, coming just after ours, no longer shuts the menu. Found by reading and shown in jsdom, not on a phone.
- **First draw.** Counted on the real page in jsdom with the 35-person shop: rows drawn 175 times as a week opened, now 47 (35, then the ones with a problem). Hours short were counted by reading every shift time again for each quarter hour, and are now read once. The drawer's cards are drawn after the week, and the draft panel's chart script is fetched 1.5 s later. No browser time measured.
