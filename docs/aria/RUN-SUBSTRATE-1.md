# RUN-SUBSTRATE-1 — report moves 1–5 (19 Dec 2026)

Founder: "Do it" (moves 1–6 of "Aria beyond the frontier"). Four parallel workers; gated in one
place; one push. Move 6 (a real trading day) needs the founder and a venue.

## Phase 1 — model supply (moves 2, 3)
- **MODEL-2 done:** every Opus 4.5 call site → `claude-opus-5-5` (retires 22 Jan 2027). New
  `src/lib/ai/model-rules.ts` shapes requests for 5.5 rules (live migration guides, 19 Dec):
  sampling params / prefill / enabled|disabled thinking stripped; forced tool_choice → auto on
  Opus/Sonnet 5.5 (Haiku 5.5 accepts it); text read by block type. Stored old IDs map to 5.5.
  Retired-models rail now blocks opus-4-5.
- **Haiku 5.5** behind `ARIA_CHEAP_MODEL` (default stays Haiku 4.5). Prices for all 5.5 models.
  123 files name Haiku 4.5 directly (106 call the SDK themselves) — the switch only moves the
  provider path.
- **Never silent:** when Anthropic AND the Gemini fallback fail, one `aria_ai_calls` row
  (`agent_key='model_supply_down'`), a provider incident (provider-level errors only), and a
  throttled high-severity alert via the existing sendAlert.
- 15 mutations, all red. NOT verified with a real request (no key here). Proof to look for:
  the first `claude-opus-5-5` row with success = true.

## Phase 2 — true numbers (move 1)
- Measured: 73 of Sip's 95 product costs = price × 0.4; **3,401 of 3,515 sale lines** carry a
  ×0.4 cost snapshot and 0 carry a real positive cost. Tax: **0 of 1,808 sales have tax_total**;
  `tax_amount` = total/11 on all 1,777 real sales — the "disagreement" is readers using the
  column nobody writes. Tender split: 54 of 54 real POS sales since 22 May have tenders (not a bug).
- Fixed in the canonical resolver (all ~30 callers inherit): a ×0.4 catalogue cost is UNKNOWN.
  Sale-line snapshot readers (margin reports, closure COGS, Ask Aria deliverables, loss radar),
  business-data, business-brain and Aria's tools no longer present fabricated costs. Seeders
  write null instead of ×0.4. Closure tax now reads tax_amount. No stored row changed.
- Visible effect: Sip's margins show "no cost recorded" until real costs are entered.

## Phase 3 — nightly reliability (move 5)
- `src/lib/aria/evals/reliability.ts` + answerer + `api/cron/reliability-eval`, dispatched at
  h17 (≈4am AEDT). 8 owner questions × 5 runs on Sip, read-only tools only, scored by the
  existing verifier; pass@1, pass^5, consistency stored in cron_runs.metadata. Cap $1.50/night.
- Cost model: +$0.56/night (fixed platform cost; shown per business at 1 venue: AI $0.4826 →
  $1.0426/biz/day). Already predicts two real gaps: no tool reads the weekly revenue target;
  "this week" is answered as rolling 7 days.

## Gates
tsc 0 · vitest 2525/2525 (297 files) · eslint 0 · canon rail pass.

## PARKED (founder)
- **Money:** Xero sync reads `tax_total` (always 0) and would post $0 GST — nothing posted yet
  (no Xero tenant); pricing/promo/bundle agents and the promo money-safety guards treat an
  unknown cost as $0 (100% margin). Both need a decision before Xero or auto-pricing is used.
- DDL: `pos_products.cost_source` to replace the ×0.4 heuristic; optional reliability table.
- Production switch to Haiku 5.5 (needs a real-key eval); `effort` tuning on 5.5.
- Eval through the full runTurn needs a no-write flag across ~8 write sites.
- Move 4 (durable engine): research doc pending.

## Founder-approved money fixes (19 Dec 2026, "yes yes")

### FIX A — Xero GST reads the BAS export's column
- No GST helper existed (BAS export and closure both read `tax_amount` inline). Added
  `saleGstOf` / `sumSaleGst` to the existing `src/lib/pos/sales-stats.ts` (whose
  `computeDailyTotals` already reads `tax_amount`). Precedence tax_amount → tax_total → **unknown**
  (null, never 0). BAS export itself NOT migrated — its response shape and `||0` treatment are
  unchanged (would be a behaviour change to the BAS figure).
