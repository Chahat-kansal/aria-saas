# RUN: TRY-OUT (26 Dec 2026)

Founder: "Yes do it" to the juice test; then "the name squeezed this morning is dumb"; then "do it but not with this theme make it look good".

## What it is
Growth > Try-outs. One item gets a new name, words and price for 14 days. The page says how many must sell to make the same money, the till changes on the first day, the old name and price come back by themselves, and the owner keeps the new one or leaves it.

## Decisions
- **No schema change.** Try-outs live in `agent_settings` (agent_type `try_outs`). The five-minute timed-prices job starts and ends them.
- **No model writes a figure.** It only suggests names, and code drops slogans and anything the shop never mentioned. Each claim must be ticked as true. Diet and allergy words are refused.
- **The result allows for the season**: what the items beside it did in the same two weeks. When luck could explain the gap, the headline says "It looks like".
- **A price or name changed by hand during a try-out is left alone.**
- **Look**: white page, the item's own colour, the real poster as the preview. Classes only, so the dashboard repainter leaves it alone.

## Checked
- `scripts/phone-pass/try-outs-flow.mjs`: the whole life of a try-out on the pretend shop, 8 steps, at 390 and 1280 wide.
- Found by looking, then fixed: the poster printed blank; $317 less $240 read $78; the headline was surer than the page; phone buttons were 40px tall.
- Mutation: the season allowance removed, 1 of 12 tests red.

## Not checked
- The name suggestions have not been run against the real model: this workspace has no key. The flow uses fixed ones.
- Real sales. Sip has too few, so it will show "Not enough sales to learn from yet".

## Discovered
- Sip's saved costs are all exactly 40% of price, so its results would not mean much until real costs are in.
