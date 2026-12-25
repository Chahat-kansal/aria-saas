# Team scoreboard

Written by `node scripts/team-bars/run.mjs --md docs/aria/TEAM-SCOREBOARD.md` from a real run. Do not edit by hand: run it again.

- Run on 2026-12-25 (venue day), code at commit `0769e53e`, against the 35-person pretend shop (`SHOP=big`, week of 2026-12-21). No real database was touched.
- The app ran on the development server, which is slower than the built app. Every time below is from that server, unless the line names another build or branch in brackets.
- GREEN needs every pass condition of the bar proved at every size it is judged at, from stored data and from the screen after a reload, and the check must go red when one thing is deliberately broken. NOT WRITTEN counts as red.
- "Goes red when broken" is yes only when the whole check, as it is now, ran to its end at every size and turned red on its deliberate break. A check that stops at a missing name is "not yet", whatever an earlier version of it proved.

**1 green, 29 red, 0 not written, of 30.**

| Bar | Result | Goes red when broken | Measured | What it is |
|---|---|---|---|---|
| 1 | RED | not yet | laptop: not built: sales-plan[data-week="2026-12-28"] not found | Sales forecast per day appears with no typing, from the till |
| 2 | RED | not yet | laptop: not built: sales-plan[data-week="2026-12-21"] not found | Each day shows hours needed and a wage target, with rostered hours and cost against them, live |
| 3 | RED | yes | laptop (roster branch 1e83a6d2, production build): 20 of 35 people in sight without scrolling (needs 20); week opened in 3.05 s, middle of five (needs under 2 s); row shows name, area, rostered hours, agreed hours, difference; name column fixed, day row fixed; sorts by 5 of 5 | At 1366x768 at least 20 people show without scrolling, each with name, area, rostered and agreed hours and the difference |
| 4 | RED | not yet | laptop: not built: roster-grid not found | Day, week, 4 weeks and custom dates, with presets (today, this week, next week, last week) |
| 5 | RED | not yet | laptop: not built: roster-grid not found | Availability and approved leave are painted on every row before the first shift is added |
| 6 | RED | not yet | laptop: not built: roster-grid not found. phone: not built: roster-grid not found | Add a shift in one drag in under 3 seconds |
| 7 | RED | not yet | laptop: not built: roster-grid not found | Every right-click item from your videos (empty time, a shift, a person) is reachable in at most 2 clicks |
| 8 | RED | not yet | laptop: not built: roster-grid not found | From the roster, give someone leave on a day (whole day or hours, repeat for N days) |
| 9 | RED | not yet | laptop: not built: roster-grid not found | A shift can hold work, a break and a change of job, and the job change changes the cost |
| 10 | RED | not yet | laptop: not built: roster-grid not found | A 1 to 4 week repeating pattern per person fills future weeks |
| 11 | RED | not yet | laptop: not built: roster-grid not found | One button builds the week: no rule broken, everyone within 2 hours of agreed hours, nobody on leave rostered, every needed hour covered or shown as an open shift |
| 12 | RED | not yet | laptop: not built: roster-grid not found | Breaking a rule shows a named alert on that shift within a second, in words |
| 13 | RED | not yet | laptop (roster branch 1e83a6d2, production build): not built: roster-drawer-tab[data-tab="shape"] not found | Open shifts sit in a top row |
| 14 | RED | not yet | laptop: not built: roster-grid not found | One entry for many people at once (a public holiday, a meeting) |
| 15 | RED | not yet | laptop: not built: roster-grid not found | Publishing tells each person their shifts |
| 16 | RED | yes | laptop: 1 of 1 coming shifts in words; the week's 38 hours shown: no (it says 7h 36m). phone: 1 of 1 coming shifts in words; the week's 38 hours shown: no (it says 7h 36m) | Staff see their shifts and hours on their phone, in words |
| 17 | GREEN | yes | phone: clocked in 19:33, break 63 s, out 19:36: stored in 19:33, out 19:36, break 1 min, 0.04 h. laptop: clocked in 19:44, break 63 s, out 19:48: stored in 19:44, out 19:48, break 1 min, 0.04 h | Clock in and out with breaks |
| 18 | RED | not yet | laptop: not built: roster-grid not found. phone: not built: roster-grid not found | Find cover: from a shift, one click opens who can come, with phone number, hours against agreed hours, whether it causes overtime, and cost |
| 19 | RED | not yet | laptop: not built: roster-grid not found. phone: not built: roster-grid not found | One requests inbox: leave, availability, swaps, open shifts, each with the balance and who else is off |
| 20 | RED | not yet | laptop: not built: whos-in not found. phone: not built: whos-in not found | Who is in now: all 35 on one screen, minutes late shown, updating by itself |
| 21 | RED | not yet | laptop: 9 of 12 seeded problems shown (none shown for: long break, rostered and never clocked in); then not built: exceptions-row not found. phone: 9 of 12 seeded problems shown (none shown for: long break, rostered and never clocked in); then not built: exceptions-row not found | Exceptions: one row per person with plain-word flags and amounts, including people rostered who never clocked in |
| 22 | RED | not yet | laptop: not built: timecard[data-staff-id="d5b76875-0000-4000-8000-000000000001"] not found | The timecard: one person's week on one screen |
| 23 | RED | not yet | laptop: not built: exceptions-row[data-staff-id="d5b76875-0000-4000-8000-000000000003"] not found | Exception to timecard to roster and back in 3 clicks, person and week kept, with next and previous person |
| 24 | RED | not yet | laptop: not built: timecard[data-staff-id="d5b76875-0000-4000-8000-000000000008"] not found | Any day's hours are split into ordinary, evening, Saturday, Sunday, public holiday and overtime, each with rate and reason, and match Fair Work's own pay calculator |
| 25 | RED | not yet | laptop: not built: timecard-confirm[data-week="2026-12-14"] not found | Staff confirm, the manager approves, the period is closed and locked |
| 26 | RED | not yet | laptop: not built: timecard-confirm[data-week="2026-12-14"] not found | A correction after closing keeps the old value, needs a reason, and appears in the next pay |
| 27 | RED | not yet | laptop: 296 timesheets paid twice; 3251.9 of 1625.95 approved hours in pay lines; second run answered 201 | Hours can only be paid once |
| 28 | RED | not yet | laptop: not built: payslip not found | Leave balances build up and come down, and the balance staff see equals the pay slip |
| 29 | RED | yes | laptop: 35 pay lines for 35 people; 35 complete pay slips; bank file refused (409); tax office file made | A full pay run: pay slips with every line the law lists, bank file, and the tax office file ready |
| 30 | RED | not yet | laptop: not built: report-row not found | Eight reports open in under 3 seconds as PDF or Excel: weekly roster, daily team sheet on one A4 page at 35 people, agreed against rostered hours, rule breaches, short shifts, leave calendar, unapproved hours, timecard edit history |