- Wired into all four Xero writers: `pos/xero-sync`, `pos/xero-sync/prepare` (unknown GST → 422
  with `error` + `unknown_gst_sale_ids`, the UI already shows `d.error`), `cron/xero-auto-sync`
  and `cron/xero-sync` (unknown → throw into each loop's existing per-business error path).
- Live check (Supabase, 19 Dec): tax_amount is non-null on 1,808/1,808 completed sales; tax_total
  non-zero on 0. So no live sale is "unknown" today; 30 completed sales carry tax_amount = 0 with a
  positive total and no tax_breakdown ($1,089.30) — the column default is 0, so these may be
  unrecorded GST rather than GST-free. Treated as a recorded 0 (same as BAS). **Flag for founder.**
- Sweep `tax_total` readers: 4 Xero sites fixed. Not in domain, listed: `lib/integrations/
  lightspeed-x.ts:234` (reads Lightspeed's own API field — correct), closure report (already
  tax_amount-first), aria-tools (already documented legacy).
- Tests: `src/app/api/pos/xero-sync/prepare/gst-source.test.ts` (9). Mutations: prepare route
  reverted to `tax_total` → 2 red; `saleGstOf` returning 0 for unknown → 3 red.
- Discovered, NOT fixed (money, separate decision): Xero writers filter `status != 'voided'`
  (counts draft + refunded rows; RULE 6 says `= 'completed'`); `cron/xero-sync` has NO status
  filter at all (voided sales are queued too).

### FIX B — unknown cost is not free
- Canonical resolver `src/lib/inventory/resolve-cost.ts` (×0.4 → unknown) now feeds every surface
  below; unknown is refused with the reason string `cost not recorded` (`COST_NOT_RECORDED` +
  `isCostKnown` exported from `src/lib/aria/business-rules.ts`; null / 0 / negative / NaN = unknown).
- `aria/context.ts` — product cost via `resolveCostFor`; `ProductContext.cost_price`,
  `margin_dollars`, `margin_pct` are now `number | null` (+ additive `cost_source`). Internal type
  only — every consumer (router, judge, validators, agents prompt JSON) is in-repo, swept.
- `aria/router.ts` — promo/pricing refused BEFORE the model call when cost is unknown (saves the
  Sonnet call; returns `{ recommendation: null, reason }`, the route's existing no-suggestion shape).
- `business-rules.ts validatePromoSuggestion` — refuses every promo type (incl. bundle/tiered,
  which used to pass straight through) with no rewrite when cost is unknown.
- `validators.ts validatePricing` — the below-cost check was skipped when cost was 0
  (`cost_price > 0 &&`); unknown cost now refuses.
- `api/aria/promo-suggest` — candidates ranked on resolved cost; unknown-cost products excluded
  (they used to rank FIRST: 100% margin × velocity).
- `lib/agents/pricing-agent.ts` — resolved costs; unknown → no decision in either path. The
  competitor path used to LIFT price precisely when `productCost === 0`.
- `api/aria/dynamic-pricing` — resolved costs (all four rules already gated on cost > 0, but read
  the fabricated ×0.4 column).
- bundle-builder: already refused unknown (MS11) — no change.
- Canon rail COST_READ_ALLOWLIST 42 → 38 (the four files above no longer select cost_price); count
  test in `inventory/llm-cost-migration.test.ts` updated.
- No customer-facing message changed. No LLM call added (one avoided per refused request) — RULE 11
  cost model unchanged.
- Tests: `src/lib/aria/cost-unknown-refusal.test.ts` (24). Mutations: promo refusal removed → 14
  red; pricing refusal removed → 1 red; promo-suggest reverted to `|| 0` → 1 red; router refusal
  removed → 1 red.
- Not done / listed (outside the named surfaces, each a separate money decision):
  `api/aria/competitor-prices` (own_margin_pct shows 100% on unknown cost — display, response shape),
  `competitor-prices/auto-adjust` (owner-entered price card reads raw cost_price for the subtitle
  margin; its PATCH applies a price without a business-ownership filter beyond RLS),
  `agents/flash-revenue-agent.ts:853` (clearance markdown floors at `cost ?? 0`),
  `agents/waste-elimination-agent.ts`, `aria/ask/action-planner.ts` (raw cost_price in the
  price-change planner), `pos/cart-intelligence` (raw cost_price, skips 0). pricing-agent's
  price-DROP path has no below-cost floor even with a known cost.

### Gates (both fixes)
tsc: FIX A full-repo 0; FIX B scoped tsconfig (14 changed entry files + transitive, 56 src files)
0 — full-repo tsc OOM-killed (shared memory with a concurrent FEEL-1 session). vitest: FIX A
2534/2534; FIX B run 2601/2602 — the 1 red is `provenance-chain.test.ts`, belonging to another
session's uncommitted figure-receipt work in the same tree (not touched here). eslint 0. canon
rail --working-tree pass. Pre-push hook NOT run (no push — lead pushes).
