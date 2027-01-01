# MS-MONEY: what the business made today

**Done**
- One set of sums (`src/lib/money/made.ts`, reads in `load.ts`). Home, Cash flow, the phone and Ask Aria (`get_money_made`) all show it. Sales less refunds, GST, cost of goods, wages, super, the day's share of monthly costs, and card fees.
- A cost that is not recorded is named with a link to fix it. The figure then reads "At most", "At least", "Lost at least" or "Not known yet: 12 items have no cost".
- Refunds count on the day they are given; voided and parked bills never count. A shift over midnight is shared by time worked. Two shops are shown apart, and sales with no shop on them stand alone.
- Cash days and Safe to spend appear only with a connected or typed bank balance. Only the owner can type one (kept in `agent_settings`, `money_today`; no database change).
- Phone: a Money card on top of Today opens the Money page. No new menu place.
- MB6: one promotion check (`src/lib/promotions/`): margin, enough stock, sold out, another offer, and what could not be checked. Used by the suggestion, Ask Aria's plan and idea, the slow-day text, the till's quick idea, every saved decision and every agent proposal. Offers agents put on named items by themselves are skipped when the item is sold out or already on offer.

**Not done, and why**
- Whole-shop flash offers that agents switch on by themselves are not checked: there is no single item to check.
- Opening hours cannot be saved past midnight today (`trading-hours.ts` refuses). The sums handle such hours; until they can be saved, sales after midnight count on the next date.
- Safe to spend does not take off GST, other tax or rent still to pay. The page says so.
- Extras chosen on an item (oat milk) add no cost: Aria records none.

**Found, not changed**
- The phone's Today uses Melbourne's date for its Sales figure, so a Perth shop can see a different figure there for a few hours a day.
- Saving the monthly list replaces every `business_expenses` row, including receipts Aria saved, which come back as monthly costs.

**Proof**
- Tests for the sums, the reads (Perth, two shops, a refund, a void, a failed read) and the promotion check. Six deliberate breaks each turned a test red.
- Full suite 9,811 green, types clean. Opened in the pretend shop at 384 and 1280; its item costs are made up, so the figures there mean nothing. No production build, no real data, no model call. Ask Aria's wording was not tried with a real model.

**A person should check:** one real day against the till and the pay run; the monthly list on Cash flow is right.
