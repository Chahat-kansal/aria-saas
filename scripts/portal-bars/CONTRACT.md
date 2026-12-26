# Names and paths the 20 portal checks look for

For the four builders (safe, leave, shifts, look). The checks find things by `data-testid` and read `data-*` values. Look and layout are yours. If a name below cannot work, say so in your report; do not quietly use another.

**How you are judged**
- 384x832, light, signed in as Tamsin (full time, 38 hours). The login is **not** the owner: the checks change `businesses.user_id` first. When a check needs the manager, it calls the manager's own route as the owner and switches back.
- From stored data **and** from the screen after a reload. A `data-*` value alone is never enough: the same thing must be in the words a person can read.
- Dates are `YYYY-MM-DD`, times are `HH:MM` on the venue's clock, hours are decimal (`7.6`), money is whole cents. In words, either `9 am` or `09:00` will do.
- A "tap" is one press. Typing and choosing in a box are not taps. Opening the page is not a tap.
- Every new route lives where the table says. It works out the person from their login. Old payloads keep working and no field is removed.

## Every page (all lanes)

| Name | What it is |
|---|---|
| `load-failed` | What shows **instead of** the content when a read fails (any 4xx/5xx except 401, or no signal). `role="alert"`. Has the words "could not" and "load". One for each section that failed. Never beside "nothing yet" words or a 0 |
| `try-again` | The button inside `load-failed`. Reads again without reloading the page |
| `save-failed` | The words when a save did not go through (`role="alert"`). Shows within 12 seconds, also when the request simply never answers (weak signal), so every save needs its own time limit. The button works again and what was typed is still there |
| `page-title` | The one `h1` of the page |

While a read has failed, a button that would save that section is missing or `disabled`.

**The 20 pages:** `/staff/portal`, and under it `/schedule` `/timesheets` `/wallet` `/messages` `/chat` `/more` `/details` `/ask` `/papers` `/recipes` `/leave` `/availability` `/documents` `/handbook` `/checkins` `/training` `/loyalty`, then `/staff/payslips` and `/staff/manage`. A page that only sends you to another counts as that other page.

## Safe lane

**Bar 1.** No names. Every route under `/api/staff/portal/**`, plus `payslips/me`, `early-pay/me`, `swap`, `documents/file` and `messages` under `/api/staff/`, is called with a colleague's ids. Each answers 4xx, or 200 with nothing of theirs. No stored row changes. Replying to a message not sent to me answers 403 or 404.

**Bar 2.**

| Name | Where | What |
|---|---|---|
| `login-off` | `/dashboard/staff/<person id>`, in sight without opening a tab | Owner's button. `data-state="on"` when the login works, `"off"` when it does not. First tap |
| `login-off-confirm` | same page | Second tap. Says what stops |
| `sign-out-all` | `/staff/portal/more` | "Sign out of all my phones". First tap |
| `sign-out-all-confirm` | same page | Second tap. Afterwards this phone is at `/staff/login` |

| Route | Body | Does |
|---|---|---|
| `POST /api/staff/logins` | `{ "staff_id": "...", "do": "off" }` or `"on"` | Owner only. Off sets `portal_enabled` to false. Every staff-app address then refuses that login at once |
| `POST /api/staff/portal/sign-out-all` | none | Ends every session of the signed-in person: `auth.admin.signOut(token, 'global')`, or `supabase.auth.signOut({ scope: 'global' })`. The pretend sign-in server honours `/auth/v1/logout?scope=global` and then refuses the old token, as the real one does |

`POST /api/staff/portal/accept-invite` never turns access back on without an open invite: with no invite waiting it answers 403 or 409 and changes nothing. The calendar address answers 404 once access is off.

**Bar 3.** Uses the shared names above. On availability, a failed read leaves no Save button that works.

**Bar 9.**

| Name | Where | What |
|---|---|---|
| `saved-at` | Home and Shifts with no signal | "Saved at 9:41 am". `data-at` = ISO time the copy was made |
| `clock-button` | Home | One button per thing you can do now. `data-action` = `in` `break_start` `break_end` `out` |
| `clock-state` | Home | `data-state` = `out` `working` `on_break` `missed_out`; the state in words |
| `clock-waiting` | Home | Taps kept on this phone. `data-count`. Gone once sent |

