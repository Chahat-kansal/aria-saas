# The names the bar checks look for

25 Dec 2026. The checks in `scripts/team-bars/checks/` find things on the screen ONLY by these names. Build to them.
A name that is missing makes its bar RED with "not built: <name> not found". Do not rename; if a name is wrong for the design, say so in your report and it is changed here first.

Rules for every name
- `data-testid="<name>"` on the element a person would click or read. Extra facts go in the `data-…` attributes listed.
- Days are `YYYY-MM-DD` venue days. Times are `HH:MM` venue time, 24 hour. Ids are the database ids (staff_members.id, the shift's `id`).
- A count or amount in an attribute is the plain number (`data-count="3"`, `data-minutes="35"`, cents as an integer). Not known = the attribute is `unknown`, never `0`.
- Buttons are real `<button>`s (or links) at least 44px on a phone. On/off state is `aria-pressed`. A menu that needs a second step (a submenu, a sheet) counts as the second click.
- The checks also read the words. An attribute never replaces words on the screen.
- Pages: roster `/dashboard/staff/roster?week=<Monday>`; exceptions `/dashboard/staff/timesheets?week=<Monday>`; one person's timecard `/dashboard/staff/timecard?staff=<staff id>&week=<Monday>` (changed 25 Dec to the address the pay builder is building); pay `/dashboard/staff/payroll`; staff phone `/staff/portal`.

## Roster (lane A, bars 3 to 14)

| Name | On | Attributes |
|---|---|---|
| `roster-tool-row` | the one tool row | |
| `roster-week-prev`, `roster-week-next` | week arrows | |
| `roster-week-range` | the dates shown | `data-from`, `data-to` |
| `roster-preset` | each preset button | `data-preset` = `today` `this-week` `next-week` `last-week` `custom` |
| `roster-date-from`, `roster-date-to`, `roster-date-apply` | custom dates (`<input type="date">` twice, then a button) | |
| `roster-view` | each view button | `data-view` = `person` `area` `day` `weeks`; `aria-pressed` |
| `roster-area-filter` | a real `<select>`; option value = area id, `""` = all areas | |
| `roster-search` | search people `<input>` | |
| `roster-columns` | opens the column chooser | |
| `roster-column-toggle` | each column in the chooser | `data-col` = `hours` `agreed` `diff` `area` `job` `phone` `cost`; `aria-pressed` |
| `roster-sort` | each column heading (one click sorts by it, a second reverses) | `data-col` = `name` or a column above; `aria-pressed`; `data-dir` = `up` `down` |
| `roster-undo`, `roster-redo` | | `disabled` when there is nothing to undo |
| `roster-status-button` | the one publish / save button | `data-state` = `publish` `save-draft` `published`; `data-count` = shifts it will publish |
| `roster-save-state` | anywhere in the tool row | `data-state` = `saved` `saving` `unsaved` |
| `roster-grid` | the scrolling grid | `data-view`, `data-from`, `data-to` |
| `roster-day-heading` | each day in the fixed day row | `data-day`; `data-holiday` = the holiday's name when it is one |
| `roster-open-row` | the first row, open shifts | |
| `roster-person-row` | each person's row | `data-staff-id` |
| `roster-person-name` | the name in the fixed left column | |
| `roster-col` | each column cell in a row | `data-col` (as above), `data-value` = the number shown (hours, signed diff) |
| `roster-cell` | one person on one day (week views); in the open row `data-staff-id="open"` | `data-staff-id`, `data-day`; `data-availability` = `can` `cannot` `part` (left off when the person has said nothing); `data-leave` = `approved` `pending` (left off when none) |
| `roster-cant-work` | the painted "can't work" block in a cell or day lane | `data-staff-id`, `data-day`; words or `aria-label` say the hours |
| `roster-leave-bar` | the painted leave on the row | `data-staff-id`, `data-day`, `data-status` = `approved` `pending` |
| `roster-add` | the "+" in a cell | |
| `roster-usual-shift` | each one-tap usual shift offered after "+" | `data-start`, `data-end` |
| `roster-type-shift` | the box that takes "8-4" then Enter | |
| `shift-chip` | every shift drawn, open ones too | `data-shift-id`, `data-staff-id` (`open` when open), `data-day`, `data-start`, `data-end`; `data-locked="true"` when locked; `data-alerts` = how many rule alerts |
| `shift-alert` | each rule alert on or opened from a chip | `data-shift-id`, `data-rule` = the kind the roster check itself gives (`rest` `min_shift` `day_hours` `week_hours` `meal_break` `on_leave` `certificate` `training` `under_18` `short_notice` `two_places` `cover` `break_time`); the words are the check's own sentence |
| `roster-menu` | the right-click / press-and-hold menu | `data-for` = `shift` `empty` `person` |
| `roster-menu-item` | each item | `data-action`, exactly: shift = `edit` `copy` `cut` `paste` `give` `find-cover` `break` `leave` `unassign` `lock` `comment` `take-off`; empty = `add` `paste` `usual` `leave` `cant-work` `restore`; person = `repeating` `availability` `leave` `leave-balance` `week-outline` `call` |
| `roster-leave-form` | leave given from the grid | |
| `roster-leave-type` (`<select>`, values = staff_leave.leave_type), `roster-leave-whole-day` (checkbox), `roster-leave-from`, `roster-leave-to` (`<input type="time">`), `roster-leave-days` (number: repeat for N days), `roster-leave-save` | its fields | |
| `roster-select` | the tick on a person row (many at once) | `data-staff-id`; `aria-pressed` or `checked` |
| `roster-select-all` | ticks everyone shown | |
| `roster-many-bar` | shown while 2 or more are ticked | `data-count` |
| `roster-many-action` | its buttons | `data-action` = `entry` `move` `copy` `take-off` `leave` |
| `roster-many-form` with `roster-many-kind` (`<select>`: `public-holiday` `meeting` `training` `other`), `roster-many-day` (`<input type="date">`), `roster-many-start`, `roster-many-end` (`<input type="time">`), `roster-many-save` | one entry for everyone ticked | |
| `roster-bottom-strip` | the fixed bottom strip | |
| `roster-strip-count` | each count button | `data-kind` = `open` `not-published` `problems` `leave` `short`; `data-count`; `aria-pressed` while it filters |
| `roster-strip-hours`, `roster-strip-wages` | week totals on the right | `data-value`, `data-target` (number or `unknown`) |
| `roster-drawer` | the drawer above the strip | `data-open` = `true` `false` |
| `roster-drawer-tab` | its four tabs | `data-tab` = `problems` `who-can-come` `hours-wages` `shape`; `aria-pressed` |
| `roster-shape-hour` | Shape tab: one hour of one day for one area | `data-day`, `data-hour` (0 to 23), `data-area` (area id, or `all`), `data-needed`, `data-rostered` (numbers, or `unknown`) |
| `cover-person` | each person in "Who can come" | `data-staff-id`, `data-overtime` = `yes` `no`, `data-cost-cents`; shows phone, hours against agreed |
| `person-card` | the card on hover or tap of a name | `data-staff-id` |

## Timecards and pay (lane B, bars 21 to 29) and the clock (bar 17)

| Name | On | Attributes |
|---|---|---|
| `exceptions-row` | ONE row per person with something wrong in the week | `data-staff-id` |
| `exception-flag` | each flag in that row, in plain words with its amount | `data-kind` = `missed-clock-out` `late-in` `early-out` `long-break` `extra-time` `never-clocked-in` `no-roster` `short-break` `missed-break` `overlap` `no-rate`; `data-date`; `data-minutes` where it has an amount |
| `exception-fix` | the button that fixes that flag (a missed clock-out: this click, then at most one more) | `data-kind` |
| `exception-fix-confirm` | the one further click, if the fix needs one (the finish time is already filled in with the rostered finish) | |
| `exception-open-timecard` | from the row to that person's timecard | |
| `timecard` | one person's week on one screen | `data-staff-id`, `data-from`, `data-to`; `data-locked="true"` once the period is closed; `data-confirmed="true"` once the person confirmed |
| `timecard-day` | each of the 7 days | `data-day` |
| `timecard-rostered`, `timecard-in`, `timecard-out`, `timecard-break`, `timecard-total` | inside a day; a day with two shifts repeats in, out and break in order | `data-value`: rostered `HH:MM-HH:MM`; in and out `HH:MM` (left empty when there is none); break in minutes; total in hours to 2 places |
| `pay-line` | each line of hours by pay type, in a day and in the week's totals | `data-type` = the pay engine's own type (`ordinary` `evening` `early_morning` `saturday` `sunday` `public_holiday` `overtime` `minimum_shift` `missed_meal`) or `leave` (changed 25 Dec from hyphens to the engine's names); `data-day` (left off in the week totals); `data-hours`, `data-rate-cents`, `data-cents` (a number, or `unknown`); the reason in words inside it |
| `timecard-balance` | each leave balance | `data-leave-type` (staff_leave.leave_type), `data-days` (the same figure the person sees in the staff app) |
| `timecard-week-total` | the week's paid hours | `data-hours` |
| `timecard-edit` (opens it), `timecard-edit-in`, `timecard-edit-out` (`<input type="time">`), `timecard-edit-break` (minutes), `timecard-edit-reason`, `timecard-edit-save` | changing a day | `timecard-edit` carries `data-day` |
| `timecard-history-row` | each change kept | words say who, what from and to, and why |
| `timecard-print` | print | |
| `timecard-prev`, `timecard-next` | previous and next person, same week | |
| `timecard-to-roster` | to the roster, same person and week; the roster then marks that row `data-focus="true"` | |
| `roster-to-timecard` | on the focused person row or their menu: back to the same timecard | |
| `split-open` | on the timecard: opens the roster beside it | |
| `split-view` | roster and timecard side by side on a laptop (holds one `roster-grid` and one `timecard`, each at least 500px wide at 1366) | |
| `timecard-confirm` | staff phone, on `/staff/portal/timesheets`: "these hours are right" for a week | `data-week` (Monday), `data-state` = `waiting` `confirmed` |
| `timecard-approve` | on the timecard: the manager approves that person's week | `data-state` = `waiting` `approved` |
| `period-close` | on the exceptions page for a week: closes and locks the pay period that week is in | `data-from`, `data-to`, `data-state` = `open` `closed` |
| `period-close-confirm` | the second click that does it | |
| `timecard-refused` | the words shown when a closed timecard refuses a change | |
| `timecard-correct` (opens it, carries `data-day`), `correction-in`, `correction-out` (`<input type="time">`), `correction-reason`, `correction-save` | a correction after closing | |
| `correction-refused` | the words when a correction is saved with no reason | |
| `correction-row` | each correction kept | `data-day`, `data-old`, `data-new`; words give the reason and which pay it goes into |
| `pay-run-row` | each person in a pay run | `data-staff-id`, `data-hours`, `data-cents` |
| `pay-run-left-out` | the words saying hours were left out because another run already has them | `data-count` |
| `clock-in`, `clock-break-start`, `clock-break-end`, `clock-out` | staff phone clock buttons | |
| `clock-state` | what the clock says now | `data-state` = `off` `working` `on-break`; `data-since` = `HH:MM` |

## The paths the checks take
- After any edit the check presses `roster-status-button` if its state is `save-draft`, then waits for `roster-save-state` = `saved`. Nothing else is pressed to save.
- Add by drag (bar 6, laptop): Day view; mouse down on that person's `roster-cell`, drag right, release. The chip must be there without another click.
- Add on a phone (bar 6): tap `roster-add` in the person's cell, tap the first `roster-usual-shift`.
- Add by typing (bars 12, 13): click `roster-add` in a cell, type into `roster-type-shift`, Enter.
- Move (bar 6): Week by person; drag a `shift-chip` onto another `roster-cell`.
- Copy to 4 other days in 3 actions (bar 6): right-click the chip, click `roster-menu-item` `copy`, then ONE drag across the four `roster-cell`s of the same row (pressed on the first, released on the fourth) puts a copy in each.
- Menus (bar 7): right-click a `shift-chip`, an empty `roster-cell`, or a `roster-person-name`. Every item listed above must be in sight in the menu that opens (right-click + the item = 2 clicks).
- Leave from the grid (bar 8): right-click the chip, `leave`, fill `roster-leave-form`, `roster-leave-save`.
- Many at once (bar 14): tick `roster-select` on several rows, `roster-many-action` `entry`, fill `roster-many-form`, `roster-many-save` once. Each person then has that entry as a shift of their own on that day (its words say what it is, for example "Meeting").

## Timecard and pay paths (bars 22 to 26)
- Change a day (bar 22): `timecard-edit` for that day, fill `timecard-edit-in`, `timecard-edit-reason`, `timecard-edit-save`. The old time, the new time, who and the reason are then in a `timecard-history-row`.
- Three clicks (bar 23): `exception-open-timecard` on the person's `exceptions-row`; `timecard-to-roster`; `roster-to-timecard`. Person and week must survive each, and a reload.
- Close a week (bars 25, 26): the person presses `timecard-confirm` on their phone; the manager presses `timecard-approve` on the timecard; then `period-close` and `period-close-confirm` on the exceptions page. After that the timecard has `data-locked="true"`, `timecard-edit-save` shows `timecard-refused`, and the app's own route `PATCH /api/staff/timesheets/<id>` answers 4xx and changes nothing.
- Stored marks the checks look for: after confirming, the person's timesheets of that week carry a confirmed mark (a column whose name contains `confirm`, or an entry `{ "type": "confirmed" }` in `allowances`). A correction's reason is stored word for word somewhere on the timesheet or in a corrections table the pretend database knows.
- Next pay (bar 26): `POST /api/staff/payroll` for the week after the closed one makes a run whose line for that person names the correction.

## What the checks read from the pretend database
Shifts: `pos_rosters.shifts` (assigned) and `staff_shifts` with `status = 'open'` (open). Leave: one `staff_leave` row per leave. Clock: `pos_timesheets`. Pay runs: `payroll_runs` and `payroll_line_items`. If a builder stores any of these somewhere else, say so before building: the check is changed first, in the open.
Until the new tables in the pay schema request exist in the pretend database's table list (`scripts/phone-pass/column-types.json`), checks that need them are RED with "not built".

## Third batch (bars 1, 2, 9, 10, 11, 15, 16, 18, 19, 20, 28, 29, 30), added 25 Dec

| Name | On | Attributes |
|---|---|---|
| `shift-panel` | the shift panel beside the grid (opened by the menu's `edit`) | `data-shift-id` |
| `shift-part` | each part of the shift, in order | `data-kind` = `work` `break`; `data-min`; `data-job` (the job or area id of a work part) |
| `shift-add-part` | adds a part to the end of the shift being edited | `data-kind` = `break` `job-change` |
| `shift-part-job` | a real `<select>` on each work part: the job (area) it is worked in | |
| `shift-start`, `shift-end` | `<input type="time">` in the panel | |
| `shift-cost` | the shift's cost as it stands | `data-cents` (a number, or `unknown`) |
| `shift-panel-done` | closes the panel, keeping the changes | |
| `pattern-form` | repeating weeks (the person menu's `repeating`) | |
| `pattern-weeks` (`<select>` 1 to 4), `pattern-from-week` (takes the shifts on screen for this person as week 1), `pattern-save`, `pattern-fill` (fills the weeks ahead now) | its controls | |
| `roster-auto-build` | the one button that builds the week; `roster-auto-confirm` if it asks first | |
| `publish-confirm` | the second click, if publishing asks | |
| `notice-warning` | the warning when a published shift is changed inside the notice period | `data-shift-id`, `data-days` = the notice period; names the person |
| `shift-cover-button` | on a chip (in sight on hover, focus or touch): ONE click opens "Who can come" for that shift | |
| `cover-person` (already above) also carries | | `data-hours` (rostered this week), `data-agreed` (or `unknown`); holds `cover-phone` (the number in words) and, on a phone, `cover-call` (a link whose `href` is `tel:` and the number) |
| `requests-open` | in the roster tool row: opens the one inbox | `data-count` = requests waiting |
| `requests-inbox` | the inbox | |
| `request-row` | each waiting request | `data-kind` = `leave` `availability` `swap` `open-shift`; `data-staff-id`; `data-id` |
| `request-balance` | in a leave request: the person's balance | `data-days` |
| `request-others-off` | who else is off on those days, by name | `data-count` |
| `request-approve`, `request-decline` | one tap each, no second step | |
| `whos-in` | "who is in now", on `/dashboard/staff` (the Today tab) | `data-at` = `HH:MM` it was last worked out |
| `whos-in-row` | one per active person, all on that one screen | `data-staff-id`; `data-state` = `in` `on-break` `late` `not-in` `done` `not-today`; `data-late-minutes` when late (clocked in late, or not in yet after the start) |
| `sales-plan` | the plan page, `/dashboard/staff/plan?week=<Monday>` | `data-week` |
| `plan-day` | each of the 7 days | `data-day` |
| `plan-forecast` | the forecast for the day | `data-value` (dollars), `data-source` = `till` `typed` |
| `plan-forecast-input`, `plan-save` | overwrite a day | |
| `plan-actual` | what was sold (past days) | `data-value` (dollars) |
| `plan-hours-needed`, `plan-wage-target`, `plan-hours-rostered`, `plan-cost-rostered` | per day, on the plan page and in the roster drawer's `hours-wages` tab | `data-value` (a number, or `unknown`) |
| `payslip` | a pay slip on screen | `data-staff-id`, `data-run-id` |
| `payslip-leave-balance` | on the pay slip | `data-leave-type`, `data-days` |
| `report-row` | each report on `/dashboard/staff/reports` | `data-report` = `weekly-roster` `daily-team-sheet` `agreed-vs-rostered` `rule-breaches` `short-shifts` `leave-calendar` `unapproved-hours` `timecard-edits` |
| `report-open` | inside a row: gives the file (a download) | `data-format` = `pdf` `xlsx` |

Paths
- A job change (bar 9): menu `edit`, then `shift-add-part` `break`, `shift-add-part` `job-change`, pick another job in the last `shift-part-job`, `shift-panel-done`. The stored shift then has `parts` (work, break, work) and a different `cost_cents`.
- A pattern (bar 10): person menu `repeating`, `pattern-weeks`, `pattern-from-week`, `pattern-save`, `pattern-fill`. It is kept where it is today (`staff_members.custom_fields.pattern`) and fills draft weeks.
- Build the week (bar 11): `roster-auto-build` (and `roster-auto-confirm`), then one `roster-undo` takes all of it back.
- Publish (bar 15): `roster-status-button` in state `publish` (and `publish-confirm`). The stored week is then `published` and each stored shift has `told` = its start and end. (Corrected 26 Dec: this also asked for `status` on each shift, which the app has never written.) A published shift changed and published again keeps `moved_from` with the old times.
- Staff phone (bars 16, 17, 28): no new names; the checks read the words on `/staff/portal` and `/staff/portal/schedule`.
- Pay (bars 28, 29): the app's own routes: `POST /api/staff/payroll`, `POST /api/staff/payroll/approve`, `GET /api/staff/payroll/<id>/payslips`, `GET /api/staff/payroll/<id>/files?kind=stp`, `GET /api/staff/payroll/aba?run_id=`.
- Sales plan (bar 1): a typed forecast is stored in `sales_plans`. Reports (bar 30): each `report-open` must start a download within 3 seconds.
