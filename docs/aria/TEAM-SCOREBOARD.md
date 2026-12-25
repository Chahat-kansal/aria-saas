# Team scoreboard

Written by `node scripts/team-bars/run.mjs --md docs/aria/TEAM-SCOREBOARD.md` from a real run. Do not edit by hand: run it again.

- Run on 2026-12-25 (venue day), code at commit `a82628f8`, against the 35-person pretend shop (`SHOP=big`, week of 2026-12-21). No real database was touched.
- The app ran on the development server, which is slower than the built app. Every time below is from that server.
- GREEN needs every pass condition of the bar proved at every size it is judged at, from stored data and from the screen after a reload, and the check must go red when one thing is deliberately broken. NOT WRITTEN counts as red.
- "Goes red when broken" is yes only when the whole check, as it is now, ran to its end at every size and turned red on its deliberate break. A check that stops at a missing name is "not yet", whatever an earlier version of it proved.

**0 green, 17 red, 13 not written, of 30.**

| Bar | Result | Goes red when broken | Measured | What it is |
|---|---|---|---|---|
| 1 | NOT WRITTEN |  | no check written yet | Sales forecast per day appears with no typing, from the till |
| 2 | NOT WRITTEN |  | no check written yet | Each day shows hours needed and a wage target, with rostered hours and cost against them, live |
| 3 | RED | not yet | laptop: 0 of 35 people in sight without scrolling (needs 20); week opened in 4.0 s (needs under 2 s); row shows name, rostered hours, agreed hours; name column fixed, day row fixed | At 1366x768 at least 20 people show without scrolling, each with name, area, rostered and agreed hours and the difference |
| 4 | RED | not yet | laptop: not built: roster-grid not found | Day, week, 4 weeks and custom dates, with presets (today, this week, next week, last week) |
| 5 | RED | not yet | laptop: not built: roster-grid not found | Availability and approved leave are painted on every row before the first shift is added |
| 6 | RED | not yet | laptop: not built: roster-grid not found. phone: not built: roster-grid not found | Add a shift in one drag in under 3 seconds |
| 7 | RED | not yet | laptop: not built: roster-grid not found | Every right-click item from your videos (empty time, a shift, a person) is reachable in at most 2 clicks |
| 8 | RED | not yet | laptop: not built: roster-grid not found | From the roster, give someone leave on a day (whole day or hours, repeat for N days) |
| 9 | NOT WRITTEN |  | no check written yet | A shift can hold work, a break and a change of job, and the job change changes the cost |
| 10 | NOT WRITTEN |  | no check written yet | A 1 to 4 week repeating pattern per person fills future weeks |
| 11 | NOT WRITTEN |  | no check written yet | One button builds the week: no rule broken, everyone within 2 hours of agreed hours, nobody on leave rostered, every needed hour covered or shown as an open shift |
| 12 | RED | not yet | laptop: not built: roster-grid not found | Breaking a rule shows a named alert on that shift within a second, in words |
| 13 | RED | not yet | laptop: not built: roster-grid not found | Open shifts sit in a top row |
| 14 | RED | not yet | laptop: not built: roster-grid not found | One entry for many people at once (a public holiday, a meeting) |
| 15 | NOT WRITTEN |  | no check written yet | Publishing tells each person their shifts |
| 16 | NOT WRITTEN |  | no check written yet | Staff see their shifts and hours on their phone, in words |
| 17 | RED | not yet | the check is written and has not been run yet | Clock in and out with breaks |
| 18 | NOT WRITTEN |  | no check written yet | Find cover: from a shift, one click opens who can come, with phone number, hours against agreed hours, whether it causes overtime, and cost |
| 19 | NOT WRITTEN |  | no check written yet | One requests inbox: leave, availability, swaps, open shifts, each with the balance and who else is off |
| 20 | NOT WRITTEN |  | no check written yet | Who is in now: all 35 on one screen, minutes late shown, updating by itself |
| 21 | RED | not yet | laptop: 9 of 12 seeded problems shown (none shown for: long break, rostered and never clocked in); then not built: exceptions-row not found. phone: 9 of 12 seeded problems shown (none shown for: long break, rostered and never clocked in); then not built: exceptions-row not found | Exceptions: one row per person with plain-word flags and amounts, including people rostered who never clocked in |
| 22 | RED | not yet | laptop: not built: timecard[data-staff-id="d5b76875-0000-4000-8000-000000000001"] not found | The timecard: one person's week on one screen |
| 23 | RED | not yet | laptop: not built: exceptions-row[data-staff-id="d5b76875-0000-4000-8000-000000000003"] not found | Exception to timecard to roster and back in 3 clicks, person and week kept, with next and previous person |
| 24 | RED | not yet | laptop: not built: timecard[data-staff-id="d5b76875-0000-4000-8000-000000000008"] not found | Any day's hours are split into ordinary, evening, Saturday, Sunday, public holiday and overtime, each with rate and reason, and match Fair Work's own pay calculator |
| 25 | RED | not yet | laptop: not built: timecard-confirm[data-week="2026-12-14"] not found | Staff confirm, the manager approves, the period is closed and locked |
| 26 | RED | not yet | laptop: not built: timecard-confirm[data-week="2026-12-14"] not found | A correction after closing keeps the old value, needs a reason, and appears in the next pay |
| 27 | RED | not yet | laptop: 296 timesheets paid twice; 3251.9 of 1625.95 approved hours in pay lines; second run answered 201 | Hours can only be paid once |
| 28 | NOT WRITTEN |  | no check written yet | Leave balances build up and come down, and the balance staff see equals the pay slip |
| 29 | NOT WRITTEN |  | no check written yet | A full pay run: pay slips with every line the law lists, bank file, and the tax office file ready |
| 30 | NOT WRITTEN |  | no check written yet | Eight reports open in under 3 seconds as PDF or Excel: weekly roster, daily team sheet on one A4 page at 35 people, agreed against rostered hours, rule breaches, short shifts, leave calendar, unapproved hours, timecard edit history |