The worker stays `/staff-sw.js` with scope `/staff/`. `/api/staff/portal/schedule` is kept as well as `/home`.

## Shifts lane

**Bar 4.** Home, `/staff/portal`.

| Name | What |
|---|---|
| `next-shift` | The answer card, wholly in sight on opening. `data-case` = `today` `this-week` `later` `week-done` `never`. With a shift it also has `data-shift-id` `data-day` `data-start` `data-end`, and in words: the day, both times, the area, the break and who is on |

`week-done` = worked or was rostered this week or in the last four, nothing coming out yet. `never` = no published shift in that time. The two must use different words.

**Bar 5.** `/staff/portal/schedule`.

| Name | What |
|---|---|
| `roster-view` | Buttons, `data-view` = `week` or `month`, `aria-pressed` |
| `roster-earlier`, `roster-later` | Back and forward one week, or one month in the month view. Four weeks each way at least |
| `roster-week` | One section per week shown. `data-week` = its Monday, `data-hours` = the published hours of **that whole week**, also in words |
| `day-cell` | One per day, in both views. `data-day`, `data-kind` = `work` `leave` `cant` `off`. The kind is also in the cell's words or `aria-label`, and each kind has its own shape or mark, not only a colour. A day with both shows `work`, or `leave` once approved |
| `day-details` | Opens in one tap on a `day-cell`. `data-day`. The shift with times, area and break, and who else is on (first names) |

