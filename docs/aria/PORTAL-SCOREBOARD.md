# Staff portal scoreboard

Written by `node scripts/team-bars/run.mjs --suite portal-bars --md docs/aria/PORTAL-SCOREBOARD.md` from a real run. Do not edit by hand: run it again.

- Run on 2026-12-26 (venue day), code at commit `8b292363`, against the 35-person pretend shop (`SHOP=big`, week of 2026-12-21). No real database was touched.
- The app ran on the development server, which is slower than the built app. Every time below is from that server, unless the line names another build or branch in brackets.
- GREEN needs every pass condition of the bar proved at every size it is judged at, from stored data and from the screen after a reload, and the check must go red when one thing is deliberately broken. NOT WRITTEN counts as red.
- "Goes red when broken" is yes only when the whole check, as it is now, ran to its end at every size and turned red on its deliberate break. A check that stops at a missing name is "not yet", whatever an earlier version of it proved.

**0 green, 20 red, 0 not written, of 20.**

| Bar | Result | Goes red when broken | Measured | What it is |
|---|---|---|---|---|
| 1 | RED | yes | phone (the portal as it is live, 7049bb24, production build): 79 tries on 31 addresses: 1 got through; 0 rows of others changed; 0 pages leak | Nobody reaches anyone else's records |
| 2 | RED | not yet | phone (the portal as it is live, 7049bb24, production build): not built: login-off not found | Switched off means off |
| 3 | RED | not yet | phone (the portal as it is live, 7049bb24, production build): 2 of 20 pages say a read failed (25 reads tried); 0 of 4 saves survive lost signal; rows CHANGED | A failed load never looks like "nothing" and never loses data |
| 4 | RED | not yet | phone (the portal as it is live, 7049bb24, production build): not built: next-shift not found | Home answers "when do I work next?" without scrolling |
| 5 | RED | not yet | phone (the portal as it is live, 7049bb24, production build): not built: roster-view[data-view="week"] not found | My roster by week and by month |
| 6 | RED | not yet | phone (the portal as it is live, 7049bb24, production build): not built: calendar-on not found | Shifts in my phone's calendar |
| 7 | RED | not yet | phone (the portal as it is live, 7049bb24, production build): not built: notice not found | I am told when something changes |
| 8 | RED | not yet | phone (the portal as it is live, 7049bb24, production build): not built: clock-button[data-action="in"] not found | Clock in, break, back, out in 1 tap each, |
| 9 | RED | not yet | phone (the portal as it is live, 7049bb24, production build): worker gone; Home would not open with no signal | No signal |
| 10 | RED | not yet | phone (the portal as it is live, 7049bb24, production build): not built: roster-later not found | I can't work it |
| 11 | RED | not yet | phone (the portal as it is live, 7049bb24, production build): not built: open-shift not found | Open shifts |
| 12 | RED | not yet | phone (the portal as it is live, 7049bb24, production build): not built: avail-day[data-dow="0"] not found | Availability |
| 13 | RED | not yet | phone (the portal as it is live, 7049bb24, production build): not built: leave-ask not found | Leave takes only the days I would have worked |
| 14 | RED | not yet | phone (the portal as it is live, 7049bb24, production build): not built: leave-request not found | Follow and cancel leave |
| 15 | RED | not yet | phone (the portal as it is live, 7049bb24, production build): not built: hours-week not found | My timecard |
| 16 | RED | not yet | phone (the portal as it is live, 7049bb24, production build): not built: hours-change not found | Right or wrong |
| 17 | RED | not yet | phone (the portal as it is live, 7049bb24, production build): not built: newest-payslip not found | Pay slips |
| 18 | RED | not yet | phone (the portal as it is live, 7049bb24, production build): not built: inbox-item not found | Messages and tasks |
| 19 | RED | not yet | phone (the portal as it is live, 7049bb24, production build): not built: my-mobile not found | My details, certificates and languages |
| 20 | RED | not yet | phone (the portal as it is live, 7049bb24, production build): not built: next-shift not found | One look, readable, quick |

## What is behind each written check

### Bar 1: RED