## What is behind each written check

### Bar 3: RED

At 1366x768 at least 20 people show without scrolling, each with name, area, rostered and agreed hours and the difference. Name column and day row stay fixed. Sort by any column in one click. A week opens in under 2 seconds.

**laptop (1366x768): RED.** 0 of 35 people in sight without scrolling (needs 20); week opened in 4.0 s (needs under 2 s); row shows name, rostered hours, agreed hours; name column fixed, day row fixed

- ok, stored data: 35 people and the week of about 150 shifts are stored: 35 people, 146 shifts
- ok, on screen after a reload: all 35 stored people have a row on the roster: 35 rows
- RED, on screen after a reload: at least 20 people rows wholly in sight without scrolling: 0 of 35 in sight (a row is 53px tall) (needs 20 or more)
- ok, on screen after a reload: each row shows the name: 35 of 35
- RED, on screen after a reload: each row shows the area or areas the person is rostered in: 0 of 35 rostered people (needs 35 of 35)
- ok, on screen after a reload: each row shows the rostered hours stored for that person: 35 of 35
- ok, on screen after a reload: each row with agreed hours shows them: 23 of 23
- RED, on screen after a reload: each row whose rostered and agreed hours differ shows the difference: 0 of 4 (needs 4 of 4)
- ok, on screen after a reload: the name column stays fixed when the week is scrolled sideways: fixed over a 330px scroll
- ok, on screen after a reload: the day row stays fixed when the people are scrolled down: fixed over a 400px scroll
- RED, on screen after a reload: one click on a heading sorts by it, for name, area, rostered hours, agreed hours and difference: headings that sort: name, hours, agreed or wanted; none for area, difference (needs all five)
- RED, on screen after a reload: the week opens in under 2 seconds: 4.0 s at best (three opens: 11.5 s, 4.0 s, 4.4 s) (needs under 2 s)
- note: The time is from asking for the page to the first person row and the first shift being drawn, on the development server.
- must go red: went red as it must (10 of the 35 people are dropped from what the screen is sent): 1 thing turned red

