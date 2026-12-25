# RUN-CX-APP-2 — the customer app that shows your order (26 Dec 2026)

Asked by the founder after a video of two ordering apps: build all of it, then go further with loyalty and scratch cards.

## What changed
| part | where | note |
|---|---|---|
| One price per option | `src/lib/pos/option-price.ts` | `price_cents` (online) and `price_adjustment` (till) disagreed on 31 of Sip's 57 options. Data set to the higher amount (founder's yes). Every reader uses `optionCents`, every writer `bothOptionPrices`. |
| The picture is the order | `lib/cx/food-picture.ts`, `lib/cx/drink-look.ts`, `components/cx/LiveFood.tsx`, `LiveCup.tsx` | Existing cut-outs for burger, toastie, wrap, bowl, salad, breakfast; a drawn cup for drinks. What has no cut-out is never drawn as something else (chicken burger = photo). |
| Take it apart | same | Each part named, with the owner's own words. |
| Run out today | `lib/cx/app-doc.ts` `out` | Off until the shop's next day. Hidden on all online menus and refused by `place-order`. The till is not changed. |
| Seasonal home | `components/cx/SeasonHero.tsx`, `api/cx-app/propose` | Aria drafts, the owner saves. Off = the old home, unchanged. |
| Visit card + scratch panel | `lib/cx/visit-card*.ts` | No luck: same reward order for everyone. Paid as points through the existing ledger. Once only: UNIQUE(rule_id, sale_id) is written first. |
| Gift cards by customers | `lib/cx/gifts.ts`, `[slug]/gift` | Card made only after Stripe says paid; one payment = one card (id derived from the payment). 36 months minimum. Off until the owner switches it on. |
| Order progress, driver map | `components/cx/RiderMap.tsx`, `/deliver/[token]` | Position goes phone to phone over Realtime broadcast, never saved. |
| Owner's screen | `/dashboard/customer-app` | |

Settings: one `agent_settings` row, `agent_type = 'cx_app'`. **No schema change.** One new rule row type, `scratch`, in `loyalty_reward_rules`.

## Behaviour that changed for customers
- The item page stays open after "Add to cart" and shows "View bag" (it used to jump to the cart).
- The price at the top includes the chosen options.
- An option group that allows one swaps to the new choice (tapping a second one used to do nothing).
- "Today's picks" open the item, not the top of the menu.

## Known and not done
- A Stripe refund of a gift card payment does not switch the card off: void it in Gift cards as well.
- Chicken and veggie patties have no cut-out in the repo.
- Map pictures come from OpenStreetMap's public servers; `NEXT_PUBLIC_MAP_TILES` swaps them when volumes grow.
- Scratch panels: with no chance in them the trade-promotion rules on lucky draws should not apply. Not legal advice.
- AI cost: season draft about $0.0005/business/day (about $0.005 a press), `scripts/ai-cost-model.json` `cx_app_season`.

## Design tools (asked by the founder mid-run)
- **Hallmark** `sloplint` on every new screen. Fixed: emoji as icons, arrows glued to labels, missing focus and press states, loose colours (now `components/cx/tokens.ts`), a hidden canvas without a label. Left: rule 20 (its own stamp comment), which is for pages it deals a theme to.
- **Unslop** audit, polish depth on the item page and home. Fixed: lime glow on buttons, pills and tabs (DESIGN.md allows glow in one place only), tracked capitals, the dot-joined lines, a bouncing spring, a height that was animated, steam that never stopped.
- **Hairline** `Basket` on the empty cart, in place of an emoji.
- **21st** not used: its key is not in this workspace.

## Second look at the video (same day)
The first reel is a SwiftUI fan concept, drawn in code. Added what we had missed: the drink pours in as a stream, layer by layer, and pours again when the order changes; sizes are cups of different heights; "Add to cart" turns the glass into a lidded takeaway cup with the shop's own name; the next and last items peek in on the home screen; ready-made gift messages. No new library.
