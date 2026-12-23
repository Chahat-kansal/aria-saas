# RUN-POS-1 (23 Dec 2026)

Branch `pos-1`, worktree `/home/claude/wt/pos1`, from `main` 9536ca62. Not pushed. No DDL, no production writes, no LLM call added.
Order of work: the coordinator's list of 23 Dec (POS-GAP B1 on), refunds first.

## 1 and 2. Refunds, gift cards, direct deposit, store credit
Committed together: a refund has to put money back on a gift card, and both sit in the sale engine.

| | before | now |
|---|---|---|
| Refund on the till | the item list was always empty; what it posted was refused by the database; the till said "processed" | opens the real sale, goes through the return engine, says "saved" only after the server does |
| Refund amount | shelf price, sent by the till | what the customer paid, worked out from the sale; discounts and cash rounding included |
| Owner's refund limit | skipped by the till; elsewhere it trusted the till's price | asked with the server's own amount; manager PIN over it |
| Two presses, two tills | two refunds possible | one: a key per refund, and the units are claimed before anything is written |
| Gift card | balance never moved | taken once per sale; short, expired or cancelled = refused; the rest by cash or card; back on refund and void |
| Direct deposit, store credit | every such sale refused by the database (`payment_method` CHECK) | header `other` + `payment_subtype`, true name on the tender line; store credit comes off the real balance or there is no sale |
| Credit note (SC-…) from a return | no screen could spend one | typed into the gift-card box |
| Exchange | took the goods, gave nothing | gives a credit note for the value |
| End of day | cash refunds, cash in/out and the cash half of split bills left out; page always assumed a $200 float | one count (`till-money.ts`) on every closing screen; the server works out the expected cash |
| Void | three copies, one restocked before the void was saved | one engine (`void-sale.ts`); a part-refunded sale cannot be voided |
| GST | on shelf price; GST-free sales got 10%; items without a tax code on a mixed bill got 0 | on what was paid, per line; a real 0 stays 0 |

An old till page still open that posts a refund the old way gets "This refund was NOT recorded. Reload the till".
A gift-card sale refused after the receipt (another till emptied the card in between) stays in the unsaved bar with
"Paid in cash / Paid by card". An offline till does not take a gift card and says why.

Proof: `money-back.test.ts` 24, `create-sale-tax.test.ts` 8, on a database that remembers. Ordinary sales (card, cash, split,
discount, dine-in, with and without tax codes) write the same rows as `main`: 9 of 9 compared.
Mutation checks, each red then restored: balance guard, earlier history row, tender mapping, till's price, ignored claim,
cash refunds not counted, limit not asked, void keeps the card's money, tax on shelf price.

Not exercised: a real card refund (done on the card machine), a real till in a browser.

## 3. What the customer asked for reaches the kitchen
| | before | now |
|---|---|---|
| Special instructions | "Done" closed the box and threw the note away; the option picker's note too | on the cart line, the sale, the station ticket and the kitchen page, word for word; a line with a note stays its own line |
| Options in the kitchen | `[object Object]`; the station filter would crash | words, one line each; old orders read correctly too |
| Order type and table | never sent: every docket said "Takeaway" | sent; the docket says "Table 4" or "Pickup · Jo"; they do not follow the next customer |
| Tables | the Tables page opens the till with a table, which the till ignored; none ever showed as seated | read; the table shows as seated with its bill until staff free it; a seated table can order again |
| Restaurants | order type, floor plan, kitchen and online bell were for cafés only | restaurants and bakeries too |
| "+ Note" lines | not sent to the kitchen | a ticket of their own |

Nothing reads, checks or summarises a note. No code or model infers allergy safety from it.
Proof: `kitchen-order.test.ts` 6, two new replay scenarios, 49 of 49 as expected. Mutations red: options as objects, note dropped,
café only, table not seated. Still open: seats and courses (menu actions exist, not connected) and open tabs: POS-GAP build 7.