### Bar 4: RED

Day, week, 4 weeks and custom dates, with presets (today, this week, next week, last week). Filter by area. Choose and sort the columns.

**laptop (1366x768): RED.** not built: roster-grid not found

- ok, stored data: this week and last week are stored with about 150 shifts each: this week 149 (open shifts included), last week 150
- RED, not built: roster-grid not found
- must go red: cannot be tried until it is built

### Bar 5: RED

Availability and approved leave are painted on every row before the first shift is added.

**laptop (1366x768): RED.** not built: roster-grid not found

- ok, stored data: next week has no shifts yet, and availability and approved leave are stored for it: 0 shifts, 62 person-days of can't work for 23 people, 6 person-days of approved leave
- RED, not built: roster-grid not found
- must go red: cannot be tried until it is built

### Bar 6: RED

Add a shift in one drag in under 3 seconds. Move it in one drag. Copy it to 4 other days in 3 actions.

**laptop (1366x768): RED.** not built: roster-grid not found

- ok, stored data: next week is empty before anything is added: 0 shifts
- RED, not built: roster-grid not found
- must go red: cannot be tried until it is built

**phone (384x832): RED.** not built: roster-grid not found

- ok, stored data: next week is empty before anything is added: 0 shifts
- RED, not built: roster-grid not found
- must go red: cannot be tried until it is built

### Bar 7: RED

Every right-click item from your videos (empty time, a shift, a person) is reachable in at most 2 clicks.

**laptop (1366x768): RED.** not built: roster-grid not found

- ok, stored data: a draft week with one unlocked shift is stored to work on: 1 shift, not locked
- RED, not built: roster-grid not found
- must go red: cannot be tried until it is built

### Bar 8: RED

From the roster, give someone leave on a day (whole day or hours, repeat for N days). Their shift becomes an open shift. The leave shows on their row, then on the timecard, then in pay.

**laptop (1366x768): RED.** not built: roster-grid not found

- ok, stored data: before: three shifts stored, and neither person has leave that week: 3 shifts, no leave
- RED, not built: roster-grid not found
- must go red: cannot be tried until it is built

### Bar 12: RED

Breaking a rule shows a named alert on that shift within a second, in words.

**laptop (1366x768): RED.** not built: roster-grid not found

- ok, stored data: set up: Al finishes at 10 pm on Monday, and Nadia has approved leave on Tuesday: 1 shift, 1 leave row
- RED, not built: roster-grid not found
- must go red: cannot be tried until it is built

### Bar 13: RED

Open shifts sit in a top row. People needed against rostered shows per hour, by area, while editing.

**laptop (1366x768): RED.** not built: roster-grid not found

- ok, stored data: this week has 3 open shifts stored: 3
- RED, not built: roster-grid not found
- must go red: cannot be tried until it is built

### Bar 14: RED

One entry for many people at once (a public holiday, a meeting).

**laptop (1366x768): RED.** not built: roster-grid not found

- ok, stored data: next week is empty before the entry: 0 shifts
- RED, not built: roster-grid not found
- must go red: cannot be tried until it is built

### Bar 21: RED

Exceptions: one row per person with plain-word flags and amounts, including people rostered who never clocked in. A missed clock-out is fixed in 2 clicks.

**laptop (1366x768): RED.** 9 of 12 seeded problems shown (none shown for: long break, rostered and never clocked in); then not built: exceptions-row not found

