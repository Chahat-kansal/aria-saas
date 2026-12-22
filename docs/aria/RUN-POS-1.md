# RUN-POS-1 (23 Dec 2026)

Branch `pos-1`, worktree `/home/claude/wt/pos1`, from `main` 9536ca62. Not pushed. No DDL, no production writes, no LLM call added.
Order of work: the coordinator's list of 23 Dec (POS-GAP B1 on), refunds first.

## 1 and 2. Refunds, gift cards, direct deposit, store credit
Committed together: a refund has to put money back on a gift card, and both sit in the sale engine.

| | before | now |
|---|---|---|
| Refund on the till | the item list was always empty; what it posted was refused by the database; the till said "processed" | opens the real sale, goes through the return engine, says "saved" only after the server does |
| Refund amount | shelf price, sent by the till | what the customer paid, worked out from the sale; discounts and cash rounding included |
| Owner's refund limit | skipped by the till; elsewhere it trusted the till's price | asked with the server's own amount; manager PIN over it |
| Two presses, two tills | two refunds possible | one: a key per refund, and the units are claimed before anything is written |
| Gift card | balance never moved | taken once per sale; short, expired or cancelled = refused; the rest by cash or card; back on refund and void |
| Direct deposit, store credit | every such sale refused by the database (`payment_method` CHECK) | header `other` + `payment_subtype`, true name on the tender line; store credit comes off the real balance or there is no sale |
| Credit note (SC-…) from a return | no screen could spend one | typed into the gift-card box |
| Exchange | took the goods, gave nothing | gives a credit note for the value |
| End of day | cash refunds, cash in/out and the cash half of split bills left out; page always assumed a $200 float | one count (`till-money.ts`) on every closing screen; the server works out the expected cash |
| Void | three copies, one restocked before the void was saved | one engine (`void-sale.ts`); a part-refunded sale cannot be voided |
| GST | on shelf price; GST-free sales got 10%; items without a tax code on a mixed bill got 0 | on what was paid, per line; a real 0 stays 0 |

An old till page still open that posts a refund the old way gets "This refund was NOT recorded. Reload the till".
A gift-card sale refused after the receipt (another till emptied the card in between) stays in the unsaved bar with
"Paid in cash / Paid by card". An offline till does not take a gift card and says why.

Proof: `money-back.test.ts` 24, `create-sale-tax.test.ts` 8, on a database that remembers. Ordinary sales (card, cash, split,
discount, dine-in, with and without tax codes) write the same rows as `main`: 9 of 9 compared.
Mutation checks, each red then restored: balance guard, earlier history row, tender mapping, till's price, ignored claim,
cash refunds not counted, limit not asked, void keeps the card's money, tax on shelf price.

Not exercised: a real card refund (done on the card machine), a real till in a browser.

## 3. What the customer asked for reaches the kitchen
| | before | now |
|---|---|---|
| Special instructions | "Done" closed the box and threw the note away; the option picker's note too | on the cart line, the sale, the station ticket and the kitchen page, word for word; a line with a note stays its own line |
| Options in the kitchen | `[object Object]`; the station filter would crash | words, one line each; old orders read correctly too |
| Order type and table | never sent: every docket said "Takeaway" | sent; the docket says "Table 4" or "Pickup · Jo"; they do not follow the next customer |
| Tables | the Tables page opens the till with a table, which the till ignored; none ever showed as seated | read; the table shows as seated with its bill until staff free it; a seated table can order again |
| Restaurants | order type, floor plan, kitchen and online bell were for cafés only | restaurants and bakeries too |
| "+ Note" lines | not sent to the kitchen | a ticket of their own |

Nothing reads, checks or summarises a note. No code or model infers allergy safety from it.
Proof: `kitchen-order.test.ts` 6, two new replay scenarios, 49 of 49 as expected. Mutations red: options as objects, note dropped,
café only, table not seated. Still open: seats and courses (menu actions exist, not connected) and open tabs: POS-GAP build 7.
