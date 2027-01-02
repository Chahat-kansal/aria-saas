# RUN — RECIPE-WEEK, 3 Jan 2027

**Built on branch `till-stall`. Not live. No database change.**

## Found
- **"Effective margin (incl. waste)" was wrong on every recipe.** It took a week of sales and took off the ingredients for one batch. 100 coffees for $500 at $1 each read 99.8%; it is 80%.
- A recipe with no known cost read 100%.
- Waste logged as "2 kg" was costed as two serves. The page sent that sum and the server saved it.
- A failed read showed as no waste and no sales.

## Changed
- `src/lib/inventory/recipe-waste.ts`: cost per serve times what was sold, returns taken off, same cost rules as the recipe pages.
- Not known is said as not known: "cost not known", "waste not costed", "and 1 with no cost known".
- The server works out what waste cost. It costs serves, and leaves kilos and litres without a cost; the form says so.

## Checked
- 6 tests. `scripts/phone-pass/recipe-week-flow.mjs`, 3 steps in a real browser on the pretend shop.
- Live: no recipe waste has been logged, so no wrong cost is saved. Both live recipes have no ingredient costs, so they will say "cost not known".