- ok, stored data: the 12 seeded problems are in the stored clock data and roster of last week: 12 of 12
- ok, on screen after a reload: shown: Zara Haddad, missed clock-out (never clocked out): in the list, in words
- ok, on screen after a reload: shown: Pita Tuilagi, missed clock-out (never clocked out): in the list, in words
- ok, on screen after a reload: shown: Mei Tanaka, late in (started 18 minutes late): in the list, in words, with the amount
- ok, on screen after a reload: shown: Maximilian Featherstonehaugh-Ng, late in (started 42 minutes late): in the list, in words, with the amount
- ok, on screen after a reload: shown: Ravi Bose, early out (left 35 minutes early): in the list, in words, with the amount
- ok, on screen after a reload: shown: Al Reyes, early out (left 1 hour 15 minutes early): in the list, in words, with the amount
- RED, on screen after a reload: shown: Priyanka Venkataraghavan, long break (took a 60-minute break on a 30-minute one): not in the list
- RED, on screen after a reload: shown: Nadia Rahimi, long break (took a 75-minute break on a 30-minute one): not in the list
- ok, on screen after a reload: shown: Sione Faleolo, unapproved extra time (stayed 40 minutes past the finish, not approved): in the list, in words, with the amount
- ok, on screen after a reload: shown: Hoang Minh Chau, unapproved extra time (stayed 1 hour 35 minutes past the finish, not approved): in the list, in words, with the amount
- RED, on screen after a reload: shown: Evangeline Trethewey, rostered and never clocked in (rostered and never clocked in): not in the list
- ok, on screen after a reload: shown: Thandiwe Mokoena, clocked with no roster (clocked in with no shift on the roster): in the list, in words
- ok, on screen after a reload: nothing is flagged that was not seeded: no others
- ok, stored data: a missed clock-out is fixed in 2 clicks: Zara Haddad's record has a finish time stored: finish stored as 12:00 after 2 clicks
- ok, on screen after a reload: after a reload Zara Haddad is no longer flagged for a missed clock-out: not flagged
- RED, not built: exceptions-row not found
- must go red: cannot be tried until it is built

**phone (384x832): RED.** 9 of 12 seeded problems shown (none shown for: long break, rostered and never clocked in); then not built: exceptions-row not found

- ok, stored data: the 12 seeded problems are in the stored clock data and roster of last week: 12 of 12
- ok, on screen after a reload: shown: Zara Haddad, missed clock-out (never clocked out): in the list, in words
- ok, on screen after a reload: shown: Pita Tuilagi, missed clock-out (never clocked out): in the list, in words
- ok, on screen after a reload: shown: Mei Tanaka, late in (started 18 minutes late): in the list, in words, with the amount
- ok, on screen after a reload: shown: Maximilian Featherstonehaugh-Ng, late in (started 42 minutes late): in the list, in words, with the amount
- ok, on screen after a reload: shown: Ravi Bose, early out (left 35 minutes early): in the list, in words, with the amount
- ok, on screen after a reload: shown: Al Reyes, early out (left 1 hour 15 minutes early): in the list, in words, with the amount
- RED, on screen after a reload: shown: Priyanka Venkataraghavan, long break (took a 60-minute break on a 30-minute one): not in the list
- RED, on screen after a reload: shown: Nadia Rahimi, long break (took a 75-minute break on a 30-minute one): not in the list
- ok, on screen after a reload: shown: Sione Faleolo, unapproved extra time (stayed 40 minutes past the finish, not approved): in the list, in words, with the amount
- ok, on screen after a reload: shown: Hoang Minh Chau, unapproved extra time (stayed 1 hour 35 minutes past the finish, not approved): in the list, in words, with the amount
- RED, on screen after a reload: shown: Evangeline Trethewey, rostered and never clocked in (rostered and never clocked in): not in the list
- ok, on screen after a reload: shown: Thandiwe Mokoena, clocked with no roster (clocked in with no shift on the roster): in the list, in words
- ok, on screen after a reload: nothing is flagged that was not seeded: no others
- ok, stored data: a missed clock-out is fixed in 2 clicks: Zara Haddad's record has a finish time stored: finish stored as 12:00 after 2 clicks
- ok, on screen after a reload: after a reload Zara Haddad is no longer flagged for a missed clock-out: not flagged
- RED, not built: exceptions-row not found
- must go red: cannot be tried until it is built