## What is behind each written check

### Bar 1: RED

Sales forecast per day appears with no typing, from the till. Any day can be overwritten. Last week shows forecast beside actual.

**laptop (1366x768): RED.** not built: sales-plan[data-week="2026-12-28"] not found

- ok, stored data: 8 weeks of till sales are stored, and no forecast has been typed: 8105 sales, 1 typed forecasts
- RED, not built: sales-plan[data-week="2026-12-28"] not found
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

### Bar 2: RED

Each day shows hours needed and a wage target, with rostered hours and cost against them, live.

**laptop (1366x768): RED.** not built: sales-plan[data-week="2026-12-21"] not found

- ok, stored data: this week's rostered hours are stored for each day: 87.4, 97.1, 127.3, 150.3, 123.7, 111.8, 94.3
- RED, not built: sales-plan[data-week="2026-12-21"] not found
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

### Bar 3: RED

At 1366x768 at least 20 people show without scrolling, each with name, area, rostered and agreed hours and the difference. Name column and day row stay fixed. Sort by any column in one click. A week opens in under 2 seconds.

**laptop (1366x768): RED.** 20 of 35 people in sight without scrolling (needs 20); week opened in 3.05 s, middle of five (needs under 2 s); row shows name, area, rostered hours, agreed hours, difference; name column fixed, day row fixed; sorts by 5 of 5

