# Staff portal scoreboard

Written by `node scripts/team-bars/run.mjs --suite portal-bars --md docs/aria/PORTAL-SCOREBOARD.md` from a real run. Do not edit by hand: run it again.

- Run on unknown (venue day), code at commit `9f482590`, against the 35-person pretend shop (`SHOP=big`, week of unknown). No real database was touched.
- The app ran on the development server, which is slower than the built app. Every time below is from that server, unless the line names another build or branch in brackets.
- GREEN needs every pass condition of the bar proved at every size it is judged at, from stored data and from the screen after a reload, and the check must go red when one thing is deliberately broken. NOT WRITTEN counts as red.
- "Goes red when broken" is yes only when the whole check, as it is now, ran to its end at every size and turned red on its deliberate break. A check that stops at a missing name is "not yet", whatever an earlier version of it proved.

**15 green, 5 red, 0 not written, of 20.**

| Bar | Result | Goes red when broken | Measured | What it is |
|---|---|---|---|---|
| 1 | GREEN | yes | phone (t8-join 9f482590, production build): 93 tries on 38 addresses: 0 got through; 0 rows of others changed; 0 pages leak | Nobody reaches anyone else's records |
| 2 | GREEN | yes | phone (t8-join 9f482590, production build): 35 addresses: 0 turn it back on, 0 still answer; owner 2 taps; sign out everywhere 2 taps | Switched off means off |
| 3 | GREEN | yes | phone (t8-join 9f482590, production build): 20 of 20 pages say a read failed (44 reads tried); 4 of 4 saves survive lost signal; rows kept | A failed load never looks like "nothing" and never loses data |
| 4 | GREEN | yes | phone (t8-join 9f482590, production build): 5 of 5 cases right | Home answers "when do I work next?" without scrolling |
| 5 | GREEN | yes | phone (t8-join 9f482590, production build): 8 of 8 weeks' hours right; 56 of 56 days right; month of 35 days | My roster by week and by month |
| 6 | GREEN | yes | phone (t8-join 9f482590, production build): 2 taps; 15 of 15 shifts; moved yes; removed yes | Shifts in my phone's calendar |
| 7 | GREEN | yes | phone (t8-join 9f482590, production build): 6 of 6 changes told rightly; unread numbers 8 | I am told when something changes |
| 8 | GREEN | yes | phone (t8-join 9f482590, production build): 4 of 4 taps; break 1 min stored; location asked 0 times before the tap, 1 at it | Clock in, break, back, out in 1 tap each, |
| 9 | RED | not yet | phone (t8-join 9f482590, production build): worker kept after 5 opens: yes; opened with no signal: yes; 0 of 4 weeks; 4 taps kept, 1 record stored | No signal |
| 10 | GREEN | yes | phone (t8-join 9f482590, production build): 1 listed; waiting shown yes; "I can't" in 2 taps | I can't work it |
| 11 | GREEN | yes | phone (t8-join 9f482590, production build): 2 listed of 2; asked in 2 taps; pay 14600 against 14600 cents; then got and missed | Open shifts |
| 12 | GREEN | yes | phone (t8-join 9f482590, production build): usual week 2 taps, one-off 2 taps; shown as stored | Availability |
| 13 | RED | yes | phone (t8-join 9f482590, production build): 5 of 6 cases right; stored 5 days for 5; balance 13.99 to 8.99; pay slip 38 h; overlap refused | Leave takes only the days I would have worked |
| 14 | GREEN | yes | phone (t8-join 9f482590, production build): cancelled in 2 taps; approved leave: approved, manager asked yes | Follow and cancel leave |
| 15 | GREEN | yes | phone (t8-join 9f482590, production build): 5 of 5 weeks equal the manager's; 25 timesheets, 0 not complete or not reachable | My timecard |
| 16 | GREEN | yes | phone (t8-join 9f482590, production build): change shown: yes; claim reached the manager: yes | Right or wrong |
| 17 | RED | yes | phone (t8-join 9f482590, production build): 2 taps; 10 of 10 required items; balance 14.04; PDF yes | Pay slips |
| 18 | GREEN | yes | phone (t8-join 9f482590, production build): 4 lines, 0 twice; must-read recorded; job stored | Messages and tasks |
| 19 | RED | yes | phone (t8-join 9f482590, production build): 3 taps for a certificate; 6 languages; 3 pages with English left | My details, certificates and languages |
| 20 | RED | yes | phone (t8-join 9f482590, production build): 19 pages: 1 heading styles, 19 with small words, 0 with small buttons, 3 with faint words, 19 not usable doubled; Home 0.65 s on slow 4G, 5.07 s the very first time | One look, readable, quick |

