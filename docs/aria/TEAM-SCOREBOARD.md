# Team scoreboard

Written by `node scripts/team-bars/run.mjs --md docs/aria/TEAM-SCOREBOARD.md` from a real run. Do not edit by hand: run it again.

- Run on 2026-12-26 (venue day), code at commit `bb38b638`, against the 35-person pretend shop (`SHOP=big`, week of 2026-12-21). No real database was touched.
- The app ran on the development server, which is slower than the built app. Every time below is from that server, unless the line names another build or branch in brackets.
- GREEN needs every pass condition of the bar proved at every size it is judged at, from stored data and from the screen after a reload, and the check must go red when one thing is deliberately broken. NOT WRITTEN counts as red.
- "Goes red when broken" is yes only when the whole check, as it is now, ran to its end at every size and turned red on its deliberate break. A check that stops at a missing name is "not yet", whatever an earlier version of it proved.

**28 green, 2 red, 0 not written, of 30.**

| Bar | Result | Goes red when broken | Measured | What it is |
|---|---|---|---|---|
| 1 | GREEN | yes | laptop (t7-live e792575d, production build): forecast with no typing on 7 of 7 days; overwrite stored: yes; last week's actual right on 7 of 7 days | Sales forecast per day appears with no typing, from the till |
| 2 | GREEN | yes | laptop (t7-live e792575d, production build): needed known 7 of 7, wage target known 7 of 7, rostered right 7 of 7; live on the roster: yes, 1.0 s | Each day shows hours needed and a wage target, with rostered hours and cost against them, live |
| 3 | GREEN | yes | laptop (t7-live e792575d, production build): 20 of 35 people in sight without scrolling (needs 20); week opened in 1.90 s, middle of five (needs under 2 s); row shows name, area, rostered hours, agreed hours, difference; name column fixed, day row fixed; sorts by 5 of 5 | At 1366x768 at least 20 people show without scrolling, each with name, area, rostered and agreed hours and the difference |
| 4 | GREEN | yes | laptop (t7-live e792575d, production build): 4 conditions tried: views, presets, custom dates, area filter, columns kept after a reload, five sort headings | Day, week, 4 weeks and custom dates, with presets (today, this week, next week, last week) |
| 5 | GREEN | yes | laptop (t7-live e792575d, production build): can't work painted on 62 of 62 person-days, approved leave on 6 of 6, before any shift | Availability and approved leave are painted on every row before the first shift is added |
| 6 | GREEN | yes | laptop (t7-live e792575d, production build): added in 633 ms (needs under 3 s); moved in one drag: yes; 4 of 4 copies in 3 actions (needs 3 or fewer). phone (t7-live e792575d, production build): added in 904 ms (needs under 3 s) | Add a shift in one drag in under 3 seconds |
| 7 | GREEN | yes | laptop (t7-live e792575d, production build): 24 of 24 menu items reachable in 2 clicks | Every right-click item from your videos (empty time, a shift, a person) is reachable in at most 2 clicks |
| 8 | GREEN | yes | laptop (t7-live e792575d, production build): leave rows stored: Zara 1, Ravi 1; open shifts made: 2 of 2; on the timecard: yes; in pay: 11 h, $319.00 | From the roster, give someone leave on a day (whole day or hours, repeat for N days) |
| 9 | GREEN | yes | laptop (t7-live e792575d, production build): parts stored: work, break, work, work; cost 26100 to 24469 cents | A shift can hold work, a break and a change of job, and the job change changes the cost |
| 10 | GREEN | yes | laptop (t7-live e792575d, production build): weeks ahead filled: 3, 3, 3 (needs 3, 3, 3); after a one-off change and a refill: 2, 3, 3 (needs 2, 3, 3) | A 1 to 4 week repeating pattern per person fills future weeks |
| 11 | GREEN | yes | laptop (t7-live e792575d, production build): 152 shifts built in 6.0 s; rules broken 0; outside 2 h of agreed 0; on leave 0; hours short 0 | One button builds the week: no rule broken, everyone within 2 hours of agreed hours, nobody on leave rostered, every needed hour covered or shown as an open shift |
| 12 | GREEN | yes | laptop (t7-live e792575d, production build): rest alert in 337 ms, leave alert in 186 ms (each needs 1 s or less) | Breaking a rule shows a named alert on that shift within a second, in words |
| 13 | GREEN | yes | laptop (t7-live e792575d, production build): open row right; rostered per hour by area right for 35 of 35; people needed by area known for 35 of 35 (the bar needs all); whole shop: rostered right 7 of 7 hours, needed right 7 of 7; live while editing: yes, 445 ms | Open shifts sit in a top row |
| 14 | GREEN | yes | laptop (t7-live e792575d, production build): one entry reached 5 of 5 people in stored data and 5 of 5 on screen | One entry for many people at once (a public holiday, a meeting) |
| 15 | GREEN | yes | laptop (t7-live 43e90781, production build): published 3 shifts; warning: yes (7 days); person told the new time: yes | Publishing tells each person their shifts |
| 16 | GREEN | yes | laptop (t7-live e792575d, production build): 5 of 5 coming shifts in words; next week says 38 hours, this week 38 hours (each is 38). phone (t7-live e792575d, production build): 5 of 5 coming shifts in words; next week says 38 hours, this week 38 hours (each is 38) | Staff see their shifts and hours on their phone, in words |
| 17 | GREEN | yes | laptop (t7-live e792575d, production build): clocked in 07:27, break 62 s, out 07:30: stored in 07:27, out 07:30, break 1 min, 0.04 h. phone (t7-live e792575d, production build): clocked in 07:43, break 62 s, out 07:46: stored in 07:43, out 07:46, break 1 min, 0.04 h | Clock in and out with breaks |
| 18 | GREEN | yes | laptop (t7-live e792575d, production build): 14 people offered, 0 who cannot come; phone right 14, hours right 14, agreed right 14 of 14. phone (t7-live e792575d, production build): 14 people offered, 0 who cannot come; phone right 14, hours right 14, agreed right 14 of 14 | Find cover: from a shift, one click opens who can come, with phone number, hours against agreed hours, whether it causes overtime, and cost |
| 19 | RED | yes | laptop (t7-live e792575d, production build): inbox held 4 of 4 stored requests; availability: cannot be asked as production is today; one tap approved: yes; balance and others off shown: yes. phone (t7-live e792575d, production build): inbox held 4 of 4 stored requests; availability: cannot be asked as production is today; one tap approved: yes; balance and others off shown: yes | One requests inbox: leave, availability, swaps, open shifts, each with the balance and who else is off |
| 20 | GREEN | yes | laptop (t7-live e792575d, production build): 35 rows, 35 in sight; late minutes right: yes; updated by itself: in 27 s. phone (t7-live e792575d, production build): 35 rows, 9 in sight; late minutes right: yes; updated by itself: in 27 s | Who is in now: all 35 on one screen, minutes late shown, updating by itself |
| 21 | GREEN | yes | laptop (t7-live e792575d, production build): 12 of 12 seeded problems shown; missed clock-out fixed in 2 clicks: yes; one row per person with amounts: 8 of 8. phone (t7-live e792575d, production build): 12 of 12 seeded problems shown; missed clock-out fixed in 2 clicks: yes; one row per person with amounts: 8 of 8 | Exceptions: one row per person with plain-word flags and amounts, including people rostered who never clocked in |
| 22 | GREEN | yes | laptop (t7-live e792575d, production build): 5 of 5 days right; fits one screen: yes; pay types add to 37.64 of 37.63 h; balance 13.99 against 13.99; edit kept: yes | The timecard: one person's week on one screen |
| 23 | GREEN | yes | laptop (t7-live e792575d, production build): 3 clicks (needs 3); kept: timecard, roster, timecard; next and previous: yes | Exception to timecard to roster and back in 3 clicks, person and week kept, with next and previous person |
| 24 | RED | yes | laptop (t7-live e792575d, production build): right pay type on 5 of 5 days; lines add up on 5 of 5; 8 of 8 lines complete; public holiday line: yes; overtime line: yes; weekly overtime: 7.71 of 7.71 h; Fair Work comparison: not possible yet | Any day's hours are split into ordinary, evening, Saturday, Sunday, public holiday and overtime, each with rate and reason, and match Fair Work's own pay calculator |
| 25 | GREEN | yes | laptop (t7-live e792575d, production build): confirmed 5 of 5, approved 5 of 5, period closed; change to a closed record answered 409 | Staff confirm, the manager approves, the period is closed and locked |
| 26 | GREEN | yes | laptop (t7-live e792575d, production build): no-reason refused: yes; old finish kept: yes; correction shown: yes; in the next pay: yes | A correction after closing keeps the old value, needs a reason, and appears in the next pay |
| 27 | GREEN | yes | laptop (t7-live e792575d, production build): 0 timesheets paid twice; 1625.95 of 1625.95 approved hours in pay lines; second run answered 422 | Hours can only be paid once |
| 28 | GREEN | yes | laptop (t7-live e792575d, production build): balance 14.5 then 12.5 after 2 days of leave (needs 12.50), then 12.68 after 37.81 approved hours against 20 agreed (needs +0.18); pay slip 12.68 against phone 12.68 | Leave balances build up and come down, and the balance staff see equals the pay slip |
| 29 | GREEN | yes | laptop (t7-live e792575d, production build): 35 pay lines for 35 people; 35 complete pay slips; bank file 35 payments; tax office file made | A full pay run: pay slips with every line the law lists, bank file, and the tax office file ready |
| 30 | GREEN | yes | laptop (t7-live e792575d, production build): 8 of 8 reports give a real file, 8 of 8 inside 3 s (slowest 1.4 s); team sheet: 1 page, 35 of 35 names | Eight reports open in under 3 seconds as PDF or Excel: weekly roster, daily team sheet on one A4 page at 35 people, agreed against rostered hours, rule breaches, short shifts, leave calendar, unapproved hours, timecard edit history |