- ok, stored data: 35 people and the week of about 150 shifts are stored: 35 people, 146 shifts
- ok, on screen after a reload: all 35 stored people have a row on the roster: 35 rows
- ok, on screen after a reload: at least 20 people rows wholly in sight without scrolling: 20 of 35 in sight (a row is 26px tall)
- ok, on screen after a reload: each row shows the name: 35 of 35
- ok, on screen after a reload: each row shows the area or areas the person is rostered in: 35 of 35 rostered people
- ok, on screen after a reload: each row shows the rostered hours stored for that person: 35 of 35
- ok, on screen after a reload: each row with agreed hours shows them: 23 of 23
- ok, on screen after a reload: each row whose rostered and agreed hours differ shows the difference, over or under: 4 of 4
- ok, on screen after a reload: one click on a heading sorts by it, for name, area, rostered hours, agreed hours and difference: all five
- ok, on screen after a reload: the name column stays fixed when the week is scrolled sideways: fixed over a 400px scroll (in a 1000px wide window)
- ok, on screen after a reload: the day row stays fixed when the people are scrolled down: fixed over a 382px scroll
- RED, on screen after a reload: the week opens in under 2 seconds: 3.1 s, the middle of five opens (3.85, 3.05, 2.91, 2.95, 3.13 s) (needs under 2 s)
- note: Cut short with dots on screen: 11 names, 15 areas. The full words are in the row but a person cannot read the end of them.
- note: The time is from asking for the page to the first person row and the first shift being drawn.
- must go red: went red as it must (10 of the 35 people are dropped from what the screen is sent): 3 things turned red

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

### Bar 9: RED

A shift can hold work, a break and a change of job, and the job change changes the cost.

**laptop (1366x768): RED.** not built: roster-grid not found

- ok, stored data: a plain 8-hour shift with no break and one job is stored to work on: 1 shift, no parts
- RED, not built: roster-grid not found
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

### Bar 10: RED

A 1 to 4 week repeating pattern per person fills future weeks. A one-off change does not break it.

**laptop (1366x768): RED.** not built: roster-grid not found

- ok, stored data: before: Ines has 3 shifts next week, none in the three weeks after, and no pattern: 3, then 0, 0, 0; no pattern
- RED, not built: roster-grid not found
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

### Bar 11: RED

One button builds the week: no rule broken, everyone within 2 hours of agreed hours, nobody on leave rostered, every needed hour covered or shown as an open shift. Locked shifts untouched. One undo.

**laptop (1366x768): RED.** not built: roster-grid not found

- ok, stored data: before: one locked shift and nothing else in the week; approved leave is stored for it: 1 shift, 2 leave rows
- RED, not built: roster-grid not found
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

### Bar 12: RED

Breaking a rule shows a named alert on that shift within a second, in words.

**laptop (1366x768): RED.** not built: roster-grid not found

- ok, stored data: set up: Al finishes at 10 pm on Monday, and Nadia has approved leave on Tuesday: 1 shift, 1 leave row
- RED, not built: roster-grid not found
- must go red: cannot be tried until it is built

### Bar 13: RED

Open shifts sit in a top row. People needed against rostered shows per hour, by area, while editing.

**laptop (1366x768): RED.** not built: roster-drawer-tab[data-tab="shape"] not found

- ok, stored data: this week has 3 open shifts stored: 3
- ok, on screen after a reload: the open row is above every person row and holds the 3 stored open shifts: above the people, 3 open chips
- RED, not built: roster-drawer-tab[data-tab="shape"] not found
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

### Bar 14: RED

One entry for many people at once (a public holiday, a meeting).

**laptop (1366x768): RED.** not built: roster-grid not found

- ok, stored data: next week is empty before the entry: 0 shifts
- RED, not built: roster-grid not found
- must go red: cannot be tried until it is built

### Bar 15: RED

Publishing tells each person their shifts. Changing a published shift inside the notice period warns the manager and records that the person was told.

**laptop (1366x768): RED.** not built: roster-grid not found

- ok, stored data: before: a draft of 3 shifts that staff cannot see: published: false
- RED, not built: roster-grid not found
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

### Bar 16: RED

Staff see their shifts and hours on their phone, in words.

**laptop (1366x768): RED.** 1 of 1 coming shifts in words; the week's 38 hours shown: no (it says 7h 36m)

