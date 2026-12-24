# RUN — TEAM-5, batch 1 (25 December 2026)

Branch `team-5`, on top of TEAM-4 (`5b41fd25`). Not pushed. No database change. No message sent. No LLM call.
Batch 2 material (unbuilt, untested) is on `team-5-features`: do not merge it.

## The three things to know
1. **Writing to staff can no longer text everybody by accident.** Somebody has to be picked. Texting the team says how many people, and asks again.
2. **Saving a published week no longer hides it from staff.** Staff keep the week as it was; the changes wait until Publish.
3. **The hours files now pay weekends, evenings and holidays.** They were hours times the base rate, so they did not match the timesheets page.

## The eight fixes
| | It was | Now |
|---|---|---|
| 1 | Send with nobody picked texted the whole team. A till login could do it too | Pick one person, everyone in the app, everyone by text as well, or a notice. The server refuses a message with nobody named, and refuses a text unless the number it was shown still matches. **Owner only** (tighter than before) |
| 2 | "Save draft" on a published week turned it back into a draft, and it left every staff phone | The published copy stays. Changes are kept beside it (`agent_settings`, `roster_pending`). The page says Published or Draft. New: Drop my changes, Take it back from staff |
| 3 | A shift past midnight could not be saved, and templates broke it | It finishes the next morning, on the form, in templates and on the manager's page |
| 4 | The pay run's own page (check, super, STP, accountant files) had no link | Linked from the list |
| 5 | The downloads used the base rate, UTC days, active staff only, and 0.00 for no rate | Same award figures as the timesheets page, venue days, people who left. "no rate" in words, named, and left out of the total |
| 6 | The till's roster page was a second, separate roster | Opens the one roster |
| 7 | A manager's Save could publish, or hide, the week without saying | Saves as a draft and says what staff can see |
| 8 | Sales an hour divided 30 or 90 days of sales by 7 days of hours, and read 2,000 sales at most | Same days for both, every sale read. Sales with no staff name are counted apart |

## One of everything
- **Wages:** Today had two weekly wage figures, now one. The roster's strip shows the cost card's own award figures by day, "unknown" when a rate is missing, and no dollars for a manager who may not see pay.
- **Approving timesheets:** one place, the check at the top. "Approve all" and the button on each line are gone; approving clean ones together and the rest one by one is still there.
- **Writing to staff:** one page. Announcements opens it with "A notice that stays up" picked.
- **Logins:** People, Logins: one list of who has the staff app, the till and the stock app. A match by name only says so.
- **Old pages** `/staff-portal`, `/staff/portal/loyalty`, `/staff/payslip/<id>`, `/pos/timesheets/roster` open the working page.
- **Schedule:** the three views are still three. Nothing was removed; joining them is a later batch.

## Mutation checks
17 of 17 turned `team5-fixes.test.ts` red, one at a time: no recipient taken as everyone; SMS count not checked; SMS without being asked; any login may send; another business's person; draft hides the week; publish leaves changes waiting; wall print shows unpublished; an old copy overwrites a swap; take-back ignored; overnight finish on the same day; base rate only; no rate as 0.00; waiting hours paid; formula in a cell; hours over other days; guessing between two people with one name.
Fixes 4, 6 and 7's screen half are held by reading the source, which is weaker; the browser pass pressed 4 and 6.

## Tests changed, and why
- `roster-one`, `team3-sites`: they held the fault in fix 2 as correct behaviour.
- `phone-audit-5`: it looked for the second set of wage tiles. `dictation`: the two message boxes are one.
- `team-nav`: **it had never run** (it imported a screen file the test runner cannot read). The menu list is now its own file and the test runs. `performance` also had no tab title and used an old purple; both rails were red before this batch and are green now.

## Found, not changed
- `/print/payslip/<id>` can have a payslip **written by a language model** when there is no template (`/api/documents/generate`). Payslips should come from the pay run's figures only. Needs a decision.
- 1,735 of 1,810 live sales have no staff name, so Performance will be nearly empty until the till records who served.
- Sending the first message creates a staff record for the owner, as before.
- `src/app/dashboard/staff/pos-users` and `inventory-team` stay as the pages where a login is changed.

## Gates
GATES_HERE
