// TEAM-7 — the 30 pass-or-fail bars from "Team to OneTeam level: the plan" (25 Dec 2026), as data.
// The words and the numbers are the plan's. Nothing here is a measurement; scripts/team-bars/run.mjs does the measuring.
// `pass` is every condition a bar has to meet. A bar is GREEN only when a written check proves every one of them, at every size it is judged at.
// `sizes`: laptop = 1366x768, phone = 384x832. The plan names the jobs a phone must finish; those bars are judged at both.
const L = ['laptop'], LP = ['laptop', 'phone']
const bar = (id, stage, group, words, pass, sizes = L) => ({ id, stage, group, words, pass, sizes })

export const SHOP = { people: 35, shifts: 'about 150', laptop: { width: 1366, height: 768 }, phone: { width: 384, height: 832 } }

export const BARS = [
  bar(1, 3, 'Plan', 'Sales forecast per day appears with no typing, from the till. Any day can be overwritten. Last week shows forecast beside actual.', [
    'a forecast for each of the 7 days is on screen with nothing typed',
    'any one day can be overwritten and the new figure is stored',
    'last week shows forecast beside actual for each day',
  ]),
  bar(2, 3, 'Plan', 'Each day shows hours needed and a wage target, with rostered hours and cost against them, live.', [
    'each day shows hours needed and a wage target',
    'each day shows rostered hours and cost against them',
    'the figures change when a shift is added, with no reload',
  ]),
  bar(3, '1A', 'Build the roster', 'At 1366x768 at least 20 people show without scrolling, each with name, area, rostered and agreed hours and the difference. Name column and day row stay fixed. Sort by any column in one click. A week opens in under 2 seconds.', [
    'at 1366x768, with 35 people loaded, at least 20 people rows are fully in view without scrolling',
    'each row shows name, area, rostered hours, agreed hours and the difference',
    'the name column stays fixed when the week is scrolled sideways',
    'the day row stays fixed when the people are scrolled down',
    'sort by any column in one click',
    'the week opens in under 2 seconds',
  ]),
  bar(4, '1A', 'Build the roster', 'Day, week, 4 weeks and custom dates, with presets (today, this week, next week, last week). Filter by area. Choose and sort the columns.', [
    'day, week, 4 weeks and custom dates',
    'presets: today, this week, next week, last week',
    'filter by area',
    'choose and sort the columns',
  ]),
  bar(5, '1A', 'Build the roster', 'Availability and approved leave are painted on every row before the first shift is added.', [
    'availability is painted on the row of every person who has some, on an empty week',
    'approved leave is painted on the row of every person who has some, on an empty week',
  ]),
  bar(6, '1A', 'Build the roster', 'Add a shift in one drag in under 3 seconds. Move it in one drag. Copy it to 4 other days in 3 actions.', [
    'add a shift in one drag, in under 3 seconds',
    'move it in one drag',
    'copy it to 4 other days in 3 actions',
  ], LP),
  bar(7, '1A', 'Build the roster', 'Every right-click item from your videos (empty time, a shift, a person) is reachable in at most 2 clicks.', [
    'every item for empty time is reachable in at most 2 clicks',
    'every item for a shift is reachable in at most 2 clicks',
    'every item for a person is reachable in at most 2 clicks',
  ]),
  bar(8, '1A', 'Build the roster', 'From the roster, give someone leave on a day (whole day or hours, repeat for N days). Their shift becomes an open shift. The leave shows on their row, then on the timecard, then in pay.', [
    'leave given from the roster: whole day or hours, repeated for N days',
    'their shift becomes an open shift',
    'the leave shows on their row',
    'the leave shows on the timecard',
    'the leave shows in pay',
  ]),
  bar(9, '1A', 'Build the roster', 'A shift can hold work, a break and a change of job, and the job change changes the cost.', [
    'one shift holds work, a break and a change of job',
    'the job change changes the cost',
  ]),
  bar(10, '1A', 'Build the roster', 'A 1 to 4 week repeating pattern per person fills future weeks. A one-off change does not break it.', [
    'a 1 to 4 week repeating pattern per person fills future weeks',
    'a one-off change does not break it',
  ]),
  bar(11, '1A', 'Build the roster', 'One button builds the week: no rule broken, everyone within 2 hours of agreed hours, nobody on leave rostered, every needed hour covered or shown as an open shift. Locked shifts untouched. One undo.', [
    'one button builds the week',
    'no rule broken',
    'everyone within 2 hours of agreed hours',
    'nobody on leave rostered',
    'every needed hour covered or shown as an open shift',
    'locked shifts untouched',
    'one undo',
  ]),
  bar(12, '1A', 'Build the roster', 'Breaking a rule shows a named alert on that shift within a second, in words.', [
    'breaking a rule shows a named alert on that shift, in words',
    'within 1 second',
  ]),
  bar(13, '1A', 'Build the roster', 'Open shifts sit in a top row. People needed against rostered shows per hour, by area, while editing.', [
    'open shifts sit in a top row',
    'people needed against rostered shows per hour, by area, while editing',
  ]),
  bar(14, '1A', 'Build the roster', 'One entry for many people at once (a public holiday, a meeting).', [
    'one entry is made for many people at once',
  ]),
  bar(15, '1A', 'Publish', 'Publishing tells each person their shifts. Changing a published shift inside the notice period warns the manager and records that the person was told.', [
    'publishing tells each person their shifts',
    'changing a published shift inside the notice period warns the manager',
    'it is recorded that the person was told',
  ]),
  bar(16, '1A', 'Publish', 'Staff see their shifts and hours on their phone, in words.', [
    'staff see their shifts on their phone, in words',
    'staff see their hours on their phone, in words',
  ], LP),
  bar(17, 2, 'Run the day', 'Clock in and out with breaks. The real time is kept to the minute.', [
    'clock in, start a break, end the break and clock out all work',
    'the stored clock-in and clock-out are the real minute of each tap, not a rounded one',
    'the stored break is the real minutes it took',
    'the times shown after a reload are the same real minutes',
  ], LP),
  bar(18, 2, 'Run the day', 'Find cover: from a shift, one click opens who can come, with phone number, hours against agreed hours, whether it causes overtime, and cost. Tap to call on a phone.', [
    'from a shift, one click opens who can come',
    'each person has phone number, hours against agreed hours, whether it causes overtime, and cost',
    'tap to call on a phone',
  ], LP),
  bar(19, 2, 'Run the day', 'One requests inbox: leave, availability, swaps, open shifts, each with the balance and who else is off. One tap to answer.', [
    'one inbox holds leave, availability, swaps and open shifts',
    'each request shows the balance and who else is off',
    'one tap to answer',
  ], LP),
  bar(20, 2, 'Run the day', 'Who is in now: all 35 on one screen, minutes late shown, updating by itself.', [
    'all 35 on one screen',
    'minutes late shown',
    'updating by itself',
  ], LP),
  bar(21, '1B', 'Fix timecards', 'Exceptions: one row per person with plain-word flags and amounts, including people rostered who never clocked in. A missed clock-out is fixed in 2 clicks.', [
    'all 12 seeded problems of last week are shown, each against the right person, in plain words',
    'that includes the person rostered who never clocked in',
    'one row per person, with the amounts',
    'a missed clock-out is fixed in 2 clicks',
  ], LP),
  bar(22, '1B', 'Fix timecards', "The timecard: one person's week on one screen. Rostered, in, out, break, daily total, totals by pay type, leave balances, every edit kept with who and why. Printable.", [
    "one person's week on one screen: rostered, in, out, break, daily total",
    'totals by pay type',
    'leave balances',
    'every edit kept with who and why',
    'printable',
  ]),
  bar(23, 2, 'Fix timecards', 'Exception to timecard to roster and back in 3 clicks, person and week kept, with next and previous person. Roster and timecard can be open side by side on a laptop.', [
    'exception to timecard to roster and back in 3 clicks',
    'person and week kept',
    'next and previous person',
    'roster and timecard open side by side on a laptop',
  ]),
  bar(24, '1B', 'Approve and pay', "Any day's hours are split into ordinary, evening, Saturday, Sunday, public holiday and overtime, each with rate and reason, and match Fair Work's own pay calculator.", [
    "any day's hours are split into ordinary, evening, Saturday, Sunday, public holiday and overtime",
    'each with rate and reason',
    "they match Fair Work's own pay calculator",
  ]),
  bar(25, '1B', 'Approve and pay', 'Staff confirm, the manager approves, the period is closed and locked. A closed timecard refuses changes.', [
    'staff confirm',
    'the manager approves',
    'the period is closed and locked',
    'a closed timecard refuses changes',
  ]),
  bar(26, '1B', 'Approve and pay', 'A correction after closing keeps the old value, needs a reason, and appears in the next pay.', [
    'a correction after closing keeps the old value',
    'it needs a reason',
    'it appears in the next pay',
  ]),
  bar(27, '1B', 'Approve and pay', 'Hours can only be paid once.', [
    'two pay runs over the same dates do not both pay the same hours',
  ]),
  bar(28, '1B', 'Approve and pay', 'Leave balances build up and come down, and the balance staff see equals the pay slip.', [
    'leave balances build up and come down',
    'the balance staff see equals the pay slip',
  ]),
  bar(29, '1B', 'Approve and pay', 'A full pay run: pay slips with every line the law lists, bank file, and the tax office file ready. Sending it to the tax office and paying super need an outside provider\'s account, which you connect.', [
    'pay slips with every line the law lists',
    'bank file',
    'the tax office file ready',
  ]),
  bar(30, 4, 'Report', 'Eight reports open in under 3 seconds as PDF or Excel: weekly roster, daily team sheet on one A4 page at 35 people, agreed against rostered hours, rule breaches, short shifts, leave calendar, unapproved hours, timecard edit history.', [
    'eight reports: weekly roster, daily team sheet, agreed against rostered hours, rule breaches, short shifts, leave calendar, unapproved hours, timecard edit history',
    'each opens in under 3 seconds',
    'as PDF or Excel',
    'the daily team sheet fits one A4 page at 35 people',
  ]),
]
