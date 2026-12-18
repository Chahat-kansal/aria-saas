# RUN-MB2 — INVOICE-VS-DOCK

*The bill checked against what actually arrived. Propose-only: nothing adjusts stock or money.*

## Summary (top screen)

**4 of 4 phases done, 0 parked as phases** (2 items parked inside P2/P4). 4 local commits, not pushed (per instruction). No DDL, no LLM call, no payment/export change.

Three things to know:
1. **It is WAITING FOR INVOICES.** `supplier_invoices` has 0 rows and no line table, so nothing calls the engine yet. The dock side (PO → received → next count → 90-day price history) reads real data; the bill side arrives as a parsed `SupplierBill` from V6 ARIA-INBOX / M122 OCR. Entry points: `reviewSupplierBill()` and `reviewSupplierPaymentDetails()` in `src/lib/inventory/invoice-dock-review.ts`.
2. **Found and fixed a dead short-delivery scan.** `exception-agent.ts` selected `pos_purchase_orders.supplier_name`, which does not exist — it has filed **zero** short deliveries into the owner review queue, ever. Fixed. Two siblings with the same bad select are listed, not fixed: `buying.ts deliveryAccuracyGroundTruth` and `reports.ts rReceivedVsOrdered`.
3. **Two founder items:** the bank-detail detector needs somewhere to remember "last seen" details (DDL — see P4), and **D4** (hold a supplier out of payment exports on a change) stays parked. Price creep against *contract* needs `supplier_contracts.terms` to have a defined shape (0 rows today); history-based creep works now.

## Preflight (live, 19 Dec 2026, project `nxfzippunqvqsvkmwtjv`)

