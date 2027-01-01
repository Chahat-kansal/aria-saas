# MS-MONEY: what the business made today

**Done**
- One set of sums (`src/lib/money/made.ts`, reads in `load.ts`). Home, Cash flow, the phone and Ask Aria (`get_money_made`) all show it. Sales less refunds, GST, cost of goods, wages, super, the day's share of monthly costs, and card fees.
- A cost that is not recorded is named with a link to fix it. The figure then reads "At most", "At least", "Lost at least" or "Not known yet: 12 items have no cost".
- Refunds count on the day they are given; voided and parked bills never count. A shift over midnight is shared by time worked. Two shops are shown apart, and sales with no shop on them stand alone.
- Cash days and Safe to spend appear only with a connected or typed bank balance. Only the owner can type one (kept in `agent_settings`, `money_today`; no database change).
- Phone: a Money card on top of Today opens the Money page. No new menu place.
- MB6: one promotion check (`src/lib/promotions/`): margin, enough stock, sold out, another offer, and what could not be checked. Used by the suggestion, Ask Aria's plan and idea, the slow-day text, the till's quick idea, every saved decision and every agent proposal. Offers agents put on named items by themselves are skipped when the item is sold out or already on offer.

**Not done, and why**
- Safe to spend does not take off GST, other tax or rent still to pay. The page says so.
- Extras chosen on an item (oat milk) add no cost: Aria records none.

**Proof**
- Tests for the sums, the reads (Perth, two shops, a refund, a void, a failed read) and the promotion check. Six deliberate breaks each turned a test red.
- Full suite 9,811 green, types clean. Opened in the pretend shop at 384 and 1280; its item costs are made up, so the figures there mean nothing. No production build, no real data, no model call. Ask Aria's wording was not tried with a real model.

**A person should check:** one real day against the till and the pay run; the monthly list on Cash flow is right.

## Second round (1 Jan 2027), on ms-1 25633cc5

**Done**
1. Saving monthly costs replaces only the monthly rows it shows. Receipts, dated bills and supplier bills in the same table are neither shown, copied nor deleted. Aria now always stamps a saved receipt at midnight on its day, which is how the two are told apart.
2. The phone's Sales and Labour tiles use the shop's own date and zone.
3. A shop can save a closing time after midnight, up to 6:00 am and 18 hours long (9 am to 5 am is refused as a slip for pm). One reading in `src/lib/trading-hours.ts`: `daySpan`, `lastNight`, `spanAt`. No database change.
4. Agents' whole-shop flash offers go through the promotion check. Stopped when another offer covers every item, when something would sell below cost, or when it could not be checked.

**Every reader of opening hours**
| Where | Now |
|---|---|
| Open badge: menu, menu by link, store, cart, locations, and the till's menu preview | `lastNight` / `spanAt` |
| Online ordering | Shows the badge only. No order route refuses by opening hours, before or now |
| Bookings: times offered, first set-up, Bookings page default | Times run to closing. The last start is before midnight, because a booking belongs to the date it starts on |
| Website chat: appointment check | `lastNight`, `daySpan`. Its hours text says "5:00 pm – 2:00 am" |
| Roster build, hours needed, open shifts, sales plan, roster drawing, night-fill detection | Built and drawn to closing. After midnight the next weekday's rules and sales are used |
| Made today, the phone's tiles | The day ends at closing time |
| Ask Aria: venue facts, calendar tool | Says open on last night's hours, and "closes next morning" |
| Ask Aria: business snapshot, query list, onboarding, setup guide, tour counts | Pass the times on or count rows only |
| Till refund watch, staff export watch | 1 am is last night, not "closed" |
| Flash revenue agent | A late shop uses its own hours. Others keep 7 to 22 |
| Labour agent | A late shop's own hours say when it is quiet |
| Licence hours (`lib/licence/alcohol.ts`) | Separate, untouched. A test holds a 2 am close with an 11 pm licence |

A test lists the files that may hold the two times without the helper; a new one turns it red.

**Not done**
- Reports and the dashboard's "Revenue today" still count midnight to midnight, so a late shop sees two different day totals. Changing every report is its own job.
- The hours editor was not opened in a browser this round.

**Rows that may already be wrong** (read only, not run). The old save deleted the receipt and wrote it back as a monthly cost, so nothing marks it. This lists undated rows whose name is not a usual monthly cost, for a person to judge:
```sql
select b.name as business, e.id, e.label, e.amount, e.created_at
from business_expenses e join businesses b on b.id = e.business_id
where e.expense_date is null and e.date is null and e.supplier_invoice_id is null
  and e.amount > 0 and e.created_at <> date_trunc('day', e.created_at at time zone 'UTC') at time zone 'UTC'
  and e.label !~* '(rent|lease|wage|payroll|salar|super|utilit|power|electric|gas|water|internet|phone|insurance|cogs|loan|subscription|software|account)'
order by b.name, e.created_at, e.label;
```

**Proof:** full suite 9,832 green, types clean. Putting the old save back turns the receipts test red; five other deliberate breaks each turned a test red. Two older tests had only one day's hours in them and now hold both nights.
