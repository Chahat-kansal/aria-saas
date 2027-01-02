# RUN-MS-GUARD (2 Jan 2027, branch ms-guard)

Eight items. No database change, no model call, nothing sent. Production build not run here: the coordinator runs it.

| Item | What a person can now do |
|---|---|
| MB13 | 30 attack tests on every chat: staff, till, in-store screen, website, text, email and WhatsApp threads. The holes are listed below, all closed. |
| V2 | Once Aria has read customer or staff details, a web search cannot carry a name, number or email, and she cannot open a web address she made up. A connected service nobody checked waits for a yes that shows every word. |
| M146 | System health, "Your records": five checks run every night. Payments add up, no refund above its sale, one open register, points add up, nothing below zero. It tells, it never changes a record. |
| M11P3, G3 | "Who is doing what" (`/dashboard/agents/now`): Aria, her agents and the team in one list, with one Stop everything button and a report of what had already happened. |
| V12, C-D7 | Aria interrupts at most 6 times a day; the owner sets the number. An order card closes at the end of the supplier's order day. |
| S8c, S1-2 | Approvals shows when two parts of Aria give different answers and the owner picks one. Each rule names and opens the chat it came from. |
| M248, MB12 | At the AI limit, sales, stock, roster and bookings are still answered, by code. Casuals with the same weeks are listed with the counts and "check with Fair Work or your adviser". |
| M209, M216, M186 | Tests written. What they showed is below. |

## Holes found and closed
- **The older website chat sent staff notes and unsent drafts to the model**, and cut them from the thread when it saved.
- **A visitor could open another customer's thread** by sending an id made from their phone number or email.
- The in-store screen took any made-up cookie, and could write over another shop's conversation.
- Till Aria answered a cashier as if they were the owner. It now needs the right to see reports.
- The public chat told how many of an item sold this week, and showed internal error text.
- A yes on a roster card went past the owner's own stops (`roster-check-load.ts`).
- The owner app's offline queue existed and nothing used it. Answers given with no signal are now kept and sent.
- An SEO fix was called fixed without looking at the page. The site check could be sent to a private address.
- The supplier agent wrote 50% when it did not know, and worked on when a read had failed.

## What looking at the screens showed
- A kept answer's sheet still said "kept on this phone" after it had been sent. It now closes.
- Staff, "Who is in now": one long name pushed "Not on today" off a phone for everybody. Fixed.
- System health: the Refresh button was white on white. Fixed.
- Not fixed: a browser that saved the light look in the past shows dark words on the dark dashboard. No button sets it any more.

## Changed for people who use it now
- Fraud, safety and food-safety alerts ignore quiet hours and the daily number.
- Aria on the till says less to staff who cannot see reports.

## Limits
- If `KIOSK_SESSION_SECRET` is not set in production, the in-store screen's cookie is still only checked for being there.
- The model's own web search is not covered by V2. In-store screen cards still send exact stock counts.
- Stop everything does not cut off an answer being written in chat or a file being made.
- Settling two different order amounts leaves both orders waiting for a yes.
- Suppliers' order days are recorded, not their time of day, so a card cannot close at 2 pm.

## Fair Work, read 2 Jan 2027 (stored copies, no page date shown)
- fairwork.gov.au/starting-employment/types-of-employees/casual-employees/becoming-a-permanent-employee: written notice after 6 months, 12 in a small business; the employer answers in writing within 21 days.
- fairwork.gov.au/about-us/workplace-laws/legislation-changes/closing-loopholes/casual-employment-changes: the rule from 26 Aug 2024 looks at what the job really is. A regular pattern alone does not decide it, so the screen gives counts and never a verdict.

## Proof
- Type check 0. Full tests 10,847 of 10,847. Rail guard passes. Breaks on purpose turned tests red: MB13 fixes taken out, 7; stop switch taken out, 2.
- `scripts/phone-pass/guard-flow.mjs` on the pretend shop, 384 and 1280 wide: all 17 steps passed in one run. The dashboard has one look, dark, and Staff and the owner app have one, light, so there is no second look to check.

## A person must check
1. Stop everything on the live shop on a quiet day, then Start again.
2. Whether 6 interruptions a day is the right number.
3. `KIOSK_SESSION_SECRET` is set in production.
4. The casual list against what the owner knows of those people.
