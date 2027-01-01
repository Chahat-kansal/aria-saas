# RUN MS-FOOD: food safety record, hand-over for a day off sick, recipe units (1 Jan 2027)
No LLM call in any of it: +$0.0000/business/day. Nothing was read from or written to the live database, no DDL run, no production build.

## Done
| item | what |
|---|---|
| 0 | `cron/publish-scheduled`: one line with the count; the ids only in the run at 09:00 UTC. Posts untouched. |
| M33 | `/dashboard/compliance/food` (owner) and `/staff/portal/food` (staff, linked on Certificates): fridge, hot-hold and freezer temperatures, cooling, reheating, cleaning, deliveries; out of range asks what was done; late is marked; a change leaves the first entry struck out; works with no signal; printable for any dates up to a year, gaps named. |
| M276 | `/owner/<shop>/away`, from "I can't come in today" on Today. Made, shown, changed, then sent to one person. |
| M123 | `recipe-units.ts` (one pure converter), units and stock item picked in both recipe editors, the list of items with no recipe and of lines that cannot come off stock. |

## Where the food record lives
No new table. Each check is a `pos_audit_log` row (`food_check`); owners can read that table and the app has no way to change or delete a row. A fridge or freezer reading is also written through `logTemp` under the same id, so Close the day and the stock app see it. Hot-hold is not: that table calls anything above the limit a fail. What to check is a list of dated versions in `agent_settings` (`food_safety`); an old day is measured against the list it had.

Read first: FSANZ Standard 3.2.2A PDF and its evidence tool page (what category one businesses record, 3 months), cooling and reheating page, Standard 3.2.2 (5°C, 60°C, 21°C in 2 hours, 5°C in 4 more; no number for frozen). Layout: FoodDocs monitoring page and the SafetyCulture daily temperature log. Both pages describe features, neither shows its screen in full.

## Found
- Editing a recipe's ingredients never saved them (`PATCH /api/pos/recipes/[id]` dropped the list and said ok). Fixed.
- No recipe editor could link an ingredient to a stock item, so no recipe made there could ever take stock.
- The sale's recipe step calls `decrement_stock_quantity` with the signed-in client, which draft 20 says may not run it, and with 18 for "18 g". Left exactly as it is until the setting is on.
- Preparing a recipe in the stock app takes 18 whole units for "18 g" today. Same setting fixes it.

## Draft database change, to switch on M123
`20_pos1_fractional_stock.sql`, then `33_recipe_stock_ledger.sql`, then `ARIA_FRACTIONAL_STOCK=on` and a redeploy. Until all three: nothing about a sale changes, and the recipe page says so.

## Deliberate breaks, each turned a test red
stock unit not divided; setting always on; another shop's item accepted; ids in every run; hot judged as cold; late hidden; out of range not asked; hot written in the fridge table; a check accepted for another login; another person's checks sent; permission text not checked; hand-over open to non-owners; bank details let through; reason for absence included.

## Not done
- A void or refund does not put ingredients back. Options and add-ons (oat milk, extra shot) take nothing.
- Food checks are per shop, not per site.
- With no signal it opens on a phone where it was opened before, in the staff app. The owner's dashboard page keeps checks with no signal only while it is already open.
- The food page is in English only.
- The one-item till login cannot sign a check: a person's own login is needed.

## A person must check
1. On a phone: open Food safety checks, flight mode, write a fridge at 9°C, signal back: it arrives once, with both times.
2. Print the record from a real browser with the menu around it.
3. Send a hand-over to a test person and read it in their Inbox.
4. Edit a recipe's ingredients and open it again.

## Gates
Type check 0. Canon rail clean before each commit. Full suite once: 10,044 passed, 3 repo rules failed (query schema, direct log writer, raw fetch). All three fixed, and those rules with the food and hand-over tests run again: 170 passed. The full suite was not run a second time. Screens were drawn with made-up answers at 384 and 1280, not in the running app.
