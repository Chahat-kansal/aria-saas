# RUN-POS-2 (23 Dec 2026)

Branch `pos-2`, worktree `/home/claude/wt/pos2`, from `main` f090740d, `main` 18b12861 merged in. Not pushed. No DDL, no production
writes, no LLM call added. Nothing was sent, printed or charged for real.

## 1. Open tables and tabs
Commits: `e433535f`, merge `a27f9ab8`, `b6e37cb6`, `030d4d79`.

**Where to tap:** till, **Tables and tabs** (top). Or ring up items, then **Table or tab**, pick a table or type a name, **Send to kitchen**.
Offered to cafés, restaurants, bakeries, and any venue whose type says bar, pub, club, brewery, hotel, winery or hospitality.

| what staff can do | how it behaves |
|---|---|
| Open a table or a named tab | the table shows as busy with what is owed and since when |
| Send now, add more later | only the new items go to the kitchen, on the kitchen page and the station screen |
| Seat and course (line menu) | "Send now, hold course 2", then "Send course 2" from the bill. "Hold" keeps everything back |
| Same again | the last round goes on the till at the price it was sold at; sold-out items are left off and named |
| Take an item off | the kitchen gets a CANCEL docket; needs someone who can void if it was sent; who, when and why are in the audit log |
| Move, join, put items on another bill | kitchen dockets follow, with the new table name |
| Show or print the bill | says "Not paid yet. This is not a tax invoice." |
| Pay all, split between people, pay for some items, pay part of it | one sale for the whole bill; what was not paid stays open on the table |
| Close without paying | needs a reason and someone who can void; kept as a void |
| Close of day | the till's close window, Close register and End of day list the unpaid bills and the amount |

**How it is stored (no database change).** The bill is a `pos_sales` row, `draft` or `partial_paid`, `source = 'open_bill'`. Its lines are
`pos_sale_items` with no `business_id` until they are paid: about 20 readers add those up by business without looking at the sale's status.
When it is paid, that same row becomes the sale, dated when it was paid. The sale number is taken when the bill opens.
A kitchen ticket's id is the line's id, so a line can be sent once, whoever presses and however often.

**Two devices.** Lines are only ever added, with ids made on the device; every request can be repeated. Two tills opening one table end on
one bill. Items added while another till is taking the money stay open on the table. Paid on two tills: the second is refused and staff are
told to give the money back; "Money given back, remove it" clears it and is in the audit log.

**No internet.** An order is on the device before it is sent. Staff see "has not reached the kitchen" and it goes by itself, also after
the till was closed. Paying works offline as for any sale. Moving, joining, cancelling and part payments need a connection and say so.

**Money.** A part payment is in the drawer count at once and is not revenue until the bill is finished; it is then counted once, also when
the bill is finished on the next day's register. **No payment row is ever changed in amount or deleted.** A gift card is charged before the
payment is written, so a card that cannot pay leaves the bill open with no payment on it. Joining two bills moves the earlier payment with it.

**Found on the way and fixed**
- **On a phone, the till's Products / Cart / Aria bar could not be seen** (it could be tapped). The page's background was painted over it.
- POS-1's new "Unfinished split bill" list would have shown any tab older than an hour, and opening it would have voided the tab. Tabs are out
  of that list, and the ordinary void and draft routes refuse an open bill.
- Two triggers fired the same sale's kitchen ticket; if they raced there were two tickets. Now the database refuses the second.
- A joined or emptied bill is not a void: voids are counted against the person who served.

**Proof**
- `open-bills.test.ts` 30, `bill-cart.test.ts` 14, one more in `unfinished-bills.test.ts`, on a database that remembers. All POS folders: 85 files, 671 tests.
- Mutation checks, 11 of 11 red, each restored: paid twice, rest not kept, ticket id random, unpaid lines counted, earlier cash counted
  twice, tab listed as lost, ordinary void allowed, course not held, two tills on one line, table taken by another sale, part payment unnoticed.
- Replay of the till against `main`: 54 of 54. Ordinary sales send the same bytes and paint the same screens; three new scenarios are for tabs.
- Browser, real buttons, pretend database (`scripts/phone-pass/tabs-flow.mjs`): 17 of 17 steps at 384px dark and 820px dark on the final
  commit; 384px light passed one commit earlier (before joined bills stopped being voids, which the flow does not touch). Every control
  added is 44px or taller. The flow covers: order, course, send and hold, fire, part payment, bill, move, pay the rest, a tab sent with no
  connection, close of day, tables page. It does NOT press: join, put items on another bill, take an item off, same again, split between
  people, pay for some items, close without paying, name and people. Those are covered by the engine tests and the replay only.
- Lint: 0 errors. Canon rail: pass.
- Type check: every changed file (36) and all it imports, 0 errors. **The full-repo check was killed for memory four times in one queued
  run; it has not passed on this branch.**

**Not exercised:** a real till, a real kitchen screen or printer, two physical devices, the live database (constraints were read, not written to).

**Decisions taken**
- Paying frees the table straight away ("available"), not "to clean".
- Stock comes down when the bill is paid, not when it is sent. Two tables can therefore both be served the last one.
- "Same again" uses the price of the last round, not a price that changed since.

**Known limits**
- Nothing new is awaited between Pay and the receipt: a bill is paid through the same `processSale` and unsaved-sales path as any sale.
  A part payment, by contrast, needs the server's answer before it shows.
- A cart opened from a bill can still be parked or put on layby from the till's own buttons; the bill stays open if that is done.
- Surcharges and tips are not added to a bill yet (items 2 and 4).
- Two bills on one table: the second must be a named tab.
- An unpaid bill shows in Sales History as "draft".
- In light mode the till's own order lines are grey (they were before).