| object | live fact |
|---|---|
| `supplier_invoices` | **0 rows.** Header only (supplier_name, invoice_number, invoice_date, total, gst_amount, status CHECK pending/paid/overdue/disputed). **No line-item table and no payment/bank-detail columns.** |
| `invoice_line_items` | belongs to the customer-facing `invoices`, not supplier bills. Not used. |
| `supplier_price_variances` | 0 rows. **No writer anywhere in `src/`** (supplier-negotiation-agent only reads it, and reads columns that don't exist: `total_variance`). |
| `supplier_contracts` | 0 rows, no writer; `terms` is untyped jsonb with no defined shape. |
| `pos_purchase_orders` | 3 rows. Has `supplier_id`, **no `supplier_name`**. |
| `pos_purchase_order_items` | 5 rows, all with `quantity_received`; `unit_cost` dollars. |
| `pos_stocktake_items` | 0 rows (expected/counted/variance per product). |
| `inventory_review_queue` | flag_type CHECK = count_variance/short_delivery/waste_spike/velocity_drop only — price creep and bank-detail flags cannot go there without DDL. |
| `aria_autopilot_actions` | domain CHECK includes `supply`; priority urgent/important/routine; status pending… Canonical writer: `src/lib/decisions/createDecision.ts`. Approve on `/api/owner/decisions` only flips status (no execute hook for new kinds). |

**Engine therefore ships on fixtures, labelled WAITING FOR INVOICES** (per plan): the bill side is a parsed input that V6 ARIA-INBOX / M122 OCR will produce. The dock side (PO, received, count) is real data.

## PHASE 1 — THREE-WAY MATCH ENGINE

- **files:** `src/lib/inventory/invoice-dock-match.ts` (+206, new, pure), `invoice-dock-match.test.ts` (+109), `invoice-dock-load.ts` (+26, new: `supplierNamesFor`), `exception-agent.ts` (+16/−2), `exception-agent-short.test.ts` (+60).
- **engine:** bill line ↔ PO line (product id, else exact normalised name) ↔ received ↔ first count after receipt. Status matched/short/over/price_crept/unmatched/unknown; a line carries every flag that holds. Missing billed or received qty → `unknown`; short with no billed price → dollars `null`, invoice total `null`.
- **sibling sweep:** `select(... supplier_name)` on `pos_purchase_orders` — **3 hits, all broken** (the column does not exist, so PostgREST returns an error as `data:null` = silently zero rows):
  - `exception-agent.ts` short_delivery scan — **FIXED.** It has filed zero short deliveries into `inventory_review_queue` since it was written. Now reads `supplier_id` → `pos_suppliers.name`, logs a read error, and checks the insert error (previously counted a filed flag even if the insert was rejected).
  - `buying.ts` `deliveryAccuracyGroundTruth` — **listed, not fixed** (outside MB2's files; it also treats unknown cost as $0).
  - `reports.ts` `rReceivedVsOrdered` — **listed, not fixed** (also selects `po_number`, `total_amount`, which don't exist).
- **mutation:** (a) diff against ORDERED instead of RECEIVED → 6 tests red. (b) restore `supplier_name` in the exception-agent select → the short-delivery test red (0 filed).
- **gates:** scoped tsc 0 · vitest 14/14 · eslint clean · canon rail pass (working tree, `git add -N`). Hook did not run (no push, per instruction).
- **NOT done:** no write anywhere new; no change to buying.ts/reports.ts.

## PHASE 2 — PRICE CREEP AGAINST CONTRACT AND HISTORY

- **files:** `invoice-price-creep.ts` (+~70, new, pure), `invoice-price-creep.test.ts` (+~50), `invoice-dock-load.ts` (+`loadPriceHistory`), `invoice-dock-load.test.ts` (+~40).
- **rule:** flag when the billed unit price is more than **3%** above the contract price or above the trailing 90-day median of received-PO unit cost (≥3 prices needed). Missing contract → "no contract price on file", thin history → unknown; zero/blank costs dropped, never counted as $0.
- **decisions under the standing table:** `supplier_price_variances` has **no writer** (plan: "reuse if it exists, do not write a second") → no first writer added; the P3 card is the output. `supplier_contracts` has 0 rows and an undefined `terms` shape → no contract-price reader invented; the caller passes `contractPrice` or null. **Parked:** a contract-price reader, once `terms` has a defined shape (that is a schema decision).
- **sweep:** writers of `supplier_price_variances` in `src/`: **0**. Readers: 1 (`supplier-negotiation-agent.ts`, reads non-existent `total_variance`; and `supplier_contracts.end_date/start_date`, which are actually `contract_end/contract_start`) — listed, not fixed.
- **mutation:** band dropped to 0% → 2 red (the 1% cases). Zero-cost filter removed from median → 1 red.
- **gates:** scoped tsc 0 · vitest 23/23 (MB2 files) · eslint clean · canon rail pass.

## PHASE 3 — OWNER CARD + DISPUTE DRAFT

- **files:** `invoice-dock-card.ts` (new, pure builder), `invoice-dock-review.ts` (new, runner), `invoice-dock-card.test.ts` (8 tests), `src/components/owner-app/decision-draft-view.ts` (new), `DecisionSheet.tsx` (+6, additive: renders `payload.draft_text` when present).
- **card:** one per bill, `domain: 'supply'`, `kind: 'invoice_dock_check'`, through the canonical `createDecision` (SPINE-1: emits `proposed`, owner push). Title e.g. *"Bidfood bill INV-881: $38.40 short, 1 price rise"*; `amount_cents` = short total, **null when any short line has no billed price** (said in the reasoning). `payload.rows` in the shape DecisionSheet already renders; every figure has a TRUST-1 `FigureReceipt` in `payload.figure_receipts` (short total, each short line, each creep %, median carries its 90-day window).
- **dispute:** `payload.draft_text` — facts only, owner copies it via a "Copy draft" button. **Aria sends nothing.** Approve on `/api/owner/decisions` only flips status (no execute hook for this kind) — no stock, cost, bill status or payment moves.
- **runner:** reads PO (given, else the supplier's latest received PO on/before the bill date — labelled `po_basis: latest_received` in the card), PO lines, first stocktake after receipt, 90-day history; dedupes on a pending card with the same `bill_key`. **No caller yet — WAITING FOR INVOICES** (V6 ARIA-INBOX / M122 produce `SupplierBill`).
- **mutation:** receipts stripped from the payload → the untraced-figure test red (1).
- **render check:** the draft view rendered with `renderToStaticMarkup` (no `undefined`/`NaN`/`[object Object]`); rows asserted in DecisionSheet's exact read shape. **DecisionSheet.tsx itself was NOT rendered** — the vitest config does not transform JSX — and nothing was checked in a browser.
- **gates:** scoped tsc 0 · vitest src/lib/inventory 237/237 + decisions/works/council 189/189 · eslint clean · canon rail pass.
- **RULE 11:** no LLM call (line matching is product id / exact normalised name; no embeddings).

## PHASE 4 — BANK-DETAIL CHANGE DETECTOR (flag only)

- **files:** `supplier-payment-details.ts` (new, pure detector + card), `supplier-payment-details.test.ts` (10 tests), `invoice-dock-review.ts` (+`reviewSupplierPaymentDetails`).
- **behaviour:** BSB / account number compared as digits, name / PayID as normalised text; a field missing on either side is not a change. Statuses changed / unchanged / **no_baseline** (never treated as unchanged) / not_on_bill. A change → one **urgent**, `domain: 'money'` decision: "call the supplier on a number you already have". **Masked values only (last 3 digits)** — full numbers never reach the card or payload (asserted).
- **PARKED (DDL, RULE 10a):** where "last seen" lives. No table holds supplier payment details (`supplier_invoices`, `pos_suppliers` have no bank/BSB/PayID columns). Needs e.g. `pos_suppliers.payment_details_last_seen jsonb` + `payment_details_seen_at timestamptz` (or a small history table) — Claude-in-chat writes and applies it after founder approval. Until then the caller supplies `lastSeen`.
- **PARKED (D4):** holding the supplier out of any payment export. Nothing in the payment/export/Xero path was touched.
- **mutation:** compare the bill against itself instead of last-seen → 3 red.
- **gates:** scoped tsc 0 · vitest 18/18 (P3+P4 files) · eslint clean · canon rail pass.