### Bar 22: RED

The timecard: one person's week on one screen. Rostered, in, out, break, daily total, totals by pay type, leave balances, every edit kept with who and why. Printable.

**laptop (1366x768): RED.** not built: timecard[data-staff-id="d5b76875-0000-4000-8000-000000000001"] not found

- ok, stored data: the person has 5 rostered shifts and 5 finished clock records in that week: 5 shifts, 5 records
- RED, not built: timecard[data-staff-id="d5b76875-0000-4000-8000-000000000001"] not found
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

### Bar 23: RED

Exception to timecard to roster and back in 3 clicks, person and week kept, with next and previous person. Roster and timecard can be open side by side on a laptop.

**laptop (1366x768): RED.** not built: exceptions-row[data-staff-id="d5b76875-0000-4000-8000-000000000003"] not found

- ok, stored data: the person has a stored late start in last week: Mei Tanaka, 2026-12-15, in at 06:18
- RED, not built: exceptions-row[data-staff-id="d5b76875-0000-4000-8000-000000000003"] not found
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

### Bar 24: RED

Any day's hours are split into ordinary, evening, Saturday, Sunday, public holiday and overtime, each with rate and reason, and match Fair Work's own pay calculator.

**laptop (1366x768): RED.** not built: timecard[data-staff-id="d5b76875-0000-4000-8000-000000000008"] not found

- ok, stored data: Kit's last week is stored: three weekday late shifts, a Saturday and a Sunday: 5 records
- ok, stored data: a public holiday with a clock record, and a day of over 10 hours, are stored: Melbourne Cup 2026-11-03: worked; long day: 10.73 h
- RED, not built: timecard[data-staff-id="d5b76875-0000-4000-8000-000000000008"] not found
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

### Bar 25: RED

Staff confirm, the manager approves, the period is closed and locked. A closed timecard refuses changes.

**laptop (1366x768): RED.** not built: timecard-confirm[data-week="2026-12-14"] not found

- ok, stored data: before: the person has 5 records in the week, none approved, none confirmed: 5 records, 0 approved (145 records of other people set approved for the set-up)
- RED, not built: timecard-confirm[data-week="2026-12-14"] not found
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

### Bar 26: RED

A correction after closing keeps the old value, needs a reason, and appears in the next pay.

**laptop (1366x768): RED.** not built: timecard-confirm[data-week="2026-12-14"] not found

- RED, not built: timecard-confirm[data-week="2026-12-14"] not found
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

### Bar 27: RED

Hours can only be paid once.

**laptop (1366x768): RED.** 296 timesheets paid twice; 3251.9 of 1625.95 approved hours in pay lines; second run answered 201

- ok, stored data: the two weeks hold approved hours to pay, and no pay run exists yet: 296 approved timesheets, 1625.95 hours, 0 pay runs
- ok, stored data: the first pay run was made and approved: made: 201, approved: 200
- RED, stored data: no timesheet is in the pay lines of more than one run: 296 timesheets are in two runs (2 runs over these dates, second run: 201) (needs 0)
- RED, stored data: the hours in all runs over these dates are no more than the approved hours: 3251.9 hours in pay lines, 1625.95 approved (needs 1625.95 or fewer)
- RED, stored data: every approved timesheet of the two weeks was paid, once: 0 of 296 paid exactly once (needs 296 of 296)
- ok, on screen after a reload: the pay page lists the run with its stored gross pay: $56,617.39 is on the page
- RED, on screen after a reload: the gross pay shown for these dates adds up to one lot of pay: 2 of 2 runs on the page, $113,234.78 in all, with hours paid twice (needs every run shown, nothing paid twice)
- must go red: went red as it must (the first run's pay lines are copied into another approved run in the stored data): 1 thing turned red

