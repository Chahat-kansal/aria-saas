# RUN-MS-PRICE (1 Jan 2027)

M107, M108-2, M95, M104e, M108c. Branch `ms-price`, not pushed. No LLM call added, no database change, no live row read or written.

## Was it true?
| claim | found |
|---|---|
| the till ignores price lists, group and member prices | true. Group promotions were ignored too: the till asked "for whom" from a place nothing ever wrote to |
| price lists can be set up | half. The page made an empty list: no way to add an item, a group or a customer. It can now |
| price sets can be set up | no. They cannot be saved, and a price point does not say when it applies. Not charged; the page says so |
| no spoken alert, no competitor prices on a product, no "cost fell" card | true |

## 1. The order of prices (`lib/pos/customer-price.ts`, one pure function; the owner's text is in the same file)
1 a price staff type in; 2 the customer's own list; 3 their group's list; 4 their group's percentage; 5 the member price; 6 a timed or scheduled price; 7 the
normal price. Only the first that fits. Two of one kind: the cheaper. Nobody pays more than the shelf price of that moment. No promotion on top of a
customer price and no percentage off a timed price, unless the owner ticks that on "Which price does the till charge?" (price lists, price sets, customer
groups, loyalty).
- The line says "Member price, was A$5.00". Putting a customer on or off re-prices the order at once and says by how much.
- Items already sent to a table keep the price they were ordered at, and the message says so.
- The rules travel with the item list, so a till with no signal has them. Nothing is sent, asked or kept in a shop with none.
- The server works the sale out again with the same function after saving it. A difference is written in the audit log ("sold with no signal"); the sale is never
  refused for it. Only a customer price with no customer on the sale is refused.
- Edit customer has Group and Own price list, in a shop that has any.

## 2. Spoken alerts
Settings, Spoken alerts. Off. Void, refund, drawer with no sale, and a discount by staff at or over the owner's percentage. The device's own voice; names nobody.

## 3. Prices elsewhere, and cost down
On a product: other shops' prices only where there is a page to open and it is not marked as a guess, with the date, beside cost and margin. Cost unknown says
unknown. The card needs two deliveries at different costs and a plain sale from before the cheaper one; without that sale nothing is claimed.
It runs in the nightly reconciliation job, for deliveries of the last 14 days, once each.

## Also
The "Refuse the sale" row carries `data-added`, so the replay is clean.

## Proof
25 tests, 14 deliberate breaks, all red. Replay 68 of 68 against the branch base (2 new); Docket, Counter and Tiles 68 of 68 each.
The real app on the pretend shop at 384 (`scripts/phone-pass/prices-flow.mjs`): 7 of 7 steps, from a list made on the page to a sale at its price. 1280 and the other three designs were not opened in a browser; the replay covers what they do.

## Not proved, not done
- Not seen: speech on a real device; a real competitor price or cheaper delivery.
- With no signal, a customer the till has not looked up before pays the normal price, and it says so. Customers cannot be searched with no signal.
- The kiosk and online orders do not charge customer prices (left for the founder). The phone till does now, see part two.
- A member who joins a table after ordering pays the ordered price for what was already sent.

# Part two: the phone till, price sets, closing the day

## 4. The phone till (/pos/mobile)
It charges by the same function, through the same hook as the main till, and keeps the rules for no signal. In a shop where somebody has their own price it has a
"Customer" box; in every other shop nothing is shown or sent that was not before. The line says why, as on the main till.

## 5. Price sets and prices for buying several: both work, no database change needed
- A price set is saved, filled and started on /pos/price-sets. Its dates live on its prices (`pos_product_prices.valid_from`, `valid_until`, columns that were there and never used).
  No start date = never charged, so every price a shop already has there stays as harmless as it was. The normal set has no dates and cannot be deleted.
- A price point is charged when that many or more of the item are on the order (`quantity` of 2 or more). Older ones for one item say nothing about when, and are not charged; the page says so.
- Both are for everyone, and sit in the one order between the member price and a timed price. A customer's own price is charged only when it is cheaper than what anybody pays.
- The dates travel with the rules, so a till with no signal starts and stops them by its own clock. The server checks at the time the sale was made.
- A set runs all day between its two dates. There is no column for "every day from 4 to 6": that is a timed price, and the page says so.
- Deleting a set deletes its own prices, after a question.

## 6. M34 Close the day
| was there | so |
|---|---|
| count by coin and note on /pos/close, closing with no signal from the till, unpaid tables at close, the Z report | used, not built again |
| waste and temperatures: only in the staff stock app | the same functions, from the till |
| prep: a page; clocking out: a page; online orders: a page | the same routes, from the walk |
| one walk over all of it, and one page to read after | built |
- Opens from Close register on the till, and from the Close register page. No menu entry.
- A step with nothing left answers itself. A list that could not be read is never shown as empty: staff say they looked, and the page says that.
- Every step is done once however often it is sent (the till gives it its id), at the time on the till. An order that needs an ID check is not waved through: with no signal it is
  kept, and if the server then says no, the owner's page names it.
- The page is kept in the audit log (`day_closed`) and is at /pos/close/day/<id>; "Last closings" on the Close register page lists seven.
- While a register is open the till reads the lists 5 minutes after opening and every 15 minutes, for a closing with no signal. It says how old they are.

## Proof of part two
16 deliberate breaks in part two, all red (one test was too weak and was made stricter). tsc 0. Full suite 9838 of 9838. Replay 68 of 68, and 68 of 68 in Docket, Counter and Tiles.
The real app at 384 (`scripts/phone-pass/prices-flow.mjs`): 13 of 13, with a closing done offline that arrived once when the signal was back.
That flow found four faults the tests did not: a list still loading could be skipped, a late list was thrown away, closing the register took the last page off the screen,
and the till stopped sending while the walk was open. All fixed.
`price-sets/dead-gets.test.ts` said price sets could not be saved; two of its checks were replaced, because they can.

Not proved or done: 1280 and the other designs in a browser; iPhone; the kiosk and online orders; a shop's own clock that differs from the till's.