## What is behind each written check

### Bar 1: GREEN

Sales forecast per day appears with no typing, from the till. Any day can be overwritten. Last week shows forecast beside actual.

**laptop (1366x768): GREEN.** forecast with no typing on 7 of 7 days; overwrite stored: yes; last week's actual right on 7 of 7 days

- ok, stored data: 8 weeks of till sales are stored, and no forecast has been typed: 8257 sales, 0 typed forecasts
- ok, stored data: the typed forecast for Wednesday is stored: {"id":"afb97b9f-0000-4000-8000-000000000011","business_id":"11111111-1111-4111-8111-111111111111","outlet_id":"33333333-
- ok, on screen after a reload: next week shows a forecast for each of the 7 days with nothing typed, near what the till took on that weekday: 7 of 7 days within 35% of the four-week average (Monday 16923.99, average 15996)
- ok, on screen after a reload: after a reload Wednesday shows the typed figure and says it was typed; the other days are still from the till: Wednesday 12345 (typed)
- ok, on screen after a reload: last week shows what was really sold each day, to the dollar, beside a forecast: actual right on 7 of 7 days; forecast shown on 7 of 7
- must go red: went red as it must (the typed forecast is deleted from stored data after it was saved): 2 things turned red

### Bar 2: GREEN

Each day shows hours needed and a wage target, with rostered hours and cost against them, live.

**laptop (1366x768): GREEN.** needed known 7 of 7, wage target known 7 of 7, rostered right 7 of 7; live on the roster: yes, 1.0 s

- ok, stored data: this week's rostered hours are stored for each day: 87.4, 97.1, 127.3, 150.3, 123.7, 111.8, 94.3
- ok, on screen after a reload: each of the 7 days shows hours needed and a wage target, as numbers: needed known on 7 of 7, wage target known on 7 of 7
- ok, on screen after a reload: each day shows the rostered hours that are stored, and a known cost: rostered hours right on 7 of 7 days; cost known on 7 of 7
- ok, on screen after a reload: the roster drawer shows the same wage target for the day as the plan page: drawer 4873.47, plan 4873.47
- ok, on screen after a reload: the roster drawer shows the same rostered hours for the day as the plan page: drawer 111.8, plan 111.8
- ok, on screen after a reload: adding a 4-hour shift moves the day's rostered hours up by 4 and its cost up, with no save or reload: 111.8 to 115.8 hours in 1.0 s; cost 6922.97 to 7202.97 in 1.1 s
- must go red: went red as it must (40 stored shifts of this week are taken away after the expected hours were read): 1 thing turned red

### Bar 3: GREEN

At 1366x768 at least 20 people show without scrolling, each with name, area, rostered and agreed hours and the difference. Name column and day row stay fixed. Sort by any column in one click. A week opens in under 2 seconds.

**laptop (1366x768): GREEN.** 20 of 35 people in sight without scrolling (needs 20); week opened in 1.90 s, middle of five (needs under 2 s); row shows name, area, rostered hours, agreed hours, difference; name column fixed, day row fixed; sorts by 5 of 5

- ok, stored data: 35 people and the week of about 150 shifts are stored: 35 people, 146 shifts
- ok, on screen after a reload: all 35 stored people have a row on the roster: 35 rows
- ok, on screen after a reload: at least 20 people rows wholly in sight without scrolling: 20 of 35 in sight (a row is 26px tall)
- ok, on screen after a reload: each row shows the name: 35 of 35
- ok, on screen after a reload: each row shows the area or areas the person is rostered in: 35 of 35 rostered people
- ok, on screen after a reload: each row shows the rostered hours stored for that person: 35 of 35
- ok, on screen after a reload: each row with agreed hours shows them: 23 of 23
- ok, on screen after a reload: each row whose rostered and agreed hours differ shows the difference, over or under: 4 of 4
- ok, on screen after a reload: one click on a heading sorts by it, for name, area, rostered hours, agreed hours and difference: all five
- ok, on screen after a reload: the name column stays fixed when the week is scrolled sideways: fixed over a 337px scroll (in a 1000px wide window)
- ok, on screen after a reload: the day row stays fixed when the people are scrolled down: fixed over a 382px scroll
- ok, on screen after a reload: the week opens in under 2 seconds: 1.9 s, the middle of five opens (2.74, 2.28, 1.75, 1.90, 1.89 s)
- note: Cut short with dots on screen: 0 names, 24 areas. The full words are in the row but a person cannot read the end of them.
- note: The time is from asking for the page to the first person row and the first shift being drawn.
- must go red: went red as it must (10 of the 35 people are dropped from what the screen is sent): 3 things turned red

### Bar 4: GREEN

Day, week, 4 weeks and custom dates, with presets (today, this week, next week, last week). Filter by area. Choose and sort the columns.

**laptop (1366x768): GREEN.** 4 conditions tried: views, presets, custom dates, area filter, columns kept after a reload, five sort headings

- ok, stored data: this week and last week are stored with about 150 shifts each: this week 149 (open shifts included), last week 150
- ok, on screen after a reload: the columns chosen (area and difference on, job off) are still chosen after a reload: area on 35 rows, difference on 35, job on 0
- ok, on screen after a reload: week view shows Monday to Sunday and every stored shift of the week: 2026-12-21 to 2026-12-27, 149 shifts drawn
- ok, on screen after a reload: day view shows one day: 2026-12-26 to 2026-12-26
- ok, on screen after a reload: 4 weeks view shows 28 days: 2026-12-21 to 2027-01-17
- ok, on screen after a reload: week by area shows every stored shift of the week: 149 different shifts drawn (149 chips)
- ok, on screen after a reload: "last week" shows last week and its stored shifts: 2026-12-14 to 2026-12-20, 150 shifts drawn
- ok, on screen after a reload: "next week" shows next week: 2026-12-28 to 2027-01-03, 0 shifts drawn
- ok, on screen after a reload: "this week" comes back to this week: 2026-12-21 to 2026-12-27
- ok, on screen after a reload: "today" shows today and its stored shifts: 2026-12-26 to 2026-12-26, 23 shifts drawn
- ok, on screen after a reload: custom dates show exactly those dates and their stored shifts: 2026-12-22 to 2026-12-24, 68 shifts drawn
- ok, on screen after a reload: filtering by Night Fill leaves exactly the people rostered there: 7 rows
- ok, on screen after a reload: one click on a heading sorts by that column, and a second click reverses it: name, hours, agreed, difference, area: all five in order both ways
- must go red: went red as it must (20 stored shifts of this week are taken away after the expected numbers were read): 4 things turned red

### Bar 5: GREEN

Availability and approved leave are painted on every row before the first shift is added.

**laptop (1366x768): GREEN.** can't work painted on 62 of 62 person-days, approved leave on 6 of 6, before any shift

- ok, stored data: next week has no shifts yet, and availability and approved leave are stored for it: 0 shifts, 62 person-days of can't work for 23 people, 6 person-days of approved leave
- ok, on screen after a reload: the week on screen is empty: no shift has been added: 0 shifts drawn
- ok, on screen after a reload: every stored can't-work day is marked on that person's row, whole day or part: 62 of 62
- ok, on screen after a reload: each of them is painted as a can't-work block, not only marked: 62 of 62
- ok, on screen after a reload: nobody is painted as can't work on a day they did not say: 0 cells
- ok, on screen after a reload: every day of approved leave is painted on that person's row, with the word: 6 of 6
- must go red: went red as it must (the stored availability of 8 people and the approved leave are wiped after the expected picture was read): 3 things turned red

### Bar 6: GREEN

Add a shift in one drag in under 3 seconds. Move it in one drag. Copy it to 4 other days in 3 actions.

**laptop (1366x768): GREEN.** added in 633 ms (needs under 3 s); moved in one drag: yes; 4 of 4 copies in 3 actions (needs 3 or fewer)

- ok, stored data: next week is empty before anything is added: 0 shifts
- ok, stored data: one drag adds a shift, and it is stored for that person and day with the times on the chip: 1 on screen, 1 stored (10:30 to 14:15)
- ok, stored data: the shift was there in under 3 seconds: 633 ms
- ok, stored data: one drag moves it to another person and day, same times, and that is what is stored: stored for Al Reyes on 2026-12-30 at 10:30
- ok, stored data: copied to 4 other days in 3 actions, and all 4 copies are stored with the same times: 4 of 4 copies stored, 5 shifts for Al in all, 3 actions
- ok, stored data: what was added is still stored at the end: 5 shifts stored
- ok, on screen after a reload: after a reload the shifts are on the right person's row, with the time in words: 5 on Al's row, the first reads "10:30-2:15 ! Checkouts & Service Desk Al"
- must go red: went red as it must (every shift stored for the week is taken away after it was saved): 2 things turned red

**phone (384x832): GREEN.** added in 904 ms (needs under 3 s)

- ok, stored data: next week is empty before anything is added: 0 shifts
- ok, stored data: after "+" a usual shift is offered, so the second tap adds it: offered
- ok, stored data: the shift is added, and it is stored for that person and day: 1 on screen, 1 stored (07:00 to 11:00)
- ok, stored data: the shift was there in under 3 seconds: 904 ms
- ok, stored data: what was added is still stored at the end: 1 shifts stored
- ok, on screen after a reload: after a reload the shifts are on the right person's row, with the time in words: 1 on Zara's row, the first reads "7 to 11 am"
- must go red: went red as it must (every shift stored for the week is taken away after it was saved): 2 things turned red

### Bar 7: GREEN

Every right-click item from your videos (empty time, a shift, a person) is reachable in at most 2 clicks.

**laptop (1366x768): GREEN.** 24 of 24 menu items reachable in 2 clicks

- ok, stored data: a draft week with one unlocked shift is stored to work on: 1 shift, not locked
- ok, stored data: Lock, two clicks from the shift, is stored on that shift: locked: true
- ok, on screen after a reload: after a reload the shift says it is locked: marked locked, reads "6-12 Checkouts & Service Desk Locked"
- ok, on screen after a reload: every item for a shift is in the menu a right-click opens (12 items): 12 of 12
- ok, on screen after a reload: every item for empty time is in the menu a right-click opens (6 items): 6 of 6
- ok, on screen after a reload: every item for a person is in the menu a right-click opens (6 items): 6 of 6
- must go red: went red as it must (the stored shift is unlocked again after it was saved): 2 things turned red

### Bar 8: GREEN

From the roster, give someone leave on a day (whole day or hours, repeat for N days). Their shift becomes an open shift. The leave shows on their row, then on the timecard, then in pay.

**laptop (1366x768): GREEN.** leave rows stored: Zara 1, Ravi 1; open shifts made: 2 of 2; on the timecard: yes; in pay: 11 h, $319.00

- ok, stored data: before: three shifts stored, and neither person has leave that week: 3 shifts, no leave
- ok, stored data: Zara: ONE approved annual leave row covering both days: annual 2026-12-30 to 2026-12-31, approved
- ok, stored data: Zara no longer has those two shifts: 0 still hers
- ok, stored data: each became an open shift with the same times: 2 open shifts on those days (there were 3 open before)
- ok, stored data: Ravi: one leave row for Friday that holds the hours 9:00 to 12:00: {"from":"2027-01-01","to":"2027-01-01","days":0.55,"notes":"Part day 09:00 to 12:00"}
- ok, on screen after a reload: the leave shows on Zara's row on both days, in words, and her shifts are gone from it: Wed 1, Thu 1 leave bars; 0 working shifts on her row
- ok, on screen after a reload: the two open shifts are in the open row on those days: open row has chips on 2026-12-30, 2026-12-31, 2027-01-01
- ok, on screen after a reload: Ravi's part-day leave shows its hours on his row: reads "Leave 9a-12p"
- ok, on screen after a reload: the leave shows on Zara's timecard for Wednesday, as leave hours: 5.5 leave hours
- ok, stored data: a pay run over that week pays Zara the two days of leave: the hours the timecard shows, and dollars: her line pays 11 h of leave, $319.00; the timecard shows 5.5 h a day
- must go red: went red as it must (the stored leave rows are deleted after they were saved): 6 things turned red

### Bar 9: GREEN

A shift can hold work, a break and a change of job, and the job change changes the cost.

**laptop (1366x768): GREEN.** parts stored: work, break, work, work; cost 26100 to 24469 cents

- ok, stored data: a plain 8-hour shift with no break and one job is stored to work on: 1 shift, no parts
- ok, stored data: the stored shift holds work, a break, and work in another job: work 225 (Fresh Produce), break 30, work 120 (Fresh Produce), work 105 (Night Fill)
- ok, stored data: changing the job changed the cost, and both costs are known: $261.00 before, $244.69 after
- ok, on screen after a reload: after a reload the panel shows the same parts as stored, in order: work 225, break 30, work 120, work 105
- ok, on screen after a reload: the cost shown after a reload is the changed one: shows 24469
- note: The chip reads "2p-10p Fresh Produce"; jobs stored: Fresh Produce, Fresh Produce, Night Fill.
- must go red: went red as it must (the stored shift is put back to one plain part after it was saved): 3 things turned red

### Bar 10: GREEN

A 1 to 4 week repeating pattern per person fills future weeks. A one-off change does not break it.

**laptop (1366x768): GREEN.** weeks ahead filled: 3, 3, 3 (needs 3, 3, 3); after a one-off change and a refill: 2, 3, 3 (needs 2, 3, 3)

- ok, stored data: before: Ines has 3 shifts next week, none in the three weeks after, and no pattern: 3, then 0, 0, 0; no pattern
- ok, stored data: the pattern is stored: 1 week, 3 shifts: 1 week, 3 shifts
- ok, stored data: the three weeks ahead each hold her 3 shifts, same days and times: 3, 3, 3
- ok, stored data: the shift taken off stays off after filling again, and the later weeks are still whole: 2, 3, 3
- ok, on screen after a reload: four weeks out, after a reload, her three pattern shifts are on her row: 2027-01-18 07:00, 2027-01-20 07:00, 2027-01-22 07:00
- must go red: went red as it must (Ines's stored shifts in the last filled week are taken away): 2 things turned red

### Bar 11: GREEN

One button builds the week: no rule broken, everyone within 2 hours of agreed hours, nobody on leave rostered, every needed hour covered or shown as an open shift. Locked shifts untouched. One undo.

**laptop (1366x768): GREEN.** 152 shifts built in 6.0 s; rules broken 0; outside 2 h of agreed 0; on leave 0; hours short 0

- ok, stored data: before: one locked shift and nothing else in the week; approved leave is stored for it: 1 shift, 2 leave rows
- ok, stored data: one press built a week: 152 shifts stored, 66 open shifts, in 6.0 s
- ok, stored data: the roster check finds no rule broken in it: 0 broken
- ok, stored data: nobody is rostered on a day of approved leave: 0 shifts on leave days
- ok, stored data: the locked shift is untouched: same person, day, times, break, area and job, still locked: untouched
- ok, on screen after a reload: after a reload the built week is on the screen: 218 shifts, counting the numbers on the "+N" buttons
- ok, on screen after a reload: one "+N" opened: its list holds every open shift stored for that day, with times: 2027-01-04: 6 in the list, 6 stored; the row says 2 and +4
- ok, on screen after a reload: anyone whose certificate has run out is left off, and named on the screen with that reason: Al: 0 h, named, with the reason
- ok, stored data: everyone with agreed hours (no leave that week, not named as left off for a certificate) is within 2 hours of them: all 21
- ok, on screen after a reload: every needed hour is covered or has an open shift: 133 hours with a known need, 0 short
- ok, stored data: one undo took the whole build back, leaving only the locked shift: 1 shifts on screen after one undo (218 were drawn)
- must go red: went red as it must (a shift on a day of approved leave is added to the stored week after it was built): 2 things turned red

### Bar 12: GREEN

Breaking a rule shows a named alert on that shift within a second, in words.

**laptop (1366x768): GREEN.** rest alert in 337 ms, leave alert in 186 ms (each needs 1 s or less)

- ok, stored data: set up: Al finishes at 10 pm on Monday, and Nadia has approved leave on Tuesday: 1 shift, 1 leave row
- ok, stored data: both shifts are stored in the draft week: 3 shifts stored
- ok, stored data: the roster check itself names a rest break on Al's shift and leave on Nadia's: rest: yes; on leave: yes
- ok, stored data: the rest alert was on Al's shift within 1 second: 337 ms
- ok, stored data: the leave alert was on Nadia's shift within 1 second: 186 ms
- ok, on screen after a reload: after a reload Al's shift still carries the alert, in the roster check's own words: Al Reyes finishes at 10 pm on Mon 28 Dec and starts at 6 am on Tue 29 Dec: 8 hours off. Th
- ok, on screen after a reload: after a reload Nadia's shift still carries the alert, in the roster check's own words: Nadia Rahimi is on approved leave on Tue 29 Dec and is rostered.
- must go red: went red as it must (Al's Monday late shift is taken out of the stored week, so nothing is broken by a 6 am start): 3 things turned red

### Bar 13: GREEN

Open shifts sit in a top row. People needed against rostered shows per hour, by area, while editing.

**laptop (1366x768): GREEN.** open row right; rostered per hour by area right for 35 of 35; people needed by area known for 35 of 35 (the bar needs all); whole shop: rostered right 7 of 7 hours, needed right 7 of 7; live while editing: yes, 445 ms

- ok, stored data: this week has 3 open shifts stored: 3
- ok, on screen after a reload: the open row is above every person row and holds the 3 stored open shifts: above the people, 3 open chips
- ok, on screen after a reload: whole shop: people rostered per hour on Wednesday match the stored week: 7 of 7 hours
- ok, on screen after a reload: whole shop: people needed per hour on Wednesday is the number the app works out from sales: 7 of 7 hours
- ok, on screen after a reload: people rostered per hour, by area, match the stored week: 35 of 35 area-hours
- ok, on screen after a reload: people needed is known for each area and hour, and is the number stored for that area: 35 of 35 right
- ok, on screen after a reload: while editing, the hour a new shift covers goes up by one in its area without saving: 2 to 3 in 445 ms
- ok, on screen after a reload: while editing, the whole shop figure for that hour goes up by one too: 8 to 9
- must go red: went red as it must (the 3 stored open shifts are marked filled after they were counted): 1 thing turned red

### Bar 14: GREEN

One entry for many people at once (a public holiday, a meeting).

**laptop (1366x768): GREEN.** one entry reached 5 of 5 people in stored data and 5 of 5 on screen

- ok, stored data: next week is empty before the entry: 0 shifts
- ok, stored data: one save stored the entry for each of the five, and for nobody else: 5 of 5 have it, 5 entries stored in all
- ok, on screen after a reload: after a reload each of the five has it on Tuesday, and it says Meeting: 5 of 5
- ok, on screen after a reload: ticking everyone counts all 35, and ticking five counts five: everyone: 35, five: 5
- must go red: went red as it must (two of the five stored entries are taken away after it was saved): 2 things turned red

### Bar 15: GREEN

Publishing tells each person their shifts. Changing a published shift inside the notice period warns the manager and records that the person was told.

**laptop (1366x768): GREEN.** published 3 shifts; warning: yes (7 days); person told the new time: yes

- ok, stored data: before: a draft of 3 shifts that staff cannot see: published: false
- ok, stored data: published: the week says so, and each shift records what its person was told: published: true; 3 of 3 shifts record what was told
- ok, stored data: no warning on a shift nobody changed: 146 untouched shifts this week: 0 warnings; the 3 just published: 0
- ok, stored data: and with one of the three moved, only that one is warned about: 1 warned, the moved one
- ok, stored data: the manager was warned about the notice period, by name and in days: "Tamsin Okafor-Lindqvist’s Tue 29 Dec shift is changed with 3 days’ notice. The Retail Award asks for" (7 days)
- ok, stored data: the changed shift records the old times and that the person was told the new ones: now 10:00, told the new times, moved from 08:00
- ok, on screen after a reload: this week's list of problems, with nothing changed, has no notice warning: Problems 27, 0 of them about notice
- ok, on screen after a reload: the person sees the shift on their phone with its new time, in words: Tue: 10 am found
- ok, on screen after a reload: and is told it was moved: says it moved
- must go red: went red as it must (the stored week is marked not published and the record of what was told is wiped): 3 things turned red

### Bar 16: GREEN

Staff see their shifts and hours on their phone, in words.

**laptop (1366x768): GREEN.** 5 of 5 coming shifts in words; next week says 38 hours, this week 38 hours (each is 38)

- ok, stored data: the person has 5 published shifts, 38 hours, this week and next: this week 5 shifts, 38 h; next week 5 shifts, 38 h
- ok, on screen after a reload: each of next week's 5 shifts is listed with its day, start and finish in words: 5 of 5
- ok, on screen after a reload: next week's rostered hours are said in words: 38 hours
- ok, on screen after a reload: this week's rostered hours are said in words, once part of the week is over: it says 38 hours: only the shifts still to come are counted
- ok, on screen after a reload: the page fits the screen sideways: 0px wider than the screen
- must go red: went red as it must (two of the person's stored shifts next week are taken away after the expected list was read): 2 things turned red

**phone (384x832): GREEN.** 5 of 5 coming shifts in words; next week says 38 hours, this week 38 hours (each is 38)

- ok, stored data: the person has 5 published shifts, 38 hours, this week and next: this week 5 shifts, 38 h; next week 5 shifts, 38 h
- ok, on screen after a reload: each of next week's 5 shifts is listed with its day, start and finish in words: 5 of 5
- ok, on screen after a reload: next week's rostered hours are said in words: 38 hours
- ok, on screen after a reload: this week's rostered hours are said in words, once part of the week is over: it says 38 hours: only the shifts still to come are counted
- ok, on screen after a reload: the page fits the screen sideways: 0px wider than the screen
- must go red: went red as it must (two of the person's stored shifts next week are taken away after the expected list was read): 2 things turned red

### Bar 17: GREEN

Clock in and out with breaks. The real time is kept to the minute.

**laptop (1366x768): GREEN.** clocked in 07:27, break 62 s, out 07:30: stored in 07:27, out 07:30, break 1 min, 0.04 h

- ok, stored data: nobody is on the clock for this person at the start: 0 open
- ok, stored data: one new clock record was stored: 1 new
- ok, stored data: the stored clock-in is the real minute of the tap: stored 07:27:32, tapped 07:27:32
- ok, stored data: the stored clock-out is the real minute of the tap: stored 07:30, tapped 07:30
- ok, stored data: one break is stored, with its real start and end: started 07:28, ended 07:29
- ok, stored data: the stored break minutes are the real minutes it took: 1 min stored, the break really took 62 s
- ok, stored data: the stored hours are the minutes worked, not a rounded figure: 0.04 h stored, 0.04 h by the stored times
- ok, on screen after a reload: the person sees the shift with its real start and finish minutes: times on their "Every shift" page: 07:27 to 07:30; 07:56 to 16:07; 07:59 to 16:00; 07:56 to 16:05; 07:56 to 16:01; 07:58 to 16:09
- ok, on screen after a reload: the manager sees the same real minutes on the timesheets page: Tamsin Okafor-Lindqvist: 07:27 and 07:30
- must go red: went red as it must (the stored clock-in is rounded back to the quarter hour): 4 things turned red

**phone (384x832): GREEN.** clocked in 07:43, break 62 s, out 07:46: stored in 07:43, out 07:46, break 1 min, 0.04 h

- ok, stored data: nobody is on the clock for this person at the start: 0 open
- ok, stored data: one new clock record was stored: 1 new
- ok, stored data: the stored clock-in is the real minute of the tap: stored 07:43:50, tapped 07:43:50
- ok, stored data: the stored clock-out is the real minute of the tap: stored 07:46, tapped 07:46
- ok, stored data: one break is stored, with its real start and end: started 07:44, ended 07:45
- ok, stored data: the stored break minutes are the real minutes it took: 1 min stored, the break really took 62 s
- ok, stored data: the stored hours are the minutes worked, not a rounded figure: 0.04 h stored, 0.04 h by the stored times
- ok, on screen after a reload: the person sees the shift with its real start and finish minutes: times on their "Every shift" page: 07:43 to 07:46; 07:56 to 16:07; 07:59 to 16:00; 07:56 to 16:05; 07:56 to 16:01; 07:58 to 16:09
- ok, on screen after a reload: the manager sees the same real minutes on the timesheets page: Tamsin Okafor-Lindqvist: 07:43 and 07:46
- must go red: went red as it must (the stored clock-in is rounded back to the quarter hour): 4 things turned red

### Bar 18: GREEN

Find cover: from a shift, one click opens who can come, with phone number, hours against agreed hours, whether it causes overtime, and cost. Tap to call on a phone.

**laptop (1366x768): GREEN.** 14 people offered, 0 who cannot come; phone right 14, hours right 14, agreed right 14 of 14

- ok, stored data: the shift is stored, and so is who is working, on leave or unavailable then: 07:00 to 11:00 on 2026-12-26; 11 people cannot come
- ok, on screen after a reload: one click from the shift lists people, and nobody on it is working, on leave or unavailable then: 14 people; 0 of them cannot come
- ok, on screen after a reload: each person's phone number is the stored one: 14 of 14
- ok, on screen after a reload: each person's hours this week and agreed hours are the stored ones: hours 14 of 14, agreed 14 of 14
- ok, on screen after a reload: each says yes or no to overtime (for a full-timer: yes when the shift takes them past 38 hours), and a known cost: overtime right for 14 of 14; cost known for 14 of 14
- must go red: went red as it must (every stored phone number is wiped after the expected list was read): 1 thing turned red

**phone (384x832): GREEN.** 14 people offered, 0 who cannot come; phone right 14, hours right 14, agreed right 14 of 14

- ok, stored data: the shift is stored, and so is who is working, on leave or unavailable then: 07:00 to 11:00 on 2026-12-26; 11 people cannot come
- ok, on screen after a reload: one click from the shift lists people, and nobody on it is working, on leave or unavailable then: 14 people; 0 of them cannot come
- ok, on screen after a reload: each person's phone number is the stored one: 14 of 14
- ok, on screen after a reload: each person's hours this week and agreed hours are the stored ones: hours 14 of 14, agreed 14 of 14
- ok, on screen after a reload: each says yes or no to overtime (for a full-timer: yes when the shift takes them past 38 hours), and a known cost: overtime right for 14 of 14; cost known for 14 of 14
- ok, on screen after a reload: on a phone each has a call link to that number: 14 of 14 have a call link
- must go red: went red as it must (every stored phone number is wiped after the expected list was read): 2 things turned red

### Bar 19: RED

One requests inbox: leave, availability, swaps, open shifts, each with the balance and who else is off. One tap to answer.

**laptop (1366x768): RED.** inbox held 4 of 4 stored requests; availability: cannot be asked as production is today; one tap approved: yes; balance and others off shown: yes

- ok, stored data: waiting in stored data: 2 leave requests, 1 request for an open shift, 1 swap: 2 leave, 2 shift requests
- ok, stored data: one tap approved the leave request in stored data: status: approved
- ok, on screen after a reload: after a reload the answered request is gone and the other three are there, one inbox for all kinds: leave 1, open shift 1, swap 1, availability 0
- ok, on screen after a reload: the leave request shows the person's balance and how many others are off on those days: balance 0, others off 0 (stored: 0)
- ok, on screen after a reload: the count on the button was the number waiting: 4
- RED, stored data: an availability request waits in the same inbox and is answered with one tap: as production is today a "can't work" saves straight away and nothing can wait: 26_availability_requests.sql is not applied (needs a request that waits)
- must go red: went red as it must (the stored leave request is put back to waiting after it was answered): 2 things turned red

**phone (384x832): RED.** inbox held 4 of 4 stored requests; availability: cannot be asked as production is today; one tap approved: yes; balance and others off shown: yes

- ok, stored data: waiting in stored data: 2 leave requests, 1 request for an open shift, 1 swap: 2 leave, 2 shift requests
- ok, stored data: one tap approved the leave request in stored data: status: approved
- ok, on screen after a reload: after a reload the answered request is gone and the other three are there, one inbox for all kinds: leave 1, open shift 1, swap 1, availability 0
- ok, on screen after a reload: the leave request shows the person's balance and how many others are off on those days: balance 0, others off 0 (stored: 0)
- ok, on screen after a reload: the count on the button was the number waiting: 4
- RED, stored data: an availability request waits in the same inbox and is answered with one tap: as production is today a "can't work" saves straight away and nothing can wait: 26_availability_requests.sql is not applied (needs a request that waits)
- must go red: went red as it must (the stored leave request is put back to waiting after it was answered): 2 things turned red

### Bar 20: GREEN

Who is in now: all 35 on one screen, minutes late shown, updating by itself.

**laptop (1366x768): GREEN.** 35 rows, 35 in sight; late minutes right: yes; updated by itself: in 27 s

- ok, stored data: 7 people are rostered right now; one is clocked in on time and one 12 minutes late: 2 on the clock
- ok, on screen after a reload: all 35 people have a row: 35 rows
- ok, on screen after a reload: all 35 are in sight at once, with no scrolling: 35 of 35 in sight
- ok, on screen after a reload: the person who clocked in on time is in, with no minutes late: in
- ok, on screen after a reload: the person who clocked in 12 minutes late shows 12 minutes, in words: late, 12 minutes
- ok, on screen after a reload: a person rostered and not in shows how many minutes late they are so far: not-in, 95 minutes (really 95)
- ok, stored data: three people are on the clock in stored data at the end: 3
- ok, on screen after a reload: a clock-in made elsewhere shows up by itself within 90 seconds, with no reload: after 27 s
- must go red: went red as it must (the late person's stored clock record is deleted): 1 thing turned red

**phone (384x832): GREEN.** 35 rows, 9 in sight; late minutes right: yes; updated by itself: in 27 s

- ok, stored data: 7 people are rostered right now; one is clocked in on time and one 12 minutes late: 2 on the clock
- ok, on screen after a reload: all 35 people have a row: 35 rows
- ok, on screen after a reload: all 35 are in one list on the phone (the page may scroll, nothing is on a second page): 9 of 35 in sight
- ok, on screen after a reload: the person who clocked in on time is in, with no minutes late: in
- ok, on screen after a reload: the person who clocked in 12 minutes late shows 12 minutes, in words: late, 12 minutes
- ok, on screen after a reload: a person rostered and not in shows how many minutes late they are so far: not-in, 111 minutes (really 112)
- ok, stored data: three people are on the clock in stored data at the end: 3
- ok, on screen after a reload: a clock-in made elsewhere shows up by itself within 90 seconds, with no reload: after 27 s
- must go red: went red as it must (the late person's stored clock record is deleted): 1 thing turned red

### Bar 21: GREEN

Exceptions: one row per person with plain-word flags and amounts, including people rostered who never clocked in. A missed clock-out is fixed in 2 clicks.

**laptop (1366x768): GREEN.** 12 of 12 seeded problems shown; missed clock-out fixed in 2 clicks: yes; one row per person with amounts: 8 of 8

- ok, stored data: the 12 seeded problems are in the stored clock data and roster of last week: 12 of 12
- ok, on screen after a reload: shown: Zara Haddad, missed clock-out (never clocked out): in the list, in words
- ok, on screen after a reload: shown: Pita Tuilagi, missed clock-out (never clocked out): in the list, in words
- ok, on screen after a reload: shown: Mei Tanaka, late in (started 18 minutes late): in the list, in words, with the amount
- ok, on screen after a reload: shown: Maximilian Featherstonehaugh-Ng, late in (started 42 minutes late): in the list, in words, with the amount
- ok, on screen after a reload: shown: Ravi Bose, early out (left 35 minutes early): in the list, in words, with the amount
- ok, on screen after a reload: shown: Al Reyes, early out (left 1 hour 15 minutes early): in the list, in words, with the amount
- ok, on screen after a reload: shown: Priyanka Venkataraghavan, long break (took a 60-minute break on a 30-minute one): in the list, in words, with the amount
- ok, on screen after a reload: shown: Nadia Rahimi, long break (took a 75-minute break on a 30-minute one): in the list, in words, with the amount
- ok, on screen after a reload: shown: Sione Faleolo, unapproved extra time (stayed 40 minutes past the finish, not approved): in the list, in words, with the amount
- ok, on screen after a reload: shown: Hoang Minh Chau, unapproved extra time (stayed 1 hour 35 minutes past the finish, not approved): in the list, in words, with the amount
- ok, on screen after a reload: shown: Evangeline Trethewey, rostered and never clocked in (rostered and never clocked in): in the list, in words
- ok, on screen after a reload: shown: Thandiwe Mokoena, clocked with no roster (clocked in with no shift on the roster): in the list, in words
- ok, on screen after a reload: nothing is flagged that was not seeded: no others
- ok, stored data: a missed clock-out is fixed in 2 clicks: Zara Haddad's record has a finish time stored: finish stored as 12:00 after 2 clicks
- ok, on screen after a reload: after a reload Zara Haddad is no longer flagged for a missed clock-out: not flagged
- ok, on screen after a reload: one row per person: nobody has two rows, and every seeded person has one: 11 rows for 11 people; 11 of 12 seeded people have a row
- ok, on screen after a reload: each flag carries its amount in minutes: 8 of 8
- ok, on screen after a reload: the person rostered who never clocked in has a row saying so: has a row
- note: The page heading reads "12 people, 12 things to look at".
- must go red: went red as it must (one flagged timesheet is taken out of what the screen is sent): 3 things turned red

**phone (384x832): GREEN.** 12 of 12 seeded problems shown; missed clock-out fixed in 2 clicks: yes; one row per person with amounts: 8 of 8

- ok, stored data: the 12 seeded problems are in the stored clock data and roster of last week: 12 of 12
- ok, on screen after a reload: shown: Zara Haddad, missed clock-out (never clocked out): in the list, in words
- ok, on screen after a reload: shown: Pita Tuilagi, missed clock-out (never clocked out): in the list, in words
- ok, on screen after a reload: shown: Mei Tanaka, late in (started 18 minutes late): in the list, in words, with the amount
- ok, on screen after a reload: shown: Maximilian Featherstonehaugh-Ng, late in (started 42 minutes late): in the list, in words, with the amount
- ok, on screen after a reload: shown: Ravi Bose, early out (left 35 minutes early): in the list, in words, with the amount
- ok, on screen after a reload: shown: Al Reyes, early out (left 1 hour 15 minutes early): in the list, in words, with the amount
- ok, on screen after a reload: shown: Priyanka Venkataraghavan, long break (took a 60-minute break on a 30-minute one): in the list, in words, with the amount
- ok, on screen after a reload: shown: Nadia Rahimi, long break (took a 75-minute break on a 30-minute one): in the list, in words, with the amount
- ok, on screen after a reload: shown: Sione Faleolo, unapproved extra time (stayed 40 minutes past the finish, not approved): in the list, in words, with the amount
- ok, on screen after a reload: shown: Hoang Minh Chau, unapproved extra time (stayed 1 hour 35 minutes past the finish, not approved): in the list, in words, with the amount
- ok, on screen after a reload: shown: Evangeline Trethewey, rostered and never clocked in (rostered and never clocked in): in the list, in words
- ok, on screen after a reload: shown: Thandiwe Mokoena, clocked with no roster (clocked in with no shift on the roster): in the list, in words
- ok, on screen after a reload: nothing is flagged that was not seeded: no others
- ok, stored data: a missed clock-out is fixed in 2 clicks: Zara Haddad's record has a finish time stored: finish stored as 12:00 after 2 clicks
- ok, on screen after a reload: after a reload Zara Haddad is no longer flagged for a missed clock-out: not flagged
- ok, on screen after a reload: one row per person: nobody has two rows, and every seeded person has one: 11 rows for 11 people; 11 of 12 seeded people have a row
- ok, on screen after a reload: each flag carries its amount in minutes: 8 of 8
- ok, on screen after a reload: the person rostered who never clocked in has a row saying so: has a row
- note: The page heading reads "12 people, 12 things to look at".
- must go red: went red as it must (one flagged timesheet is taken out of what the screen is sent): 3 things turned red

### Bar 22: GREEN

The timecard: one person's week on one screen. Rostered, in, out, break, daily total, totals by pay type, leave balances, every edit kept with who and why. Printable.

**laptop (1366x768): GREEN.** 5 of 5 days right; fits one screen: yes; pay types add to 37.64 of 37.63 h; balance 13.99 against 13.99; edit kept: yes

- ok, stored data: the person has 5 rostered shifts and 5 finished clock records in that week: 5 shifts, 5 records
- ok, stored data: the changed start is stored on that day's record: start stored as 08:10 (was 07:59)
- ok, stored data: the reason is stored word for word: on the record
- ok, on screen after a reload: all 7 days are there, and each worked day shows rostered, in, out, break and total as stored: 7 days, 5 of 5 worked days right
- ok, on screen after a reload: the whole week is on one screen at 1366x768, with no scrolling: the timecard runs from 122 to 694px of 768
- ok, on screen after a reload: the week totals by pay type add up to the hours worked, each with a rate and an amount: ordinary 37.64 = 37.64 h; worked 37.63 h
- ok, on screen after a reload: the annual leave balance is on the timecard and equals what the person sees on their phone: timecard 13.99, their phone 13.99 days
- ok, on screen after a reload: the change is kept with who made it, the old and new time, and the reason: "Tue, 15 Dec: The owner changed start 07:59 to 08:10 on 26/12/2026. Why: Came in late, told the duty manager"
- ok, on screen after a reload: printing shows the timecard and not the menus: timecard prints, 0 menus still on the paper
- note: Printed, it comes to 1 page.
- must go red: went red as it must (the stored start is put back to what it was after the change was saved): 3 things turned red

### Bar 23: GREEN

Exception to timecard to roster and back in 3 clicks, person and week kept, with next and previous person. Roster and timecard can be open side by side on a laptop.

**laptop (1366x768): GREEN.** 3 clicks (needs 3); kept: timecard, roster, timecard; next and previous: yes

- ok, stored data: the person has a stored late start in last week: Mei Tanaka, 2026-12-15, in at 06:18
- ok, on screen after a reload: exception to timecard to roster and back took 3 clicks, and person and week were kept at each step: 3 clicks: timecard, roster, timecard
- ok, on screen after a reload: after a reload it is still that person and week, showing the stored late start: same person and week, in shown as 06:18
- ok, on screen after a reload: next goes to another person in the same week, and previous comes back: next: Nadia (2026-12-14); previous: Mei Tanaka
- ok, on screen after a reload: roster and timecard are open side by side, each at least 500px wide, on the same person and week: roster 606px, timecard 519px, side by side
- must go red: went red as it must (the stored late start is put right before the screen opens, so the person has nothing flagged): 1 thing turned red

### Bar 24: RED

Any day's hours are split into ordinary, evening, Saturday, Sunday, public holiday and overtime, each with rate and reason, and match Fair Work's own pay calculator.

**laptop (1366x768): RED.** right pay type on 5 of 5 days; lines add up on 5 of 5; 8 of 8 lines complete; public holiday line: yes; overtime line: yes; weekly overtime: 7.71 of 7.71 h; Fair Work comparison: not possible yet

- ok, stored data: Kit's last week is stored: three weekday late shifts, a Saturday and a Sunday: 5 records
- ok, stored data: a public holiday with a clock record, and a day of over 10 hours, are stored: Melbourne Cup 2026-11-03: worked; long day: 10.73 h
- ok, on screen after a reload: Kit: each weekday late shift has an evening line, Saturday a Saturday line, Sunday a Sunday line: 5 of 5 days
- ok, on screen after a reload: each day's lines add up to the hours worked that day: 5 of 5 days
- ok, on screen after a reload: every line has hours, a known rate, an amount that is hours times rate, and a reason in words: 8 of 8 lines
- ok, on screen after a reload: the public holiday worked is paid on a public holiday line, with rate and reason: 7.64 h at 7425 cents: "Public holiday 7.64 h · $567.27 Public holiday hours: 225% of the mini"
- ok, on screen after a reload: the hours past the ordinary day are on an overtime line, with rate and reason: 2.73 h of 10.73 h at 4950 cents
- ok, stored data: a full-time week of six shifts, over 38 hours with no day over 9, is stored: 6 records, 45.71 h
- ok, on screen after a reload: the hours past 38 in the week are on overtime lines: 7.71 h of overtime in a 45.71 h week
- ok, on screen after a reload: that overtime is paid at 150% for the first 3 hours and 200% after, of the ordinary rate: rates are 2 and 1.5 times the ordinary rate
- RED, no check yet: they match Fair Work's own pay calculator (no figures from the calculator are stored to compare with yet)
- must go red: went red as it must (Kit's stored Saturday record is deleted after the expected hours were read): 2 things turned red

### Bar 25: GREEN

Staff confirm, the manager approves, the period is closed and locked. A closed timecard refuses changes.

**laptop (1366x768): GREEN.** confirmed 5 of 5, approved 5 of 5, period closed; change to a closed record answered 409

- ok, stored data: before: the person has 5 records in the week, none approved, none confirmed: 5 records, 0 approved (145 records of other people set approved for the set-up)
- ok, stored data: the person's confirmation is stored on all 5 records: 5 of 5
- ok, stored data: the manager's approval is stored on all 5 records: 5 of 5
- ok, stored data: a change sent to a closed record is refused and nothing is changed: answered 409 "The pay period 14/12/2026 to 20/12/2026 is closed and locked, so this cannot be "; break stored 30 min (was 30)
- ok, on screen after a reload: after a reload the timecard says confirmed, approved and closed: locked: true, confirmed: true, approve button: approved
- ok, on screen after a reload: trying to change a day on the closed timecard is refused in words, and the stored start is untouched: "the edit button is not offered on a closed timecard"
- ok, on screen after a reload: the week's page shows the period as closed: period: closed
- must go red: went red as it must (the person's stored records are un-approved again after the week was closed): 2 things turned red

### Bar 26: GREEN

A correction after closing keeps the old value, needs a reason, and appears in the next pay.

**laptop (1366x768): GREEN.** no-reason refused: yes; old finish kept: yes; correction shown: yes; in the next pay: yes

- ok, stored data: the week is closed with the person's 5 records approved: 5 of 5 approved
- ok, stored data: a correction with no reason is refused and nothing is kept: "Not saved: say why. A correction to a closed week always keeps its reason.", 0 corrections
- ok, stored data: the record keeps its old finish: the closed value is not overwritten: finish stored 16:01 (was 16:01)
- ok, stored data: the correction is stored with its reason, word for word: kept
- ok, on screen after a reload: after a reload the correction shows the old finish, the new one and the reason: 16:01 to 17:00: "Correction, Wed, 16 Dec: The owner corrected this after it was closed: finish 16"
- ok, on screen after a reload: the day still shows the finish that was closed: finish shown 16:01
- ok, stored data: a pay run for the following week has a line for the person that names the correction: line of 0 h, $50.18: names the correction
- ok, on screen after a reload: the pay run page shows the correction on that person's row: "Tamsin Okafor-Lindqvist Correction for Wed, 16 Dec (finish 16:01 to 17:00): Stayed back to"
- must go red: went red as it must (the real correction is also sent with no reason, so none can be kept): 4 things turned red

### Bar 27: GREEN

Hours can only be paid once.

**laptop (1366x768): GREEN.** 0 timesheets paid twice; 1625.95 of 1625.95 approved hours in pay lines; second run answered 422

- ok, stored data: the two weeks hold approved hours to pay, and no pay run exists yet: 296 approved timesheets, 1625.95 hours, 0 pay runs
- ok, stored data: the first pay run was made and approved: made: 201, approved: 200
- ok, stored data: no timesheet is in the pay lines of more than one run: 0 timesheets are in two runs (1 runs over these dates, second run: 422 "No pay run was made: every approved timesheet in these dates is alread")
- ok, stored data: the hours in all runs over these dates are no more than the approved hours: 1625.95 hours in pay lines, 1625.95 approved
- ok, stored data: every approved timesheet of the two weeks was paid, once: 296 of 296 paid exactly once
- ok, on screen after a reload: the pay page lists the run with its stored gross pay: $56,884.54 is on the page
- ok, on screen after a reload: the gross pay shown for these dates adds up to one lot of pay: 1 of 1 runs on the page, $56,884.54 in all
- must go red: went red as it must (the first run's pay lines are copied into another approved run in the stored data): 4 things turned red

### Bar 28: GREEN

Leave balances build up and come down, and the balance staff see equals the pay slip.

**laptop (1366x768): GREEN.** balance 14.5 then 12.5 after 2 days of leave (needs 12.50), then 12.68 after 37.81 approved hours against 20 agreed (needs +0.18); pay slip 12.68 against phone 12.68

- ok, stored data: the person has an annual leave balance row stored: their phone shows 14.5 days
- ok, stored data: two days of approved leave are stored for the person: 1 rows
- ok, stored data: a pay run over last week was made and approved: made 201, approved 200
- ok, on screen after a reload: the balance came down by the 2 days of leave: 14.5 to 12.5 days
- ok, on screen after a reload: approving the hours worked above the agreed 20 built up leave by exactly the law's rate, 1/13 of each ordinary hour: 12.5 to 12.68 days (+0.180) for 37.81 hours worked against 20 agreed
- ok, on screen after a reload: the annual leave balance on the pay slip is the figure on the person's phone: pay slip 12.68, phone 12.68
- must go red: went red as it must (the stored leave is deleted again, so the balance cannot have come down): 1 thing turned red

### Bar 29: GREEN

A full pay run: pay slips with every line the law lists, bank file, and the tax office file ready. Sending it to the tax office and paying super need an outside provider's account, which you connect.

**laptop (1366x768): GREEN.** 35 pay lines for 35 people; 35 complete pay slips; bank file 35 payments; tax office file made

- ok, stored data: 35 people have approved hours in the two weeks, and made-up bank and super details are stored: 35 people
- ok, stored data: one approved pay run with a pay line for every person who worked: run 201, approve 200, 35 pay lines for 35 people
- ok, stored data: a pay slip for every person, each with every line the law lists and nothing marked missing: 35 of 35 complete
- ok, stored data: each pay slip names the super fund and the super paid, and its gross is the stored pay line: super on 35 of 35; gross matches on 35 of 35
- ok, stored data: the bank file is a bank file: 120-character records, one payment per person, and a total equal to the net pay: 37 records, 35 payments, total 4479354 cents (net pay 4479354)
- ok, stored data: the tax office file is ready: it holds every paid person and the run's gross pay: 35 of 35 people in it; gross 56884.54 found
- ok, on screen after a reload: the pay run page lists every paid person and the gross pay: 35 of 35 people on the page; gross $56,884.54 shown
- must go red: went red as it must (the stored pay lines of 5 people are deleted after the run was approved): 4 things turned red

### Bar 30: GREEN

Eight reports open in under 3 seconds as PDF or Excel: weekly roster, daily team sheet on one A4 page at 35 people, agreed against rostered hours, rule breaches, short shifts, leave calendar, unapproved hours, timecard edit history.

**laptop (1366x768): GREEN.** 8 of 8 reports give a real file, 8 of 8 inside 3 s (slowest 1.4 s); team sheet: 1 page, 35 of 35 names

- ok, stored data: 35 people are stored for the reports to cover: 35
- ok, on screen after a reload: all eight reports are listed: 8 of 8
- ok, on screen after a reload: each of the eight gives a real PDF or Excel file: 8 of 8
- ok, on screen after a reload: each file arrives in under 3 seconds: 8 of 8 in time; the slowest took 1.4 s
- ok, on screen after a reload: the daily team sheet is one A4 page: 1 page, 595 x 842 points
- ok, on screen after a reload: and it names all 35 people: 35 of 35 names found in it
- must go red: went red as it must (every report request is cut off before it reaches the server): 1 thing turned red