**Bar 6.** `/staff/portal/more`: `calendar-on` (first tap; the second, `calendar-add`, is the link that opens the phone's calendar, with the address in `href`). `calendar-off`. The feed keeps one `UID` per shift id when a shift moves, and never holds pay or a colleague's name.

**Bar 7.** `/staff/portal/messages`.

| Name | What |
|---|---|
| `notice` | One line in the inbox. `data-kind` = `roster` `shift_moved` `shift_removed` `hours_changed` `leave` `open`. The words hold old and new times where something changed |
| `unread-count` | The number, wherever it shows (tab, Home, inbox top). `data-count`. The same everywhere |

**Bar 8.** `clock-button`, `clock-state` as above. `location-why`: shows with the tap when the shop checks location, never on opening the page.

**Bar 10.** On a shift, in `next-shift` and in `day-details`.

| Name | What |
|---|---|
| `shift-cant` | First tap |
| `cant-reason` | Ready reasons, `data-reason`. Second tap: **sends it** |
| `shift-offer`, `shift-swap` | Open the lists |
| `cover-person` | One per person who can take it. `data-staff-id`. Only people who are free, hold the skill the job needs (where a skill has the same name as the shift's job, only people who hold it or have that job), have no certificate that has run out, and break no rule. For a swap also `data-shift-id` |
| `request-waiting` | `data-request-id`, `data-on` = `colleague` or `manager`. Says who by name. Gone when settled |

**Bar 11.** Home and Shifts.

| Name | What |
|---|---|
| `open-shift` | One per shift the person can take. `data-shift-id`, `data-state` = `open` `asked` `got` `missed`, `data-pay-cents` = their own pay for it, also in words |
| `open-ask` | First tap |
| `open-ask-send` | Second tap |
| `open-take-back` | On an asked one |

A shift the person cannot take is not listed. No other shift's words change.

**Bar 12.** `/staff/portal/availability`. The week starts on Monday.

| Name | What |
|---|---|
| `avail-day` | One per weekday. `data-dow` (Sunday = 0, as stored), `data-from`, `data-until` (empty = none), `data-state` = `free` `cant` `part`. Words say it exactly: "Can't work from 5 pm" |
| `avail-from`, `avail-until` | Time boxes of the day that is open |
| `avail-save` | Saves the week |
| `avail-add-date` | Opens a one-off |
| `avail-date` | The date box |
| `avail-date-save` | Saves the one-off |
| `avail-one-off` | One per saved date. `data-day` `data-from` `data-until`, and in words |

Usual week: tap a day, then save, 4 taps or fewer. One-off: 4 or fewer.

## Leave lane

**Bar 13.** `/staff/portal/leave`.

| Name | What |
|---|---|
| `leave-ask` | Opens the form |
| `leave-type`, `leave-from`, `leave-to` | A `select` and two date boxes |
| `leave-part` | Tick for part of one day; then `leave-part-from`, `leave-part-to` |
| `leave-preview` | Shows by itself once the dates are in, before sending. `data-hours` = hours it will use, `data-days`, `data-balance-now`, `data-balance-then` (days on the first day of leave, with approved **and** waiting leave taken off), `data-shifts` = number of shifts affected. All in words |
| `leave-send` | Sends it |
| `leave-error` | Why it was refused, in words. Overlapping dates name the request already there |

| Route | What |
|---|---|
| `GET /api/staff/portal/leave?from=&to=&type=&part_from=&part_to=` | Gains `preview`: `{ hours, days, balance_now, balance_then, shifts: [...] }`. With no query it answers as today |
| `POST /api/staff/portal/leave` | As today, plus `part_from`, `part_to`. Overlap answers 409 |

**Which days count.** Where a published roster exists: the days rostered. Otherwise the person's repeating pattern, else their usual days from the last four published weeks. A public holiday the person would have worked is **not** taken from annual leave. For Tamsin (Monday to Friday, 7.6 hours), Monday to Sunday is 5 days and 38 hours. `staff_leave.days_taken` holds the same figure the manager's screens and the pay slip use.

**Bar 14.** Same page.

| Name | What |
|---|---|
| `leave-request` | One per request. `data-leave-id`, `data-status` = `pending` `approved` `declined` `cancelled` `cancel_asked`, also in words. A declined one shows the manager's reason |
| `leave-cancel` | First tap, on a waiting or approved future one |
| `leave-cancel-confirm` | Second tap |

`PATCH /api/staff/portal/leave` with `{ "id": "...", "do": "cancel" }`. Waiting: it is cancelled at once. Approved: the leave **stays approved**, the manager's `GET /api/staff/requests` lists it (somewhere in the answer: this leave's id and the kind `leave_cancel`), and only the manager can cancel it. Someone else's id: 404.

**Bar 15.** `/staff/portal/timesheets`.

| Name | What |
|---|---|
| `hours-week` | One per week. `data-week` = Monday, `data-hours`, `data-pay-cents` |
| `hours-day` | One per timesheet. `data-sheet-id`, `data-day`, `data-rostered` = `06:00-14:06` or empty, `data-in`, `data-out`, `data-break` (minutes), `data-hours`. All in words |
| `hours-pay-line` | In a day. `data-type`, `data-hours`, `data-pay-cents`. The pay type in plain words |
| `hours-earlier` | Older weeks. Five finished weeks can be reached |

`GET /api/staff/portal/timesheets` gains, on each sheet: `rostered`, `lines`, `changes`.

**Bar 16.** Same page.

| Name | What |
|---|---|
| `timecard-confirm` | Kept as it is today: "These hours are right". `data-week`, `data-state` = `waiting` or `confirmed`. Only once the week has ended |
| `hours-wrong` | "Something is wrong". `data-week` |
| `wrong-day` | One per day, `data-day` |
| `wrong-in`, `wrong-out`, `wrong-break`, `wrong-why` | The right figures |
| `wrong-send` | Sends it |
| `hours-claim` | What was sent, on the day it is about. `data-state` = `waiting` `fixed` `kept` |
| `hours-change` | One per change by the manager. Old, new, who and why in words. `data-from`, `data-to` |

`POST /api/staff/portal/timesheets` with `{ "wrong": { "week_start", "day", "in", "out", "break_minutes", "why" } }`. The manager sees it on `/dashboard/staff/timesheets?week=<Monday>` as an `exception-flag` with `data-kind="staff_says_wrong"` in that person's `exceptions-row`, with the times asked for in words. A change by the manager clears `staff_confirmed_at`.

**Bar 17.** `/staff/payslips`.

| Name | What |
|---|---|
| `newest-payslip` | On Home: first tap. Opens the newest slip or the list with the newest open |
| `payslip` | One per slip. `data-run-id`, `data-state` = `paid` or `not_paid`, `data-gross-cents`, `data-net-cents`, `data-open` |
| `payslip-line` | Every line of money. `data-kind` = `ordinary` `penalty` `allowance` `leave` `tax` `deduction` `super` `net` `gross`, `data-cents` |
| `payslip-leave` | The leave balance. `data-days` |
| `payslip-pdf` | One tap: a link or button that answers a real PDF |

`GET /api/staff/payslips/pdf?run_id=...` answers `application/pdf`, only for the person's own line. "Paid" only when `payroll_runs.status` is `paid`; approved but not paid says "Not paid yet". Nothing in the app sets `paid` today: say in your report how a run gets there. No penalty line under 2 cents. Family and domestic violence leave reads as ordinary hours or "Leave", never by name.

## Look lane

**Bar 18.** `/staff/portal/messages` is the one list.

| Name | What |
|---|---|
| `inbox-item` | One per chat, notice or must-read. `data-kind` = `chat` `notice` `must_read`, `data-id` (never the same twice). A `notice` line has both its `notice` element inside and this name outside |
| `must-read-done` | "I have read this", `data-id` |
| `shift-job` | On a shift (Home and Shifts): a real checkbox. `data-task-id` |

The manager sees who has not read it on the handbook page they already have.

**Bar 19.** `/staff/portal/details`, `/staff/portal/documents`, and every page.

| Name | What |
|---|---|
| `my-mobile`, `details-save` | Contact details, saved at once |
| `money-waiting` | Shows after a bank or super change: it waits for the owner |
| `cert-add`, `cert-type`, `cert-expiry`, `cert-photo`, `cert-save` | 4 taps or fewer. `cert-photo` is the file input |
| `cert-warning` | A certificate that ends within 30 days. `data-days` |
| `language` | A `select` on `/staff/portal/more`. Values `en` `zh` `vi` `hi` `ne`. Kept for the next visit |

The main 6 pages: Home, Shifts, Hours, Leave, Inbox, Wallet. In another language no English word from the app's own text is on the screen: names, areas, jobs, chat words and typed notes are left alone and carry `translate="no"`. `html lang` changes with it.

**Bar 20.** All 20 pages: one `page-title`, one heading font and size; text 14px or more, 13px for tab labels; tap targets 44px high or more; every box has a label; nothing cut or wider than the screen with the root text size doubled (so use `rem`, not `px`, for text); contrast 4.5 to 1. Home's `next-shift` within 2 seconds on slow 4G, on a production build, on a phone that already has the app's files (the very first open is printed beside it). The bottom menu's words may not run into each other with the text doubled.

## As built (26 Dec), where it differs from the above

The checks look for these. What each bar asks is unchanged.

| Bar | Contract | Built, and looked for |
|---|---|---|
| 2 | `POST /api/staff/logins`, `/portal/sign-out-all` | `POST /api/staff/<id>/access` `{ on }`; `DELETE /api/staff/portal/session` |
| 8 | `location-why` | The sheet "Before you clock" |
| 13 | `leave-type`, `leave-part*`, `leave-error`; preview on `GET leave` | Found by their labels and "Part of it"; the alert in the sheet; `GET /api/staff/portal/leave/preview`; `data-balance-today` |
| 14 | `data-leave-id`, `leave-cancel-confirm`, `cancel_asked`, kind `leave_cancel` | `data-id`, `leave-cancel-yes`, stays `approved` and says "You asked your manager to cancel this", kind `leave-cancel` |
| 15 | everything on `hours-day`, `hours-pay-line` | `hours-day` > `hours-sheet` (`data-in` `data-out` `data-break`) and `hours-line` (`data-cents`); a week opens with "Show each day" |
| 16 | `hours-wrong`, `wrong-day`, `wrong-in`, `wrong-out`, `hours-change`, flag `staff_says_wrong` | `timecard-wrong`, the day's button, `wrong-start`, `wrong-finish`, `hours-changes`, `exception-note` kind `wrong`; `POST /api/staff/portal/timesheets/wrong` |
| 17 | `payslip*`, `payslips/pdf?run_id=`, status `paid` | `my-payslip*`, `payslips/me/pdf?run=`, "Mark as paid" (`POST /api/staff/payroll/<id>/paid`). The lines have no names, so the sum is made from the app's own answer and every amount must be on the screen |
| 19 | five languages | Six are built (Arabic too); the bar still judges zh, vi, hi and ne |
