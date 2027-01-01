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
- The phone selling page (/pos/mobile), kiosk and online orders do not charge customer prices.
- A member who joins a table after ordering pays the ordered price for what was already sent.
