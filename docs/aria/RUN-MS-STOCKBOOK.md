# RUN: MS-STOCKBOOK (2 Jan 2027, branch `ms-stockbook`)

M115, M124, M125, M76, P2 (and M19E), INV-STOCK-BASELINE, M127, M265, M268, M269, MB11, M280, M104b, M104d, M80-2. One commit an item, two for what the rails and the screens showed.

## Three things to know
1. **A bill with the same product on two lines left no stock movement at all.** The unique index is per sale and product, so the whole set was refused, and the refusal was read as "already logged". Stock itself went down. Every sale route is now proved by test, and each product has one movement.
2. **After a count, the till still refused to sell.** A count changed the shop's stock, not the figure the till checks. Count 12 of something the record had at 0, and the till said there was none. It follows now.
3. **Stock nobody has ever counted is now called a guess.** It is not on the order list and a first count is never called a loss. A shop that has never counted will see a short order list and "Count these first" until it does.

## Done
| item | what the owner or staff can do now |
|---|---|
| M115, M124, M125 | Were fixed and tested by STOCK-PROOF (19 tests, still green). Added: a 90 day window for sales speed, waiting for draft 35. The shrinkage report counted waste twice, and counted what recipes used and goods sent to another shop as missing: fixed |
| M76 | The last 6 users of the old filter reviewed. Four read completed sales only (survey texts, review requests, win-back "ever bought", referral points). Two ask "is this person here?", where an open table counts on purpose. None parked |
| P2, M19E | Till, longer till route, offline replay (twice), online, kiosk, order accepted by hand, late pick-up, return, refund by hand, void: stock moves once, uncounted items are left alone. An accepted order now takes down the figure the till reads, and a void puts it back in the shop it left |
| INV-STOCK-BASELINE | A guided first count, one product at a time, never-counted first. Uses `pos_outlet_inventory.last_counted_at`: no database change. Marked in the order list, draft orders, daily tasks, weekly and supplier orders, stock report, live alerts, and what Ask Aria is told |
| M127 | One full count for each shop: begin on a phone, see who counted what at the till within 10 seconds, finish anywhere. What a phone counted still waits for the owner. A count that failed to save used to be thrown away: kept now |
| M265, M268, M269 | One list of every report at `/pos/reports` and `/dashboard/reports`: dates, shop, kind, search, spreadsheet, PDF, email. What Ask Aria finished is in it by itself. New: sales per staffed hour, waste against sales by item |
| MB11 | What each way of being paid cost, from the bank feed, typed spending, or Stripe when the owner presses. Otherwise "not known" and how to find out. An estimate only for a provider the owner picks, with its price page and the day it was read |
| M280 | The records a buyer asks for: here, partly, missing, or not kept in Aria. No value, no advice |
| M104b, M104d | A picture of a shelf, ticket or product page becomes lines to check. Each is kept only when the owner says yes |
| M80-2 | "Powered by Aria" can be hidden on receipts and customer pages on the Pro plan. Shown by default and whenever in doubt |

**Looked at first:** Shopify (a list with who made it; dates, comparison and export on the open report), Lightspeed (groups, save, then schedule), Square (grouped, one date filter on top).

## Proof
Deliberate breaks: 16 of 16 turn a test red. Till replay 73 of 73 on both tills. Canon rail: no violation. Type check 0. Full suite 10,999 of 10,999. Browser flow (`scripts/phone-pass/stockbook-flow.mjs`) on the pretend shop: every step passes at 384 and 1280, the staff app too. The reports step was run on its own (`--only hour`), because the development server restarts itself for memory in the middle of a long run. At 1280 Aria's figure and its card can sit over a button low on the page; that was there before.

## Database draft
`ddl-pack/35_velocity_recent.sql`: a second function that looks at the last 90 days, so a product that stopped selling is seen as dead. Nothing is changed or removed. The code works with and without it.

## Founder decides
- A big difference on the owner's own FIRST count still waits for approval, one by one (the locked counting rule). For a first count that can be many. Should the owner's first count be applied straight away?
- Hiding our name is set to Pro only (`can_hide_mark` in `lib/billing/plans.ts`).
- "Reports" is not in the dashboard menu (menus were not to be touched). It is linked from weekly, shift and scheduled reports.

## Not done
- An online order that is turned down keeps its sale and its stock is not put back. That touches money: parked.
- A sale of something the record has at 0, then voided, leaves 1: stock cannot go below 0, so what was really taken is not known.
- The day's sales pages (sales, cashier and others) show all shops together. The list says so when a shop is picked. They cannot be emailed from the list, only the stock and the two joined ones can.
- Waste is not kept for each shop.
- Stripe is read only when a shop's own account is connected. Square's own fee figures are not read.
- Aria's own pages for members of several shops, editors, the Z report and the weekly PDF still say "Powered by Aria".
- No production build was made here (as asked).

## A person must check
A count begun on a real phone and finished at a real till. A real photo of a shelf: the reader was never called here. Stripe fees with a connected account. A printed receipt with the name hidden.

Cost: one new model call, only on the owner's press (a picture): about +$0.0001/business/day, high $0.002. Everything else +$0.0000.
