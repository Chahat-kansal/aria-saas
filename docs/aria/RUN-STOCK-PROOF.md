# RUN — STOCK-PROOF: M115 INV-VELOCITY-1, M124 FOODCOST-1, M125 INV-WASTE-1 (2 Jan 2027, Claude in chat, branch `stock-proof`)

**Why these:** the list said "built and reachable, but no test found". Nobody had claimed them. Checking what is live comes before adding.

## Found live (Sip, read-only queries, 2 Jan 2027)
- `product_performance_scores` holds two readings. The nightly one covers all sales and has an ABC class. The menu agent's covers four hours and has
  none. From December the agent's came last, and every "latest snapshot" read found it. No class was read as `dead`.
- So Aria's context listed all 74 products as dead, and the nightly job set the reorder level of **all 23 counted products with sales to 0**.

## Fixed
| what | was | now |
|---|---|---|
| Sales speed, reorder levels, daily tasks, count list | newest row of either kind | newest nightly reading (`daily-scores.ts`, one place) |
| A reorder level typed by the owner | overwritten each night | stays |
| ABC class | a product over 80% of sales was B or C | the best seller is A (also in the Top sellers report) |
| Food cost: an ingredient in several recipes | all its use charged to each, total counted it again | shared out by what each recipe should use |
| Food cost: serves, returns, outlets, cost per gram | ignored, kept full revenue, mixed, rounded to $0.00 | divided, netted, matched, exact |
| Food cost: grams against kilos (only with fractional stock on) | compared as they stood | converted, or said to be not comparable |
| Waste not saved | stock still went down | nothing moves, and it says so |
| Waste today | total of the newest 100, no-cost items silently left out | all of it, and how many have no cost |
| Expiry write-off | only the old product total went down | the outlet's count too |
| Menu agent scores | every set ever saved (15,540 rows) | the newest set |
| A failed read | "nothing sells", "$0 wasted", "no recipes" | an error |

**Proof:** `src/lib/inventory/stock-proof.test.ts`, 19 tests. On the old code 18 fail.
**Gates:** tsc 0 · vitest 10,369 of 10,369 · canon rail 0 · build 0 (`BENCH_BUILD=1`).
**Sweep:** `product_performance_scores` has 9 readers and 2 writers. Six readers changed. The reset route deletes all sets on purpose, the agent's "before" figure
is its own, and `count-policy.ts` only names it in a comment.

**After it goes live:** levels correct themselves at the next nightly run. Nothing was written to the database by hand.

## Not done, or parked
- **Sales speed is averaged over every sale since the first one** (264 days at Sip), so a product that stopped selling keeps a level and is not called dead, and one that
  never sold is not listed. Fixing it needs a date range in the database function `velocity_aggregate`: a schema change, for the founder.
- That function also keeps the full revenue of returned items (1 line live).
- `api/pos/recipes/[id]/cost` uses an ingredient's SELLING price as its cost and saves it on the recipe. Needs the unit work of M123 to put right.
- Waste has no outlet, so food cost for one of several outlets includes all outlets' waste.
- A typed reorder level has no "back to automatic" button.
- M127 (one stocktake screen) not started. Nothing was tried by hand on a real phone.

Cost: no LLM call added, +$0.0000/business/day. No database change.
