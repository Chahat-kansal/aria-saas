# RUN — RECIPE-COST (2 Jan 2027, Claude in chat, branch `recipe-cost`). Follows STOCK-PROOF; part of M123 and M124.

**Found:** each recipe route worked out cost for itself. Between them:
| was | now |
|---|---|
| Recalculate used an ingredient's SELLING price as its cost, and saved it | what it was last bought for (`resolveCostBatch`); a typed cost stands when there is no purchase |
| a price per litre times millilitres | converted to the recipe's unit, or the typed cost stands and it says why |
| an unknown cost counted as $0 (live: "Turmeric Latte Bowl", cost $0, margin 100%) | total and margin unknown, the ingredient is named |
| the cost of a recipe for 4 set against the price of 1 | by the serve. Scaling used 1 too, and made 4 times too much |
| $0.002 a ml rounded to 0 cents, and the 0 was read first | the exact cost first; 0 cents is never saved for a real cost |
| new ingredients kept the old total until Recalculate | worked out on every save |
| menu insights sorted unknown margins as 0%, with deleted recipes and voided sales | left out and named; active recipes and completed sales only |

One calculation: `src/lib/inventory/recipe-cost.ts` (pure), saved by `recipe-cost-store.ts`. Used by the list, one recipe, create, edit, recalculate, scale, menu
insights, food cost and prep.

**Proof:** `recipe-cost.test.ts` (10), and `scripts/phone-pass/recipe-cost-flow.mjs`: 5 steps in a real browser on the pretend shop. The flow caught a fault of this
sprint: Edit straight after Recalculate showed the old costs.

**Gates:** tsc 0 · vitest 10393 passed · canon rail 0 · build 0 (`BENCH_BUILD=1`).

**Live data:** nothing was written. The two Sip recipes have no costs on any ingredient, so both now say "No cost yet". The wrong $0 and 100% still sit in the row, are no
longer shown on these screens, and go at the next save or Recalculate.

## Not done
- `/api/recipes` (the older routes) still saves whatever margin it is sent. Nothing in the repo calls it.
- The cost optimiser still lets the AI estimate savings when no cost is known. It labels them as estimates.
- Waste logged against a recipe with no known cost adds $0 to the weekly waste figure without saying so.
- Margins use the price with GST in it, as the rest of the app does.

Cost: no LLM call added, +$0.0000/business/day. No database change.