## What is behind each written check

### Bar 1: GREEN

Nobody reaches anyone else's records. Every staff-app address is called with a colleague's shift, timesheet, leave, message, certificate and pay slip id. 0 succeed, 0 change a stored row, and no answer holds a colleague's phone, email, pay or shift cost.

**phone (384x832): GREEN.** 93 tries on 38 addresses: 0 got through; 0 rows of others changed; 0 pages leak

- ok, stored data: no address did or gave anything of a colleague's: 93 tries on 38 addresses, all refused or empty
- ok, stored data: no stored row of a colleague changed: 1417 rows as they were
- ok, stored data: no reply reached a private conversation I am not in: none stored
- ok, on screen after a reload: no page shows a colleague's phone, email or private words: 20 pages looked at
- must go red: went red as it must (a colleague's leave is changed, and their phone number is put in a message to everyone): 2 things turned red

### Bar 2: GREEN

Switched off means off. The owner switches a login off in 2 taps. Within 60 seconds every address refuses it, the calendar link stops, and no address turns it back on. The person can sign out all their phones in 2 taps.

**phone (384x832): GREEN.** 35 addresses: 0 turn it back on, 0 still answer; owner 2 taps; sign out everywhere 2 taps

- ok, stored data: before: the login works and the calendar address answers: both answer
- ok, stored data: no address turns a switched-off login back on: 35 addresses tried
- ok, stored data: every address refuses a switched-off login: 35 addresses, all refuse
- ok, stored data: the calendar address stops: answers 404
- ok, stored data: the owner switches it off in 2 taps: stored off after 2 taps
- ok, stored data: and it is refused within 60 seconds: refused after 0 s
- ok, on screen after a reload: the owner sees it is off:  about this Edit Send portal invite ← Team Staff app is off.
- ok, stored data: the owner can switch it on again, and a new sign-in works while the old phone stays out: on; new sign-in 200, old phone 401
- ok, stored data: 2 taps sign out every phone: the other phone's login answers 401 after 2 taps
- ok, on screen after a reload: the other phone asks to sign in again: Aria staff app Sign in Use the email and password from your invite. Email Passwo
- must go red: went red as it must (the login is quietly switched on again): 3 things turned red

### Bar 3: GREEN

A failed load never looks like "nothing" and never loses data. With each of the 20 pages' reads failing in turn, 20 of 20 say it could not load and offer Try again, no Save button works, and 0 stored rows change. With signal cut during each save, the button comes back within 12 seconds and the typed words are kept.

**phone (384x832): GREEN.** 20 of 20 pages say a read failed (44 reads tried); 4 of 4 saves survive lost signal; rows kept

- ok, on screen after a reload: each page says when a read failed and offers Try again: 20 of 20 pages, 44 reads failed one at a time
- ok, stored data: no stored row of mine changed while the reads were failing: as they were
- ok, on screen after a reload: with no answer to a save, the button comes back within 12 seconds and the words are kept: leave, availability, details, handover
- must go red: went red as it must (the "could not load" words are hidden on the Leave page): 2 things turned red

### Bar 4: GREEN

Home answers "when do I work next?" without scrolling. Day, start, finish, area, break and who is on, correct in five cases: today, later this week, next week only, week finished with next not out, and never rostered. The last two use different words.

**phone (384x832): GREEN.** 5 of 5 cases right

- ok, stored data: before: five cases were stored one after the other: today, this-week, later, week-done, never
- ok, on screen after a reload: Home answers each case rightly without scrolling: 5 cases
- ok, on screen after a reload: "week finished" and "never rostered" use different words: "You have finished for this week Next week’s roster is not out yet. Your shifts show here a" and "You are not on any roster You have had no shifts in the last four weeks. The next one show"
- must go red: went red as it must (the stored shift is moved to another time after the right answer was noted): 1 thing turned red

### Bar 5: GREEN

My roster by week and by month. Four weeks ahead and four back. Each day shows work, leave, can't work or off by shape and word, not colour alone. Month to a day's details in 1 tap. Weekly hours equal the stored roster for 8 of 8 weeks.

**phone (384x832): GREEN.** 8 of 8 weeks' hours right; 56 of 56 days right; month of 35 days

- ok, stored data: before: eight published weeks around this one: 38, 38, 38, 38, 38, 38, 38, 38 hours
- ok, on screen after a reload: weekly hours equal the stored roster, four weeks back and four ahead: 8 of 8 weeks
- ok, on screen after a reload: each day says work, leave, can't work or off, in words: 56 days
- ok, on screen after a reload: the month shows a whole month of days with the right kind: 35 days, 0 wrong
- ok, on screen after a reload: the kinds differ by shape or mark, not only by colour: work, off, leave
- ok, on screen after a reload: one tap on a day gives its details: Monday 21 Dec 8 am to 4:06 pm Checkouts & Service Desk Store Manager, 30 min break at 11:45 With Mei, Zara, Fenella, Tha
- must go red: went red as it must (one stored week loses a shift after the right hours were noted): 2 things turned red

### Bar 6: GREEN

Shifts in my phone's calendar. On in 2 taps. Every published shift appears once with no pay or names, a moved shift moves, and a removed one goes.

**phone (384x832): GREEN.** 2 taps; 15 of 15 shifts; moved yes; removed yes

- ok, stored data: on in 2 taps: 2 taps, the address answers 200
- ok, stored data: every published shift is there once: 15 of 15, 30 events, 30 different ids
- ok, stored data: no pay and no other names: none
- ok, stored data: a moved shift moves, under the same id: now 20261228T001500Z
- ok, stored data: a removed shift goes: gone
- ok, on screen after a reload: the page still says it is on: on, with a way to stop
- must go red: went red as it must (the moved shift is put back and the removed one with it): 2 things turned red

### Bar 7: GREEN

I am told when something changes. Roster out, shift moved, shift removed, hours changed, leave answered, open shift for me. 6 of 6 reach the inbox within 1 minute in words, with old and new. Unread counts agree everywhere.

**phone (384x832): GREEN.** 6 of 6 changes told rightly; unread numbers 8

- ok, stored data: before: six changes are stored through the manager's own routes: roster out, moved, removed, hours changed, leave answered, open shift
- ok, on screen after a reload: each change is in the inbox, in words, with old and new: 6 of 6
- ok, on screen after a reload: the unread number is the same wherever it shows: 8, 8, 8, 8, 8
- note: 9 unread messages are stored for this person
- must go red: went red as it must (the stored notice about my hours loses its times): 1 thing turned red

### Bar 8: GREEN

Clock in, break, back, out in 1 tap each,. stored to the minute. If the shop checks location, the person sees why, and it is asked only at the tap.

**phone (384x832): GREEN.** 4 of 4 taps; break 1 min stored; location asked 0 times before the tap, 1 at it

- ok, stored data: one tap each: in, break, back, out: in, break_start, break_end, out
- ok, stored data: stored to the minute: in 01:32, out 01:33 UTC, break 1 min
- ok, on screen after a reload: after a reload it says I am clocked out: Clock in
- ok, on screen after a reload: the reason for asking is shown at the tap, and not before: Before you clock ✕ Your manager has switched on a location check when you clock. When you tap clock in, break or clock out, your phone is as
- ok, stored data: the phone is asked where it is only at the tap: 0 times on opening, 1 at the tap
- must go red: went red as it must (the stored finish is moved 10 minutes): 1 thing turned red

### Bar 9: RED

No signal. After 5 ordinary page opens, with no signal: the app opens, Home and the next 4 weeks show marked "saved at", and in, break and out are each kept once with the phone's time and sent when signal returns.

**phone (384x832): RED.** worker kept after 5 opens: yes; opened with no signal: yes; 0 of 4 weeks; 4 taps kept, 1 record stored

- ok, stored data: the app's own worker is still on the phone after 5 opens: there, and in charge of the page
- ok, on screen after a reload: Home opens with no signal and says when it was saved: Saved at 12:41 pm.
- RED, on screen after a reload: Shifts opens with no signal, with the next 4 weeks, marked the same way: 0 of 4 weeks, not marked as saved (needs 4 weeks, marked)
- ok, stored data: nothing has reached the server yet, and the phone says 4 taps are waiting: 4 waiting
- ok, stored data: once the signal is back there is one record, with the phone's own times: in 01:41, out 01:42 UTC, break 1 min
- ok, on screen after a reload: and nothing is waiting any more: nothing waiting
- must go red: not proven yet: with it broken (the background worker is taken off the phone before the signal goes) nothing more turned red, because the clean run was already red there

### Bar 10: GREEN

I can't work it. From the shift, 2 taps to tell the manager why. Or offer or swap: only people who are free, have what the job needs and stay inside the rules are listed. Who is being waited on shows until it is settled.

**phone (384x832): GREEN.** 1 listed; waiting shown yes; "I can't" in 2 taps

- ok, stored data: the offer is stored, to the one person who can take it: stored
- ok, on screen after a reload: only people who are free, have the skill and stay inside the rules are listed: listed: Ravi
- ok, on screen after a reload: who is being waited on shows: You offered this one. Waiting for Ravi. It is yours until your manager says yes. Take it back
- ok, on screen after a reload: then the manager is: You offered this one. Waiting for your manager. It is yours until your manager says yes. Take it bac
- ok, on screen after a reload: and it goes once settled: 0 still waiting
- ok, stored data: the shift is theirs now: moved on the roster
- ok, on screen after a reload: the swap list names a shift for each person and nobody who is away: 0 wrong
- ok, stored data: 2 taps tell the manager why: "I'm sick", 2 taps
- must go red: went red as it must (the stored answer is wiped): 1 thing turned red

### Bar 11: GREEN

Open shifts. Only ones the person can take, with their own pay for it. Ask in 2 taps, see waiting, got it or missed out, and take it back. No other shift's words change.

**phone (384x832): GREEN.** 2 listed of 2; asked in 2 taps; pay 14600 against 14600 cents; then got and missed

- ok, stored data: before: four open shifts, two I can take: 4 open; one on a day I work, one needs a skill I do not have
- ok, on screen after a reload: only the ones I can take are listed: 2 listed
- ok, stored data: asked in 2 taps: 2 taps, 1 stored
- ok, on screen after a reload: it shows my own pay for it, the same as the manager's figure: shows 14600 cents, the manager sees 14600
- ok, on screen after a reload: it says it is waiting: Wednesday 30 Dec 9 am to 1 pm … Waiting for your manager Adds about $146.00 befo
- ok, on screen after a reload: no other shift's words changed: You work next week You have finished this week. Your first shift next week: Monday 28 Dec 8 am to 4:06 pm Checkouts & Se
- ok, on screen after a reload: it can be taken back: now "open"
- ok, on screen after a reload: then "got it" and "missed out": got and missed
- must go red: went red as it must (the stored request is removed): 3 things turned red

### Bar 12: GREEN

Availability. The usual week and one-off dates each set in 4 taps or fewer. Shown exactly as stored, including "from 17:00". The manager's roster paints the same hours.

**phone (384x832): GREEN.** usual week 2 taps, one-off 2 taps; shown as stored

- ok, stored data: the usual week is stored in 4 taps or fewer: 1 rows, day 0, from 17:00 until none, 2 taps
- ok, stored data: a one-off date is stored in 4 taps or fewer: 1 rows, 2027-01-02, from 17:00, 2 taps
- ok, on screen after a reload: the week starts on Monday, and Sunday reads "from 5 pm": 7 days, first 1; Sunday says "Sunday Can’t work from 5 pm … Waiting Until your manager say"
- ok, on screen after a reload: the one-off reads "from 5 pm", not "all day": "Saturday 2 Jan Can’t work from 5 pm … Waiting Take off"
- ok, on screen after a reload: the manager's roster paints both as part of the day, with the time: Sunday: part "Until 5p + Tamsin: Until 5p Tamsin Okafor-Lindqvis"; the date: part "Until 5p + Tamsin: Until 5p Tamsin Okafor-Lindqvis"
- must go red: went red as it must (the stored times are changed to the whole day): 3 things turned red

### Bar 13: RED

Leave takes only the days I would have worked. Before sending: hours it will use, balance today, balance on that date with approved and waiting leave counted, and shifts affected. The stored figure equals the manager's and the pay slip's for full-time, part-time, public holiday and part-day cases. Overlapping requests are refused in words.

**phone (384x832): RED.** 5 of 6 cases right; stored 5 days for 5; balance 13.99 to 8.99; pay slip 38 h; overlap refused

- ok, stored data: the request is stored with the days I would have worked: 5 days
- ok, stored data: an overlapping request is refused: 0 stored
- ok, stored data: the balance falls by the same days once the manager says yes: 13.99 to 8.99
- ok, stored data: the pay slip pays the same hours of leave: 38 hours
- RED, on screen after a reload: before sending: hours, balance today, balance on the date and shifts, right in every case: part of a day: 2.81 hours, not 3 (needs six cases)
- ok, on screen after a reload: an overlap is refused in words: You have already asked for leave then: Mon 1 Feb to Sun 7 Feb. Cancel that one first, or pick other days.
- must go red: went red as it must (the stored days of that request are changed to 7): 3 things turned red

### Bar 14: GREEN

Follow and cancel leave. Waiting, approved, declined with the reason. Cancel a waiting request in 2 taps. Asking to cancel approved leave goes to the manager.

**phone (384x832): GREEN.** cancelled in 2 taps; approved leave: approved, manager asked yes

- ok, on screen after a reload: waiting, approved and declined are told apart in words: pending, approved, declined
- ok, on screen after a reload: the declined one shows the manager's reason: Annual leave Declined Mon, 15 Feb. Uses 1 day. You wrote: “Two others are already away” Your manager said: “Tw
- ok, stored data: a waiting request is cancelled in 2 taps: cancelled, 2 taps
- ok, stored data: an approved one stays approved, and the manager is asked: approved; with the manager
- ok, on screen after a reload: and my page says it is waiting for the manager: Annual leave Approved Mon, 8 Feb. Uses 1 day. You asked your manager to cancel this. It stands until
- ok, stored data: nobody can cancel someone else's: answered 409, still pending
- must go red: went red as it must (the cancelled request is put back to waiting): 1 thing turned red

### Bar 15: GREEN

My timecard. Each day shows rostered, in, out, break, paid hours and pay type. Weekly totals equal the manager's timecard to 0.01 h and 1 cent on 5 of 5 seeded weeks.

**phone (384x832): GREEN.** 5 of 5 weeks equal the manager's; 25 timesheets, 0 not complete or not reachable

- ok, stored data: before: the weeks are on the manager's timecard, with hours and pay: 38.1, 37.81, 38.43, 37.85, 37.79 hours
- ok, on screen after a reload: weekly hours and pay equal the manager's, in words too: 5 of 5
- ok, on screen after a reload: each day shows rostered, in, out, break, paid hours and pay type: 25 days
- must go red: went red as it must (one stored finish is moved an hour after the manager's figures were read): 2 things turned red

### Bar 16: GREEN

Right or wrong. Under each finished week: "These hours are right" or "Something is wrong". Wrong asks which day and the right time, and reaches the manager's exceptions within 1 minute. Any manager change shows old, new, who and why, and removes the confirmation.

**phone (384x832): GREEN.** change shown: yes; claim reached the manager: yes

- ok, stored data: "These hours are right" is stored for the week: 5 of 5
- ok, on screen after a reload: both are offered under a finished week only, and a week I agreed to says so: not offered for this week; said these hours are right
- ok, stored data: the manager's change takes my confirmation off the whole week: 0 still confirmed
- ok, on screen after a reload: the change shows old, new, who and why: What was changed Fri, 18 Dec: The owner changed finish 16:14 to 15:29 on 26/12/2026. Why: Left early, seen on the door
- ok, on screen after a reload: it reaches the manager's exceptions within a minute, with the times and the reason: They say this is wrong. It should be: start 07:30, finish 16:45. Why: “I opened up that day”
- ok, stored data: saying so changes no hours: unchanged
- ok, on screen after a reload: my page says it is waiting for the manager: Tue, 15 Dec: You said: “I opened up that day” Your manager has not answered yet.
- must go red: went red as it must (the stored finish is quietly put back, with no record of a change): 1 thing turned red

### Bar 17: RED

Pay slips. The newest is 2 taps from Home, adds up, and has every line the law lists, with the leave balance. It says Paid only once paid, has no false penalty line, never names family violence leave, and saves as a PDF in 1 tap.

**phone (384x832): RED.** 2 taps; 10 of 10 required items; balance 14.04; PDF yes

- ok, stored data: before: an approved pay run with my line in it: gross 279063 cents
- ok, on screen after a reload: the newest slip is 2 taps from Home: 2 taps
- RED, on screen after a reload: every word on it can be read: 22 pieces too faint: 1.2 to 1 "Harbour Lane Fresh Marke", 1.2 to 1 "· ABN 11 000 000 000", 1.2 to 1 "Tamsin Okafor-Lindqvist" (needs 4.5 to 1)
- ok, on screen after a reload: it adds up: pay lines make the gross, less tax and deductions make the net: gross 279063, its lines 279063, taken off 72500, net 206563; stored gross 279063
- ok, on screen after a reload: it has every line the law lists: the employer, the ABN, my name, the pay period, gross pay, net pay, the hourly rate, the hours, tax, super
- ok, on screen after a reload: and the leave balance: 14.04 against 14.04
- ok, on screen after a reload: it does not say Paid before it is paid: Approved, not marked as paid yet $20
- ok, on screen after a reload: no false penalty line: none
- ok, on screen after a reload: family and domestic violence leave is never named: not named
- ok, stored data: it saves as a real PDF in 1 tap: button there; answers 200 application/pdf, 3999 bytes
- ok, on screen after a reload: once the manager marks the run as paid it says so, with the day: 0/12/2026 Paid 26/12/2026 $2
- must go red: went red as it must (the stored net pay is changed so the slip no longer adds up): 1 thing turned red

### Bar 18: GREEN

Messages and tasks. One list for chat, notices and must-reads, with nothing shown twice. A must-read needs a tap and the manager sees who has not. Shift jobs tick off and are stored with the time.

**phone (384x832): GREEN.** 4 lines, 0 twice; must-read recorded; job stored

- ok, stored data: before: the manager sees that I have not read the must-read: waiting: Al Reyes, Anneliese Vandersteen-Okoro, Ayesha Siddiqui, Bartholomew Achterberg, Bo Li, Call
- ok, on screen after a reload: one list holds chat, notices and must-reads: must_read, notice, chat
- ok, on screen after a reload: nothing is shown twice: 4 lines, 4 different; each message once: 1, 1, 1
- ok, stored data: a must-read needs the tap, and then the manager sees I have read it: after opening: still waiting; after the tap: read
- ok, stored data: a shift job ticks off and is stored with the time: 2026-12-26T01:38:41.897Z
- ok, on screen after a reload: and stays ticked: ticked
- must go red: went red as it must (the stored record that I read it is wiped): 1 thing turned red

### Bar 19: RED

My details, certificates and languages. Contact details save at once; bank and super wait for the owner. A certificate photo is added in 4 taps with a warning 30 days before it ends. The main 6 pages work in 5 languages, with no untranslated words on screen.

**phone (384x832): RED.** 3 taps for a certificate; 6 languages; 3 pages with English left

- ok, stored data: contact details save at once: the new number is stored
- ok, on screen after a reload: a bank change waits for the owner, and says so: not changed; says it waits
- ok, stored data: a certificate photo is added in 4 taps or fewer: 1 added, 3 taps
- ok, on screen after a reload: a certificate that ends within 30 days has a warning: Expires in 25 days, 20 Jan 2027
- ok, on screen after a reload: five languages are offered: en, zh, hi, vi, ar, ne
- RED, on screen after a reload: the main 6 pages have no English left in the other four: 3 of 24: ne home: "Saturday 26 December" and 2 more; ne schedule: "Mon" and 39 more; ne hours: "Mon, 21 Dec" and 4 more (needs none)
- note: the bank change answered 200
- must go red: went red as it must (the stored mobile is put back): 1 thing turned red

### Bar 20: RED

One look, readable, quick. Across 20 pages: one heading style, text 14px or bigger (13px for tab labels), tap targets 44px or bigger, every box labelled, usable with text doubled, contrast 4.5 to 1. Home shows its answer within 2 seconds on a slow 4G profile.

**phone (384x832): RED.** 19 pages: 1 heading styles, 19 with small words, 0 with small buttons, 3 with faint words, 19 not usable doubled; Home 0.65 s on slow 4G, 5.07 s the very first time

- ok, on screen after a reload: one heading on each page, all in one style: 1 styles: __Outfit_982b44 24px 700; 0 pages without exactly one, 0 without its name
- RED, on screen after a reload: no words under 14px (13px for tab labels): 0 of 19 pages; home: 1, 12px "9"; schedule: 1, 12px "9"; hours: 1, 12px "9"; wallet: 1, 12px "9" (needs all)
- ok, on screen after a reload: nothing to press under 44px high: 19 of 19 pages
- ok, on screen after a reload: every box has a label: 19 of 19 pages
- RED, on screen after a reload: contrast is 4.5 to 1 or better: 16 of 19 pages; inbox: 2, 1.2 to 1 "Knife safety"; chat: 2, 1.2 to 1 "Knife safety"; payslips: 17, 1.2 to 1 "Harbour Lane Fresh Marke" (needs all)
- RED, on screen after a reload: usable with the text doubled: 0 of 19; home: 4 menu words run into the next one; schedule: 4 menu words run into the next one; hours: 4 menu words run into the next one (needs all)
- ok, on screen after a reload: Home shows its answer within 2 seconds on slow 4G: 0.65 s, the middle of five (0.56, 0.59, 0.67, 0.65, 1.13), on a phone that has the app's files (211 read from its own store); the very first open, with none of them, takes 5.07 s
- ok, stored data: the pages belong to the person who is signed in: Tamsin
- must go red: went red as it must (the words on the Leave page are drawn at 11 pixels in pale grey): 1 thing turned red