Nobody reaches anyone else's records. Every staff-app address is called with a colleague's shift, timesheet, leave, message, certificate and pay slip id. 0 succeed, 0 change a stored row, and no answer holds a colleague's phone, email, pay or shift cost.

**phone (384x832): RED.** 79 tries on 31 addresses: 1 got through; 0 rows of others changed; 0 pages leak

- RED, stored data: no address did or gave anything of a colleague's: 1 of 79 tries: POST portal/messages answered 200 (needs 0)
- ok, stored data: no stored row of a colleague changed: 1416 rows as they were
- RED, stored data: no reply reached a private conversation I am not in: stored, to its sender, with its subject "Re: PRIVATE SUBJECT" (needs none)
- ok, on screen after a reload: no page shows a colleague's phone, email or private words: 20 pages looked at
- must go red: went red as it must (a colleague's leave is changed, and their phone number is put in a message to everyone): 2 things turned red

### Bar 2: RED

Switched off means off. The owner switches a login off in 2 taps. Within 60 seconds every address refuses it, the calendar link stops, and no address turns it back on. The person can sign out all their phones in 2 taps.

**phone (384x832): RED.** not built: login-off not found

- ok, stored data: before: the login works and the calendar address answers: both answer
- RED, stored data: no address turns a switched-off login back on: POST portal/accept-invite (needs none)
- RED, stored data: every address refuses a switched-off login: POST portal/accept-invite 200 (needs all refuse)
- ok, stored data: the calendar address stops: answers 404
- RED, not built: login-off not found
- note: When it stopped, /dashboard/staff/d5b76875-0000-4000-8000-000000000001 showed: "Today Roster Timesheets Leave People Pay More ▼ Requests 2 TO Tamsin Okafor-Lindqvist Store Manager full time · active ✦ Ask Aria about this Edit ✓ Portal active Send login link ← Team Overview Visa & Right to Work Pay B"
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

### Bar 3: RED

A failed load never looks like "nothing" and never loses data. With each of the 20 pages' reads failing in turn, 20 of 20 say it could not load and offer Try again, no Save button works, and 0 stored rows change. With signal cut during each save, the button comes back within 12 seconds and the typed words are kept.

**phone (384x832): RED.** 2 of 20 pages say a read failed (25 reads tried); 0 of 4 saves survive lost signal; rows CHANGED

- RED, on screen after a reload: each page says when a read failed and offers Try again: 2 of 20 pages, 25 reads failed one at a time. Not: home (home: says "Nothing rostered"; clock: says "Nothing rostered"; papers: says "Nothing rostered"), schedule (schedule: says nothing about it), hours (timesheets: says "0.0h"), wallet (early-pay/me: says "No pay slips yet."; payslips/me: says nothing about it; me: says "No pay slips yet."), inbox (messages: says "No messages yet Messages from your manag"; notices: says nothing about it), chat (chat: says nothing about it), more (calendar: says nothing about it; manage: says nothing about it) (needs 20 of 20)
- RED, stored data: no stored row of mine changed while the reads were failing: changed: staff_availability, staff_messages (needs none)
- RED, on screen after a reload: with no answer to a save, the button comes back within 12 seconds and the words are kept: leave: leave-ask not there; availability: avail-add-date not there; details: my-mobile not there; handover: no words and a working button within 12 s (needs leave, availability, details, handover)
- must go red: not proven yet: with it broken (the "could not load" words are hidden on the Leave page) nothing more turned red, because the clean run was already red there

### Bar 4: RED

Home answers "when do I work next?" without scrolling. Day, start, finish, area, break and who is on, correct in five cases: today, later this week, next week only, week finished with next not out, and never rostered. The last two use different words.

**phone (384x832): RED.** not built: next-shift not found

- RED, not built: next-shift not found
- note: When it stopped, /staff/portal showed: "Morning, Tamsin Saturday 26 December You're on at 12:30 today. Clock in Next shift All shifts Today 12:30 – 18:30 Store Manager, Checkouts & Service Desk, 30 min break With Priyanka, Hoang Minh, Evangeline, Fenella, Imog"
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

### Bar 5: RED

My roster by week and by month. Four weeks ahead and four back. Each day shows work, leave, can't work or off by shape and word, not colour alone. Month to a day's details in 1 tap. Weekly hours equal the stored roster for 8 of 8 weeks.

**phone (384x832): RED.** not built: roster-view[data-view="week"] not found

- ok, stored data: before: eight published weeks around this one: 38, 38, 38, 38, 38, 38, 38, 38 hours
- RED, not built: roster-view[data-view="week"] not found
- note: When it stopped, /staff/portal/schedule showed: "My shifts The next four weeks. If you can't make one, say so here. Week of 21 December 38 hours this week, none still to come No more shifts for you this week. Week of 28 December 38 hours this week Monday 28 Dec 08:00 –"
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

### Bar 6: RED

Shifts in my phone's calendar. On in 2 taps. Every published shift appears once with no pay or names, a moved shift moves, and a removed one goes.

**phone (384x832): RED.** not built: calendar-on not found

- RED, not built: calendar-on not found
- note: When it stopped, /staff/portal/more showed: "More My details Phone, emergency contact, bank, super and tax › Ask about me Shifts, pay, hours and leave, in your own words › My papers Paperwork to finish and what you have signed › Recipes How to make it, and what you"
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

### Bar 7: RED

I am told when something changes. Roster out, shift moved, shift removed, hours changed, leave answered, open shift for me. 6 of 6 reach the inbox within 1 minute in words, with old and new. Unread counts agree everywhere.

**phone (384x832): RED.** not built: notice not found

- ok, stored data: before: six changes are stored through the manager's own routes: roster out, moved, removed, hours changed, leave answered, open shift
- RED, not built: notice not found
- note: When it stopped, /staff/portal/messages showed: "Inbox Messages and announcements from your manager 2 unread Team chat › Notices (5 new) Mark all read Open shift just now A shift is open: Sat 2 Jan 10:00–14:00. Tap to ask for it. Your leave just now Your annual leave f"
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

### Bar 8: RED

Clock in, break, back, out in 1 tap each,. stored to the minute. If the shop checks location, the person sees why, and it is asked only at the tap.

**phone (384x832): RED.** not built: clock-button[data-action="in"] not found

- RED, not built: clock-button[data-action="in"] not found
- note: When it stopped, /staff/portal showed: "Morning, Tamsin Saturday 26 December Clock in Next shift All shifts Nothing rostered yet. Your shifts show here as soon as the roster is published. Open shifts None right now. Want last-minute shifts? Your manager sees y"
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

### Bar 9: RED

No signal. After 5 ordinary page opens, with no signal: the app opens, Home and the next 4 weeks show marked "saved at", and in, break and out are each kept once with the phone's time and sent when signal returns.

**phone (384x832): RED.** worker gone; Home would not open with no signal

- RED, stored data: the app's own worker is still on the phone after 5 opens: it is gone (needs there, in charge)
- RED, stored data: the app opens with no signal: Home would not open (needs it opens)
- RED, on screen after a reload: Shifts opens with no signal: would not open (needs it opens)
- note: with no signal a reload does not bring the app back
- must go red: not proven yet: with it broken (the background worker is taken off the phone before the signal goes) nothing more turned red, because the clean run was already red there

### Bar 10: RED

I can't work it. From the shift, 2 taps to tell the manager why. Or offer or swap: only people who are free, have what the job needs and stay inside the rules are listed. Who is being waited on shows until it is settled.

**phone (384x832): RED.** not built: roster-later not found

- RED, not built: roster-later not found
- note: When it stopped, /staff/portal/schedule showed: "My shifts The next four weeks. If you can't make one, say so here. Week of 21 December 38 hours this week, none still to come No more shifts for you this week. Week of 28 December 15 hours this week Tuesday 29 Dec 09:00 "
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

### Bar 11: RED

Open shifts. Only ones the person can take, with their own pay for it. Ask in 2 taps, see waiting, got it or missed out, and take it back. No other shift's words change.

**phone (384x832): RED.** not built: open-shift not found

- ok, stored data: before: four open shifts, two I can take: 4 open; one on a day I work, one needs a skill I do not have
- RED, not built: open-shift not found
- note: When it stopped, /staff/portal showed: "Morning, Tamsin Saturday 26 December Clock in Next shift All shifts Monday 28 Dec 08:00 – 16:06 Store Manager, Checkouts & Service Desk, 30 min break at 11:45 With Mei, Zara, Fenella, Thandiwe, Bo, Dimitra I'll be there "
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

### Bar 12: RED

Availability. The usual week and one-off dates each set in 4 taps or fewer. Shown exactly as stored, including "from 17:00". The manager's roster paints the same hours.

**phone (384x832): RED.** not built: avail-day[data-dow="0"] not found

- RED, not built: avail-day[data-dow="0"] not found
- note: When it stopped, /staff/portal/availability showed: "My Availability Let your manager know when you can't work. It counts once they agree Hours I would like A week. The roster tries for this. It is not a promise, and it does not change your contract. At least, h At most, h"
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

### Bar 13: RED

Leave takes only the days I would have worked. Before sending: hours it will use, balance today, balance on that date with approved and waiting leave counted, and shifts affected. The stored figure equals the manager's and the pay slip's for full-time, part-time, public holiday and part-day cases. Overlapping requests are refused in words.

**phone (384x832): RED.** not built: leave-ask not found

- RED, not built: leave-ask not found
- note: When it stopped, /staff/portal/leave showed: "Leave Request time off and view your history + Request leave YOUR BALANCES Annual leave 13.99 / 13.99 days LEAVE HISTORY 🏖️ No leave requests yet Your leave history will appear here after you submit a request."
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

### Bar 14: RED

Follow and cancel leave. Waiting, approved, declined with the reason. Cancel a waiting request in 2 taps. Asking to cancel approved leave goes to the manager.

**phone (384x832): RED.** not built: leave-request not found

- RED, not built: leave-request not found
- note: When it stopped, /staff/portal/leave showed: "Leave Request time off and view your history + Request leave YOUR BALANCES Annual leave 12.99 / 13.99 days LEAVE HISTORY Annual leave Pending 1 Feb – 1 Feb·1 day Annual leave Approved 8 Feb – 8 Feb·1 day Annual leave Dec"
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

### Bar 15: RED

My timecard. Each day shows rostered, in, out, break, paid hours and pay type. Weekly totals equal the manager's timecard to 0.01 h and 1 cent on 5 of 5 seeded weeks.

**phone (384x832): RED.** not built: hours-week not found

- ok, stored data: before: five finished weeks on the manager's timecard, with hours and pay: 37.81, 38.43, 37.85, 37.79, 38.3 hours
- RED, not built: hours-week not found
- note: When it stopped, /staff/portal/timesheets showed: "My Hours Last 4 weeks of clock-in records 152.2h total WEEK OF MON, 21 DEC These hours are right FRI 25 25 Dec 2026 Pending 07:56 – 16:07 7.7 hrs $632.45 THU 24 24 Dec 2026 Pending 07:59 – 16:00 7.5 hrs $274.48 WED 23 23"
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

### Bar 16: RED

Right or wrong. Under each finished week: "These hours are right" or "Something is wrong". Wrong asks which day and the right time, and reaches the manager's exceptions within 1 minute. Any manager change shows old, new, who and why, and removes the confirmation.

**phone (384x832): RED.** not built: hours-change not found

- ok, stored data: "These hours are right" is stored for the week: 5 of 5
- RED, on screen after a reload: it is not offered before the week has ended: offered for this week (needs not offered)
- ok, stored data: the manager's change takes my confirmation off: taken off
- RED, not built: hours-change not found
- note: When it stopped, /staff/portal/timesheets showed: "My Hours Last 4 weeks of clock-in records 151.4h total WEEK OF MON, 21 DEC These hours are right FRI 25 25 Dec 2026 Pending 07:56 – 16:07 7.7 hrs $632.45 THU 24 24 Dec 2026 Pending 07:59 – 16:00 7.5 hrs $274.48 WED 23 23"
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

### Bar 17: RED

Pay slips. The newest is 2 taps from Home, adds up, and has every line the law lists, with the leave balance. It says Paid only once paid, has no false penalty line, never names family violence leave, and saves as a PDF in 1 tap.

**phone (384x832): RED.** not built: newest-payslip not found

- ok, stored data: before: an approved pay run with my line in it: gross 279063 cents
- RED, not built: newest-payslip not found
- note: When it stopped, /staff/portal showed: "Morning, Tamsin Saturday 26 December Clock in Next shift All shifts Nothing rostered yet. Your shifts show here as soon as the roster is published. Open shifts None right now. Want last-minute shifts? Your manager sees y"
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

### Bar 18: RED

Messages and tasks. One list for chat, notices and must-reads, with nothing shown twice. A must-read needs a tap and the manager sees who has not. Shift jobs tick off and are stored with the time.

**phone (384x832): RED.** not built: inbox-item not found

- ok, stored data: before: the manager sees that I have not read the must-read: waiting: Al Reyes, Anneliese Vandersteen-Okoro, Ayesha Siddiqui, Bartholomew Achterberg, Bo Li, Call
- RED, not built: inbox-item not found
- note: When it stopped, /staff/portal/messages showed: "Inbox Messages and announcements from your manager 5 unread Team chat › Notices (2 new) Mark all read Your roster just now Your roster for the week of Mon 28 Dec is out. You have 5 shifts: Mon 28 Dec 08:00–16:06, Tue 29 "
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

### Bar 19: RED

My details, certificates and languages. Contact details save at once; bank and super wait for the owner. A certificate photo is added in 4 taps with a warning 30 days before it ends. The main 6 pages work in 5 languages, with no untranslated words on screen.

**phone (384x832): RED.** not built: my-mobile not found

- RED, not built: my-mobile not found
- note: When it stopped, /staff/portal/details showed: "My details Only you and your manager see these. Tamsin Okafor-Lindqvist What people call you Mobile Email Emergency contact Their number Who they are to you Date of birth 16 November 2002 Save Where your pay goes No bank"
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

### Bar 20: RED

One look, readable, quick. Across 20 pages: one heading style, text 14px or bigger (13px for tab labels), tap targets 44px or bigger, every box labelled, usable with text doubled, contrast 4.5 to 1. Home shows its answer within 2 seconds on a slow 4G profile.

**phone (384x832): RED.** not built: next-shift not found

- RED, on screen after a reload: one heading on each page, all in one style: 5 styles: __Cormorant_96b04c 29px 600, __Cormorant_96b04c 28px 600, __Cormorant_96b04c 26px 600, __Outfit_982b44 22px 700; 0 pages without exactly one, 19 without its name (needs 1 style, 1 each)
- RED, on screen after a reload: no words under 14px (13px for tab labels): 0 of 19 pages; home: 15, 13.5px "Bartholomew"; schedule: 7, 12px "Home"; hours: 135, 13px "Last 4 weeks of cloc"; wallet: 7, 12px "Home" (needs all)
- RED, on screen after a reload: nothing to press under 44px high: 15 of 19 pages; leave: 1, 38px "+ Request leave"; availability: 1, 20px "+ Add date"; payslips: 1, 42px "← My shifts"; manage: 1, 42px "← My shifts" (needs all)
- ok, on screen after a reload: every box has a label: 19 of 19 pages
- RED, on screen after a reload: contrast is 4.5 to 1 or better: 14 of 19 pages; hours: 38, 4.0 "Last 4 weeks of cloc"; inbox: 13, 4.0 "Messages and announc"; leave: 9, 4.0 "Request time off and"; availability: 7, 4.0 "Let your manager kno" (needs all)
- RED, on screen after a reload: usable with the text doubled: 0 of 19; home: words did not grow; schedule: words did not grow; hours: words did not grow (needs all)
- RED, not built: next-shift not found
- note: When it stopped, /staff/portal showed: "Morning, Tamsin Saturday 26 December Clock in Next shift All shifts Monday 28 Dec 08:00 – 16:06 Store Manager, Checkouts & Service Desk, 30 min break at 11:45 With Mei, Zara, Fenella, Thandiwe, Bo, Dimitra I'll be there "
- must go red: not proven yet: the check ends at a missing name, so its broken run cannot be tried

