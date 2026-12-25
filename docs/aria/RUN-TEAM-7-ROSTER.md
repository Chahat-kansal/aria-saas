# RUN — TEAM-7, lane A: the roster, bars 3 to 16 (25 December 2026)

Branch `t7-roster`, on top of `461ae72f` (the safe save), with `t7-seed` merged for the 35-person shop and the bar checks. Spec: `SPEC-7-ROSTER.md`. Not pushed. No database change. No message sent. No new dependency. No LLM call: +$0.0000/business/day.

## Where it stands
Steps (1) layout and density and (2) cells, chips, board look are built. Steps (3) to (7) are not started. Numbers and what is still wrong are in the step sections below, filled in from real runs only.

## The three things to know
1. **The week by person is now a grid of cells, 26px a row.** The name column and the day row stay put. The old hour-by-hour week is still there: What to show, "Wide hours in the week".
2. **One 44px tool row replaced the title, the status sentence, the links row, the week toolbar and the schedule's own button row.** A 32px strip is fixed at the bottom. The cards that used to sit in a long column under the schedule are in a drawer above the strip.
3. **Dragging a shift to another day or person does not work in the new grid yet.** It still works in Day view and in Wide hours. That is step (3).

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
| Days fit the width | A day is at least 124px, so at 1366px the week scrolls 60 to 90px sideways | The bar check needs the week to scroll to prove the name column is pinned, and a wider day lets a chip say "7 am to 4 pm". From about 1440px wide, or with the app's side menu folded, all seven days fit. Flagged for a decision: one number (`GRID.day`). |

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

On a phone nothing is fixed in place yet: the tool row wraps to two or three lines and the drawer's cards are in the page, one under the other, as before. Phone is step (7).
