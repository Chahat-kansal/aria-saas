# RUN-BROKEN-WRITES-1 — saves that were refused and nobody was told

## Summary (read this first)

- **19 of the 25 reported bugs were for this sprint. 17 are fixed, 1 is parked (TikTok, needs the database),
  1 has nothing to connect to (B13, bill checks).** The other six belong to other runs: B3, B4, B5, B8, and the
  roster half of B25. (B25's table buttons are fixed here.)
- **The scan of code against the live database fell from 516 mismatches to about 135.** What is left is parked,
  never called, a false alarm, or another run's file. A test now checks the 164 repaired files, so these cannot return.
- **Three things to know:**
  1. **Customers could be texted twice.** Review requests and the reputation agent could not save "already asked",
     so the cooldown never saw it. Fixed.
  2. **Square, Shopify, Lightspeed and Kounta imports, and stock-transfer lines, never saved.** They do now. The next
     sync after deploy will write products and customers for the first time.
  3. **Some jobs will act for the first time**, because their saves now work: loyalty expiry history, nightly customer
     scores, supplier drafts. Nothing was made to message customers automatically: marketing automations now save a
     draft that waits for the owner.
- **Needs you:** `ddl-pack/16_broken_writes_1.sql` (TikTok; super for more than one staff member per quarter), and the
  decisions under PARKED.
- Not verified against the running site. Proof is tests against a database stand-in that enforces the live schema.

## The 25

| Bug | Result | What changed |
|---|---|---|
| B1 export zip | fixed | uploaded as `application/octet-stream`, which the bucket allows |
| B2 (K2, K4, #8) reorder draft | fixed | `draft_type 'ai_generated'`, real columns, error read; a failed save no longer says "nothing needs reordering" |
| B3, B4, B5, B8 | not this run | Ask strategies, owner app, voice, styles |
| B6 (P5) spend guard | fixed | reads `businesses.plan`; Pro and live trials use the existing $5 growth row; no limit raised |
| B7 live-intelligence cache | fixed | real cache columns; same defect in customer insight and inbox summary |
| B9 PDF browser | fixed, needs a deploy to prove | 15 more routes packaged. `/api/aria/ask` left out (not this run's file; size) |
| B10 widget booking | fixed | saved as `website`; no text and no "booked" when the save fails |
| B11 old batches | fixed | a batch with no results is closed; one bad batch no longer stops the rest |
| B12 send now | fixed | draft saves; sending is claimed once, only to the chosen people |
| B13 bill checks | no hook | nothing in the code writes `supplier_invoices`, so there is no save to attach them to |
| B14 partly-done PDF | fixed | `partial` allowed |
| B15, B16 council | fixed | business name/industry/city read; history saves inside existing columns |
| B17 payroll lines | fixed | `net_estimate_cents`; if lines fail, the empty run just made is removed and the owner told |
| B18 loyalty expiry | fixed | ledger row written as `adjustment` with the reason |
| B19 no-shows | fixed | stored as cancelled + reason `no_show`, venue clock |
| B20 business context | fixed | competitors, supplier orders, BAS; a failed read is not "none" |
| B21 plan button | fixed | |
| B22 expiry write-off | fixed | waste is recorded first, at the resolved cost; unknown cost stays unknown |
| B23 TikTok | parked, DDL | now says it could not be saved instead of "connected" |
| B24 supplier list, received report | fixed | |
| B25 | tables fixed; swap has no caller; availability is the roster run's | |

## Also fixed (from the appendix or found on the way)

Imports and connection saves (Square, Shopify, Lightspeed, Kounta, CSV, bank) · transfer lines · cash refunds at till
close (always 0) · gift-card ledger · staff leave list and approval · modifier links · price lists · receipt templates ·
product batches · production plan · hardware devices · share links · surcharge rules · Xero sync status · customer scores ·
trial and Stripe notifications · quote views · social publish and bulk approve · reels · inventory tasks · owner agent ·
buying · supplier scorecard · warehouse routes · AEO, BAS, financing, council, reconciliation and supplier agents.
`documents/generate`: a cache write was removed, because if it had worked it would have served one customer's invoice to the next.

## PARKED — each needs a decision

1. **Pro's own daily AI limit.** The code has rows for starter and growth; Pro uses growth's $5.
2. **Flash-revenue, waste and menu agents.** Repairing them starts automatic discounts, hidden till products and owner texts.
3. **Labour agent** (roster run's data) and **customer-acquisition agent** (would save ungrounded FAQs and spend on AI).
4. **Competitor daily watch.** Would start daily Places and web-search spend per competitor.
5. **Scheduled campaigns are never sent.** No job reads them. This is customer contact, so it is reported, not built.
6. **Booking reminders** compare UTC with venue time for the 2 h and 24 h windows.
7. **Online orders** marked `completed` are never archived (`notify-ready` looks for `collected`).
8. `staff/availability`, `aria/roster/notify`, `staff/roster/publish`: roster run. `strategies/multi-domain.ts:29`: Ask run.
9. Database: `ddl-pack/16`; `aria_tool_permissions` waits on `ddl-pack/14`.

## False alarms

admin/cost-subscriptions · admin/support · autopilot priority `''` · health/hydrated · pos_users role filter ·
pickup-display `collected` · community, recipe and staff-message embeds · hardware `test_print` and migrate `custom_csv`
(mapped before the write) · xero/disconnect and suppliers/integrations (fixed in repair-6) · sort by a linked table.

## Never called, left alone

agents/waste/log · aria/grn-assist · aria/hypotheses/[id]/outcome · aria/review-request · billing/reels-usage ·
customers/import/square · dashboard/stats · integrations/shopfront/import · invoices/[id]/xero · invoices/public/[id]/paid ·
pos/media · pos/sales/[id]/refund · pos/transfers/[id]/items · social/upload-image · staff/swap · visa/export-data ·
visa/file-key · warehouse/pick-allocation · warehouse/purchase-orders/[id]/receive · warehouse/suppliers/[id] ·
lib/seed-menus/loader.ts · lib/team/labels.ts

## Proof

- **Mutation checks: 22 of 22 went red** (18 in the first pass; then old-batch, score paging, score read error, waste cost).
- **The canon rail caught my own mistakes.** Its earlier green was empty: it reads commits, and nothing was committed.
  After committing it found 11 lines. Two mattered: the waste record and the variance insight priced stock from the
  catalogue cost, which is mostly an invented 40% of price. Both now use `resolve-cost`. Reviewing them also showed the
  nightly score job would have relabelled customers "Lost" after a failed or cut-off sales read. Fixed, with tests.
- **Cost:** +$0.0011/business/day mid, $0.0071 high (`broken_writes_1_agents_that_now_save`).
