# RUN-TILL-FIX-1 (23 Dec 2026)

Branch `till-fix-1`, worktree `/home/claude/wt/till1`. Not pushed. No DDL, no production writes. No LLM call added.

## Summary, for someone who has been away

| | before | now |
|---|---|---|
| Sold out | no way to say it | one tap: Available / Sold out, on items that are not counted |
| Point rewards | every reward offered for 0 points | the rule's own price, only if the balance pays for it, one item off the bill, points taken once |
| A sale the server refuses or never gets | gone, nobody told | kept on the device, shown until saved, sent again with the same key |
| "ID verified", "Email receipt", "Edit price" | two presses / always "no email" / could not be opened | one press / works / long-press an item |

**Where to tap**
- Till: **Availability** (next to "% Disc"), then the item. Or hold an item for half a second: **Mark sold out**.
- Dashboard: Products list (`/pos/products`), the button in the Status column.
- Rewards: attach the customer, tap the reward chip. The item has to be in the order.
- Unsaved sales: an amber bar at the top of the till, with **Details** and **Retry**. It cannot be dismissed.

**The three things to know**
1. **More was wrong than the report said.** "+ Item" lines made every such sale fail on the server; a sale that failed
   half-way answered its own retry with "saved"; "Track stock" in the product editor saved nothing; "Redeem 100 pts" on
   the till changed only its own label. All four are fixed.
2. **Gift-card sales never reduce the card's balance** (`/api/pos/sale` ignores the card). Found, not fixed: money.
3. A sale saved late is counted on the day it is SAVED (`offline_queued_at` holds the real time). Same as the mobile till.

## P1: availability
- `pos_products.status = 'sold_out'`; 'draft' untouched. `PATCH /api/pos/products/availability` refuses counted items and drafts.
- `src/lib/products/availability.ts`: counted only if NEITHER flag is false. The editors write both flags.
- Customer side: menu (both), CX menu, item, search, hub, store, kiosk, scan and go, in-store chat, both website chats,
  recipe ideas, booking extra, community drafts: greyed "Sold out", not orderable. `place-order` answers 409 naming the item.
  `createSale` does not look at it, so an item already in a till cart can always be paid for.
- `status = 'active'` readers of pos_products: 0 found, so none loses a product.
- Stock alerts: 60 or so readers changed. `availability.test.ts` has a rail: a new low-stock reader that does not ask fails.

## P2: rewards
- `point-rewards.ts` (price, offer, value) and `take-reward.ts` (ledger row first, its id derived from the sale; balance
  moved only if unchanged). Other rule types are never a price: also hub, rewards page, redeem page, "ways to earn" list.
- A reward is not counted against the cashier's discount limit, and a $0 bill it paid for goes through with $0 tax.
- **PARKED:** a reward whose rule names no item shows "no item set" and cannot be used. Sip's three all name one, but only
  ONE item each: "Any Pastry" is Pain au Chocolat, "Free Lunch" is Greek Salad, "Free Flat White" is Flat White, although
  their descriptions say more. Stamp rewards ("Free item") name no item either, so nothing comes off the bill for them.

## P3: lost sales
- `unsaved-sales.ts`: one storage key per sale, written before the send, in the same tick as before. 20 s without an answer
  = shown; retries at 5, 15, 30, then every 60 s, and when the connection returns; a refusal waits for a person.
- Not the POS-OFFLINE-1a queue: that one drops options and discounts and uses another key, so a sale whose answer was lost
  would be recorded twice. `/pos/mobile` keeps it, and now sends its key with the first try too.
- The server already had the key. Added: a voided half-sale frees its key; "still being saved" is 409, not a refusal; a
  sale for another business is 409; one commission per sale.
- A retry never charges a card: the till records payments, it does not take them.
- POS-OFFLINE-1 (selling with no catalogue, opening the till offline) is untouched and still open.

## Proof
Replay against `main`: old and new driven with the same taps. Existing scenarios identical; 13 are meant to differ and say
so, and the old till fails each of them. Additions carry `data-added` and are set aside and counted.

Mutation checks (each reverted after): place-order guard, one-flag helper, any-rule-type price, random ledger id, unchecked
balance, refused sale dropped, sent before stored, request before receipt, `processSale()` without the ID flag, Edit price
without permission, sold-out guard, points taken without the item: each red. **Two that first stayed green:** not
freeing a voided sale's key, and answering with a voided sale. Each covers for the other; removed together the test goes red.

Commits are by layer, not strictly by phase: the four phases meet in one page.

## Found, not fixed
- Gift cards, as above. Tax on discounted sales is worked out on the undiscounted lines when tax codes are set.
- An online order for a COUNTED item with no stock is accepted, then its sale fails to record (`place-order` logs it).
- Refund requests that fail are still silent. `terminal-store.test.ts` can fail on a busy machine (also on `main`).
