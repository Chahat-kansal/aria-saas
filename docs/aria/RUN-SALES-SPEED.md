# RUN — SALES-SPEED (M115), 2 Jan 2027

**Waiting for Chahat: one new read-only database function, then the push to `main`. Nothing is live.**

Sales speed was averaged over every sale there has ever been. A product that stopped selling in June still looked active in January, and one that never
sold was not listed. Reorder levels are worked out from the same number.

## What changed
- **Eight weeks, up to the shop's last sale.** Not up to today: a shop back from a holiday has not stopped selling everything. A newer product is measured over its own days, at least seven.
- **What never sold is listed as dead**, unless it was added during the eight weeks: that is new, and is left out.
- **Returns take their money off** the sales used for A, B and C.
- **A trend needs ten sales and both halves.** One sale against two read as "up 100%".
- **What ran out keeps its last reorder level and stays on the reorder list.** It may have stopped selling because it ran out; set to 0 it would never be ordered again. Aria is given these apart from dead stock. This was not in the ask: the shorter window would have caused it.
- A level the owner typed shows on the list even when the product is slow.
- What does not sell is stock-counted monthly, like a C.

## The database
`docs/aria/ddl-pack/35_sales_speed.sql` adds `sales_speed(business, days)`. Read-only, server only. No table, row or existing function is touched; `velocity_aggregate` stays.
Order: apply it, commit the same SQL to `supabase/migrations/`, take the line out of `scripts/db-shape/known.json`, add it to `functions.json`, then push.

## Checked
- The function ran on a throwaway Postgres: window, returns, voids, another shop's sales, hidden and deleted products, an empty shop, and who may run it.
- The same query, read-only, on Sip: 74 products, 8 sold between 31 Oct and 26 Dec, 66 did not, none has never sold.
- 4 new tests. Against the old code 3 fail; the fourth checks that what sits unsold on the shelf is still dead.

## Timing
Go live AFTER the 5 pm stock job on 2 Jan. Mango and Avocado Smoothie have none on the shelf and a level of 0, left by the fault STOCK-PROOF fixed. That job gives them a level back, and this change then keeps it. Live before it, they stay at 0.

## Not done
- `/api/pos/dead-stock` keeps its own rule (60 days, on hand above 0). `velocity_aggregate` is now unused and left in place.
- Not tried with a real login or phone.