## 4. Split bills
| | before | now |
|---|---|---|
| "Split Bill" on the till | saved the bill as an open sale no screen could take money for; not revenue, no stock, kitchen, points, options or customer | Take each payment (cash or card, tip on top), then ONE ordinary sale of the whole cart, paid by those tenders |
| No internet | could not start | works like any sale: kept on the device until saved |
| Cancel | tried to delete the draft; the database refuses deletes, so it stayed | nothing is written until the money is taken; a draft (Aria's suggestion makes one) is voided and kept; refused once a share is paid |
| Tips | had to be taken out of the bill | on top; kept with each person's payment; cash tips count in the drawer |
| Who paid what | - | recorded after the sale, for the group's history |

Proof: two replay scenarios (51 of 51), `draft/[sale_id]/void/route.test.ts` 3, one more in `money-back.test.ts`. Mutations red:
delete put back, paid share ignored, tips lost, cash tips not in the drawer.
Not changed: `/api/pos/splits/[id]/pay` for bills parked before this. No screen calls it.

## Gates after step 4
Scoped type check over every POS file and what it imports: 0. The full repo check ran out of memory on this box twice.
Tests: all POS folders, plus every test elsewhere that uses the changed modules. Lint clean. Canon rail passes. Replay 51 of 51.
The rail read 8 sums of one bill's lines or tenders as revenue. They are not; they now go through `addUp()` (`sale-lines.ts`),
a loop, the same answer `refund-limits.ts` gave to the same false alarm. No bypass used.

## 5. Happy hour and scheduled prices on the venue's clock
| | before | now |
|---|---|---|
| Happy hour, day and hour offers | server time (UTC): 5pm to 7pm ran from 3am or 4am | the venue's own clock and day; a window over midnight works; "0 to 23" is all day |
| Uses per day | started again at 10am or 11am | at the venue's midnight |
| Timed prices | looked at once a day, at 09:00 UTC, so most never came on | every 5 minutes (`vercel.json`, one new cron); off again to the price they replaced |
| Future prices | applied when somebody opened that page | on the venue's date, by the same job |
| One-off scheduled changes | 3pm or 4pm on the day | from midnight |
| The till | read its prices once, when opened | again every 5 minutes; the cart keeps its price |
| End-of-day markdown on one category | took its discount off the whole cart | that category only |

Proof: `venue-clock.test.ts` 18, with both daylight-saving nights and Perth. Mutations red: UTC clock, old original price, UTC date.
A timed price for a whole category still has no screen and is not applied.

## 6. One correct tax invoice
One builder (`lib/pos/invoice.ts`) behind the screen receipt, the shop's own design, the browser print, the thermal printer, the
email and the customer's link.
| must be there | before | now |
|---|---|---|
| the words "Tax invoice" | missing on three; printed even without an ABN on one | on all, only with an ABN, GST registration and GST in the sale; else "Receipt" or "Refund" |
| ABN | read from receipt settings only, which most shops leave empty | receipt settings, else the business profile |
| which items are taxable | never | marked * on a mixed bill |
| GST | 1/11 of the total on the thermal printer | the saved figure; none shown if the business is not registered |
| discount | left out of most | shown |
| buyer at $1,000 or more | not asked | asked for a name or ABN after the sale; it never holds the sale up |
Also: a GST-free line is saved as 0% (it was saved as 10%); a receipt that was not emailed says so; typed text cannot become HTML.
Proof: `invoice.test.ts` 8 checks every receipt for the same words. Mutations red: title without ABN, no mark, typed HTML, GST-free line.
Two of them stayed green at first: the test was matching the footnote's star, and nothing read the saved line. Both tests were tightened.

## 7. The card screen
"TAP TO PAY" and "Payment approved" are gone: the till does not charge cards. It now says to take the payment on the shop's own card
machine and confirm it there, then "Sale complete". Same on the customer display.

## 8a. Rewards name what they pay for; the last item online
- **Rewards.** The owner had no screen for rewards customers buy. Loyalty, Rewards now has one: name, points, and any items or categories
  it pays for. Stored in the rule's `config` (`product_ids`, `category_ids`; `product_id` stays the first item for older readers), no DDL.
  The till and `/api/pos/sale` take ONE covered item off, at this bill's price; the server reads an item's category itself.
- **Stamp card.** The till's stamp button never showed (the till dropped the flag it needed), and it took nothing off. It shows when the
  card is full, and takes off one item the owner picked (a `stamp_reward` rule; `rule_type` has no CHECK). Until picked: "no item set".
- **Sip's own three rewards** still name one item each. The owner widens them on the new screen; live data was not touched.
- **Online order.** EXTERNAL-1 already refuses a counted item that is short before payment. One gap was left: the last one sold between that
  check and the sale. The card was charged anyway. Now the order is cancelled, the customer told, Stripe never asked.
- Proof: `check-reward`, `point-rewards`, `sale-route`, `place-order` tests. Mutations red: category match, stamp cap, last-item stop.

## 8b. The till opens with no internet (first slice)
- `public/till-sw.js` (scope `/pos/terminal` only) keeps the page and its code. The network is always asked first, so an old copy cannot
  hide a new version; the copy is used when there is no answer. `lib/pos/till-memory.ts` keeps the last products, options, settings,
  register, permissions, surcharges and receipts. Sales go out through `unsaved-sales.ts`; no second queue.
- A bar says there is no internet, how old the prices are, and that gift cards, store credit and refunds need it.
- Signing out clears it. A different shop's lists are dropped. A chunk error with no internet no longer reloads the open till away.
- Proof: `till-memory.test.ts` (6; mutation "shop changed" red); `scripts/pos/till-offline-check.mjs`, a real browser on a pretend shop:
  opens offline, new version wins online, signed-out device does not open. Not yet run against the real Next build.
- Correction: commit 8a left one `terminal-actions` test red (its harness lacked `paysFor`); fixed here.
**Not in this slice, and the plan:** (1) open or close the register offline: queue it like a sale, with the device's own session id.
(2) Cash-only handling of member prices and points redemption offline: hide redemption, since the balance cannot be checked.
(3) Options loaded per item (variants) are kept only once opened; fetch all variants in bulk as options already are.
(4) Timed prices do not change while offline: send the day's windows with the catalogue and apply them with `venue-clock.ts`.
(5) Kitchen screen and printers on the same network: needs a local device link, a project of its own.

## The found list
| found | was | now |
|---|---|---|
| delete a product | always failed (the database refuses it) and the screen removed the row anyway | hidden from every list, its sales keep it; a failure is shown |
| POS media upload | wrote a column that does not exist | works (`file_url`); a failed list or delete is an error |
| add an item to a stock transfer | same | works |
| latest supplier and cost (`buying`, `resolve-cost`, `replenishment-agent`) | sorted inside the joined order, so "latest" was any order | sorted by the order's date |
| selling or topping up a gift card | nothing said how it was paid; cash made the drawer look over | staff choose Cash, Card or No payment. Cash is counted in the drawer; card is explained at register close. It is money held: no sale is written, so no report counts it until the card is spent |
| an unfinished split bill | no screen listed it | comes up with the held bills after an hour; opening it puts it in the cart and closes the draft. One with part paid is left alone |
| Hold a bill, server says no | the cart was cleared and the bill was gone | stays in the cart, and says so |
| a held bill opened on two tills | both could charge it | the second is told |
| recipe ingredients, weighed stock | whole numbers only | SQL draft and plan: `ddl-pack/20_pos1_fractional_stock.sql`. Not run |

Proof: `gift-card-money`, `unfinished-bills`, `product-delete` tests, each red without its fix; replay 51/51. The four sort changes and the media
and transfer columns are checked against the live schema and by types, not by a request to a live server.
Seen, not changed: `/api/gift-cards` (dashboard) always uses the owner's FIRST business, not the active one. An online card order that is never
paid takes its stock at placement (none exist now). Voiding it now gives the stock back; nothing does so by itself, and a timer to cancel
unpaid orders is a decision about how long to wait. `role in (…, 'admin')` matches nobody and does no harm.

## 9. One source for the business type
**The owner's question: do Aria and the POS know what kind of business this is?** Partly, and inconsistently. The type is
`businesses.industry`. It was read from ten separate lists that disagreed. What that did, checked against the live database (23 Dec 2026):
| found | effect |
|---|---|
| the product form wanted `retail` + a subtype for a bottle shop; live bottle shops are saved as `liquor` | both live bottle shops got the general retail form, never the liquor one |
| options (modifiers) were refused by the server to every business that was not a café | a restaurant or bakery could see the Modifiers page and save nothing |
| a business with no type: the till started as a bottle shop, everything else called it retail | one live business has no type |
| the six service choices at sign-up ('swim school', 'tutoring'…) are not values the database accepts | every service business was refused at the last step of sign-up, with a raw database error |
| `/pos/setup/welcome` offered five labels and posted them to a route that does not exist | nothing was saved; the till opened as if it had been |
| no item in either live bottle shop is marked 18+ (4 items, 0 marked) | the till has never asked a bottle shop for ID |
| saving the POS policies page replaced the whole policies column | fine until something else is kept there |

**Now.** `src/lib/industry/business-type.ts` is the one list: 12 POS types, their names, the till's starting layout, and what each
switches on. The menu, the till, the product form, the layout, the switcher colours, the kitchen check, the settings page and the setup
screen all read it. The type sets DEFAULTS and never locks: Setup > Business Type now has a switch for every feature, kept in
`businesses.enterprise_policies.pos_features` (no new column), and the owner's choice wins both ways. A business with no type is general
retail everywhere and is asked once, on the till and on every POS page. A change reaches an open till with its next item refresh (5 minutes
at most) because the type and the switches now travel with the item list. Every screen saves a value the database accepts.
A bottle shop's new items start as 18+ unless the caller says otherwise (a switch the owner can turn off).

Proof: `business-type.test.ts`, 15 checks, including the menu for each of the 12 types against the old hand-written lists, the three routes,
and a rail that goes red when a POS file names business types of its own (80 such lines before, 18 now, each listed with its reason).
Mutations red: no type = bottle shop (3), choice ignored (2), service choice not mapped (1), switches wiped by the policies page (1),
a new list in a POS file (1), raw text saved as the type (1). Replay 51/51; saved sale rows identical (9 cases).
Not moved, and why: `industry-config.ts` (the dashboard's menu), `industry-features.ts` (sign-up's feature list), `vertical-copy` (wording,
which already reads the product form's answer and so is now right for bottle shops) and the ~70 `?? 'retail'` reads outside the POS are
other domains. They agree with this list on a missing type; they are listed, not changed.
Not exercised yet: the 18+ default through a real "add product"; the ask-once banner and the switches in a browser (the sweep below).

## 10. The till as each kind of business (real app, pretend database, 23 Dec 2026)
`scripts/pos/type-sweep.mjs`: the real app in a real browser against `scripts/phone-pass`, the business set to each type in turn, at
1024 px and 384 px. D = on by default, A = available (off until the owner switches it on in Setup > Business Type), n/a = not a switch.
Every cell was read off the screen, not from the list.

| on the menu or till | café | restaurant | bakery | bottle shop | convenience | grocery | general retail |
|---|---|---|---|---|---|---|---|
| till's starting layout | Search-first | Search-first | Shelf | Fast grid | Fast grid | Fast grid | Fast grid |
| Kitchen button on the till, Kitchen (Expo), Kitchen Stations | D | D | D | A | A | A | A |
| order type on the till; Dine-in opens the floor plan | D, opened | D, opened | D, opened | A | A | A | A |
| Modifiers, Sale Keys, Surcharging, Split Groups | D | D | D | A | A | A | A |
| Recipes & Costing, Production Plan | D | D | D | A | A | A | A |
| Waste Log, Expiry Tracking | D | D | D | A | D | D | A |
| EOD Markdown | D | A | D | A | D | D | A |
| Laybys | A | A | A | D | A | A | D |
| Shelf Tickets, Mobile Scanner | A | A | A | D | D | D | D |
| Future Prices | A | A | A | D | D | D | A |
| Fitting Rooms | A | A | A | A | A | A | A |
| a new item starts as 18+ | no | no | no | yes | no | no | no |
| ID is asked before an 18+ item is paid for (n/a) | asked | asked | asked | asked | asked | asked | asked |
| a scanned barcode adds the item (n/a) | added | added | added | added | added | added | added |
| a weighed item asks for the weight (n/a) | asked | asked | asked | asked | asked | asked | asked |
| fits a 384 px phone (px wider than the screen) | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| items with no photo drawn as a bottle or can (of 40) | 0 | 0 | 0 | 41 | 12 | 12 | 12 |

Also exercised, on a phone and a tablet:
- A business with no type: the till asks once; choosing "Liquor / Bottle shop" saved `liquor` and the question went away.
- A bottle shop switching Kitchen screen on: stored as `pos_features.kitchen`; Kitchen (Expo) joined its menu, Laybys stayed, and the till
  showed the Kitchen button and the order type. So nothing is locked by the type.
- Changing the type on the settings page saved the new one. The setup screen saved a grocery shop's name and type (it saved nothing before).
- Sign-up as a swim school is accepted (status 200) and saved as `professional`, with "swim school" kept as its subtype.

Found by looking, and fixed:
- An item with no photo was drawn as a beer bottle in every kind of business. In a café the words were guessed too: a flat white as white
  wine, an Americano as a can. Now only a bottle shop gets the bottle; a food venue only draws a bottle or can the owner set.
- The Shelf layout, a bakery's starting layout, drew every item as a bottle. Fixed the same way. This last fix was type-checked; it
  was not opened in the browser again.
- The till's live price channel could be made twice (seen as an error on every load in the test app). It is made once now.

Found, NOT fixed (each changes what the till does for existing shops, so each needs its own commit and replay scenario):
1. **Promotions never apply at a non-food till.** The discount bar says "all industries get discounts" but the till only shows it for
   food venues. A bottle shop's promotion would not come off the bill. Live today: no non-food business has a promotion.
2. **The online-order bell on the till is food-only.** A shop taking online orders sees them on Online Orders, not on the till.
3. In grocery, convenience and general retail 12 of 40 made-up items are still drawn as a bottle or can because of a word in the name
   ("Americano" contains "can"). That guess is older than this work and was left for bottle shops' sake.
4. `/pos/setup/welcome` collects an outlet name and a team it does not save; it now sends the owner to the page that does.
Not exercised: price-label barcodes, laybys and surcharges at the till (POS-2 is building them); the 18+ default through the Add Product
screen (it was exercised through the same route the screen calls). The auth "Lock broken" message in the sweep comes from reloading the
page quickly in the test, not from the app.

## 11. Three open items from section 10
1. **Promotions in every business.** The till's promotions bar was shown to food venues only. It is shown to all now. Two faults came with it and are
   fixed for cafés too: a promotion kept its first amount when the cart changed, and stayed on after the cart no longer earned it. Now each
   answer brings the bill up to date (`syncPromotions`); an answer to an older cart is dropped, and if promotions cannot be read
   nothing is taken off. An automatic promotion no longer joins one the owner marked "does not combine". The sale never waits for any of this.
2. **Online orders ring on any till** whose shop takes online orders (`takes_online_orders`, sent with the items). The bell also clears when the
   orders were dealt with on another screen; it used to stay.
3. **Pictures.** Outside a bottle shop a word counts only as a whole word: "Americano" is not a can, "Ginger Nuts" is not gin.
Proof: unit tests; 2 new replay scenarios as a bottle shop; replay 56/56 against `1f82a10a`. The replay tool had two faults of its own, fixed: the
pretend server for tabs kept its memory from OLD to NEW, and a part that loads on first use made whichever side ran first look different.
A promotion staff take off by hand stays off for that sale, and can be put back from the Promo list; the next sale gets it again. (Reloading the
page mid-sale forgets that.) The bell clearing has its own replay scenario. Note: the replay tool compares the till PAGE with the old one; both
sides use today's components. Not opened in a browser yet: that is part of the flow table.

## 12. Aria's suggestion on the till is the shop's own data
The card showed products and prices written into the code ("Schweppes Soda 1L $4.99", "24-pack costs 18% less") and its Add button wrote to the console.
Now: "12 of 40 sales with Flat White also had Muffin, last 60 days", counted from completed sales (`lib/pos/bought-together.ts`), with the till's
own price, only when the item is listed, in stock, not sold out and not in the cart. Add goes through the normal add path. It needs 20 sales with the
item, 5 together, 10% of them, and more than the other item's own popularity explains; otherwise nothing is shown. Read once an hour in the
background from `/api/pos/basket-analysis`; no model, nothing awaited by a sale. That route also read only the first 1,000 lines; it reads all now.
Live check (24 Dec 2026): Sip has no pair in the last 60 days that passes, so its till shows no card. That is the intended answer.
Proof: `bought-together.test.ts`; a replay scenario (61/61); mutations red: out of stock, popularity, Add does nothing.
