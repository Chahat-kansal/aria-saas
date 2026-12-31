# RUN: M15 PAYDAY-SUPER-1 (27 Dec 2026)

Founder: "talk to other chat and start mega sprints". The chats cannot message each other, so the claim is in the sprint index: this chat runs the mega sprints from M15.

## What was wrong
- **The BAS page still made super quarterly**, due 28 days after the BAS. Live, Sip has a row for October to December due 28 March 2027. By law it is due 7 business days after each pay day.
- **The due date on a pay run counted from the day it was approved**, not the day it was paid, and counted public holidays as business days.

## What it does now
- Payroll > Super (and BAS > Super): each pay's super, its last day, "I've sent it", late said plainly, and what is coming from hours worked and published rosters.
- Business days follow the ATO's definition: no weekends, no public holiday covering the whole of any state. A new person's first super has 20 days, and a later pay inside that time shares the date.
- One reminder a pay, at 3 business days left. The nightly BAS job sends it.
- The BAS writes no quarterly super row from July 2026. Older quarters still show.

## Decisions
- **No schema change.** "Super sent on" is a line in the pay run's own notes, beside "Marked as paid on". The write only lands if the run has not changed since it was read.
- **Sent is not received.** The owner says when they sent it; the page shows the last day to arrive beside it.
- Sip's wrong live row is left alone (no deletes) and no longer shown or reminded about.
- When nobody has marked a pay as paid, the day of approval stands in, and the page says so.

## Checked
- 10 new tests; two dates are the ATO's own worked examples. Four older expectations changed because public holidays no longer count. Mutation: holidays put back in, 3 tests red.
- `scripts/phone-pass/super-flow.mjs`, 4 steps, 390 and 1280 wide.

## Not checked
- Out-of-cycle pays (a bonus between pay days) can be due later under LI 2026/20. Aria shows the ordinary, earlier date.
- "What is coming" is 12% of wages, so overtime makes it a little high. The page says "about".
- New person = their start date falls inside the first pay Aria has for them. No start date on file: ordinary date.

## Cost
No LLM call: +$0.0000/business/day