- ok, stored data: the person has 5 published shifts this week, 38 hours: 5 shifts, 38 h
- ok, on screen after a reload: each of this week's shifts still to come (1) is listed with its day, start and finish in words: 1 of 1
- RED, on screen after a reload: the week's rostered hours are said in words: 38 hours is not on the page; the week heading says 7h 36m (needs 38 hours)
- ok, on screen after a reload: the page fits the screen sideways: 0px wider than the screen
- must go red: went red as it must (the person's stored shifts from today on are taken away after the expected list was read): 1 thing turned red

**phone (384x832): RED.** 1 of 1 coming shifts in words; the week's 38 hours shown: no (it says 7h 36m)

- ok, stored data: the person has 5 published shifts this week, 38 hours: 5 shifts, 38 h
- ok, on screen after a reload: each of this week's shifts still to come (1) is listed with its day, start and finish in words: 1 of 1
- RED, on screen after a reload: the week's rostered hours are said in words: 38 hours is not on the page; the week heading says 7h 36m (needs 38 hours)
- ok, on screen after a reload: the page fits the screen sideways: 0px wider than the screen
- must go red: went red as it must (the person's stored shifts from today on are taken away after the expected list was read): 1 thing turned red

### Bar 17: GREEN

Clock in and out with breaks. The real time is kept to the minute.

**phone (384x832): GREEN.** clocked in 19:33, break 63 s, out 19:36: stored in 19:33, out 19:36, break 1 min, 0.04 h

- ok, stored data: nobody is on the clock for this person at the start: 0 open
- ok, stored data: one new clock record was stored: 1 new
- ok, stored data: the stored clock-in is the real minute of the tap: stored 19:33:25, tapped 19:33:24
- ok, stored data: the stored clock-out is the real minute of the tap: stored 19:36, tapped 19:36
- ok, stored data: one break is stored, with its real start and end: started 19:34, ended 19:35
- ok, stored data: the stored break minutes are the real minutes it took: 1 min stored, the break really took 63 s
- ok, stored data: the stored hours are the minutes worked, not a rounded figure: 0.04 h stored, 0.04 h by the stored times
- ok, on screen after a reload: the person sees the shift with its real start and finish minutes: times on their "Every shift" page: 19:33 to 19:36; 07:59 to 16:00; 07:56 to 16:05; 07:56 to 16:01; 07:58 to 16:09; 07:59 to 16:14
- ok, on screen after a reload: the manager sees the same real minutes on the timesheets page: Tamsin Okafor-Lindqvist: 19:33 and 19:36
- must go red: went red as it must (the stored clock-in is rounded back to the quarter hour): 4 things turned red

**laptop (1366x768): GREEN.** clocked in 19:44, break 63 s, out 19:48: stored in 19:44, out 19:48, break 1 min, 0.04 h

- ok, stored data: nobody is on the clock for this person at the start: 0 open
- ok, stored data: one new clock record was stored: 1 new
- ok, stored data: the stored clock-in is the real minute of the tap: stored 19:44:53, tapped 19:44:52
- ok, stored data: the stored clock-out is the real minute of the tap: stored 19:48, tapped 19:48
- ok, stored data: one break is stored, with its real start and end: started 19:45, ended 19:47
- ok, stored data: the stored break minutes are the real minutes it took: 1 min stored, the break really took 63 s
- ok, stored data: the stored hours are the minutes worked, not a rounded figure: 0.04 h stored, 0.04 h by the stored times
- ok, on screen after a reload: the person sees the shift with its real start and finish minutes: times on their "Every shift" page: 19:44 to 19:48; 07:59 to 16:00; 07:56 to 16:05; 07:56 to 16:01; 07:58 to 16:09; 07:59 to 16:14
- ok, on screen after a reload: the manager sees the same real minutes on the timesheets page: Tamsin Okafor-Lindqvist: 19:44 and 19:48
- must go red: went red as it must (the stored clock-in is rounded back to the quarter hour): 4 things turned red

### Bar 18: RED

Find cover: from a shift, one click opens who can come, with phone number, hours against agreed hours, whether it causes overtime, and cost. Tap to call on a phone.

**laptop (1366x768): RED.** not built: roster-grid not found

- ok, stored data: the shift is stored, and so is who is working, on leave or unavailable then: 07:00 to 11:00 on 2026-12-26; 11 people cannot come
- RED, not built: roster-grid not found
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

**phone (384x832): RED.** not built: roster-grid not found

- ok, stored data: the shift is stored, and so is who is working, on leave or unavailable then: 07:00 to 11:00 on 2026-12-26; 11 people cannot come
- RED, not built: roster-grid not found
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

### Bar 19: RED

One requests inbox: leave, availability, swaps, open shifts, each with the balance and who else is off. One tap to answer.

**laptop (1366x768): RED.** not built: roster-grid not found

- ok, stored data: waiting in stored data: 2 leave requests, 1 request for an open shift, 1 swap: 2 leave, 2 shift requests
- RED, not built: roster-grid not found
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

**phone (384x832): RED.** not built: roster-grid not found

- ok, stored data: waiting in stored data: 2 leave requests, 1 request for an open shift, 1 swap: 2 leave, 2 shift requests
- RED, not built: roster-grid not found
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

### Bar 20: RED

Who is in now: all 35 on one screen, minutes late shown, updating by itself.

**laptop (1366x768): RED.** not built: whos-in not found

- ok, stored data: 7 people are rostered right now; one is clocked in on time and one 12 minutes late: 2 on the clock
- RED, not built: whos-in not found
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

**phone (384x832): RED.** not built: whos-in not found

- ok, stored data: 7 people are rostered right now; one is clocked in on time and one 12 minutes late: 2 on the clock
- RED, not built: whos-in not found
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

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

### Bar 28: RED

Leave balances build up and come down, and the balance staff see equals the pay slip.

**laptop (1366x768): RED.** not built: payslip not found

- ok, stored data: the person has an annual leave balance row stored: their phone shows 13.93 days
- ok, stored data: two days of approved leave are stored for the person: 1 rows
- ok, stored data: a pay run over last week was made and approved: made 201, approved 200
- ok, on screen after a reload: the balance came down by the 2 days of leave: 13.93 to 11.93 days
- RED, on screen after a reload: the balance built up after 38 worked hours were approved: 11.93 to 11.93 days (+0.000; 37.81 hours at 4 weeks a year is +0.383) (needs higher than before)
- RED, not built: payslip not found
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

### Bar 29: RED

A full pay run: pay slips with every line the law lists, bank file, and the tax office file ready. Sending it to the tax office and paying super need an outside provider's account, which you connect.

**laptop (1366x768): RED.** 35 pay lines for 35 people; 35 complete pay slips; bank file refused (409); tax office file made

- ok, stored data: 35 people have approved hours in the two weeks, and made-up bank and super details are stored: 35 people
- ok, stored data: one approved pay run with a pay line for every person who worked: run 201, approve 200, 35 pay lines for 35 people
- ok, stored data: a pay slip for every person, each with every line the law lists and nothing marked missing: 35 of 35 complete
- ok, stored data: each pay slip names the super fund and the super paid, and its gross is the stored pay line: super on 35 of 35; gross matches on 35 of 35
- RED, stored data: the bank file is a bank file: 120-character records, one payment per person, and a total equal to the net pay: answered 409: Can't create the bank file: your business's own bank account (BSB and account number) isn't recorded (needs 35 payments, 4461439 cents)
- ok, stored data: the tax office file is ready: it holds every paid person and the run's gross pay: 35 of 35 people in it; gross 56617.39 found
- ok, on screen after a reload: the pay run page lists every paid person and the gross pay: 35 of 35 people on the page; gross $56,617.39 shown
- must go red: went red as it must (the stored pay lines of 5 people are deleted after the run was approved): 4 things turned red

### Bar 30: RED

Eight reports open in under 3 seconds as PDF or Excel: weekly roster, daily team sheet on one A4 page at 35 people, agreed against rostered hours, rule breaches, short shifts, leave calendar, unapproved hours, timecard edit history.

**laptop (1366x768): RED.** not built: report-row not found

- ok, stored data: 35 people are stored for the reports to cover: 35
- RED, not built: report-row not found
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

