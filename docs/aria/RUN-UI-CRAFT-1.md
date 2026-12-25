# RUN — UI-CRAFT-1 Phase 1 (tools) and TILL-NEXT (23 Dec 2026)

**Summary**
- Four design tools are set up: Hallmark, Unslop, Hairline (npm + two skills), 21st (reads `API_KEY_21ST`; without it the server does not work and nothing else is affected).
- The new till design is a COPY at `/pos/terminal-next`. `/pos/terminal` is byte-identical to `b22f17c`.
- Not merged to `main`. Founder decides after trying both.

## TILL-NEXT
**Second pass, 23 Dec:** the founder said the first build was not the mockup he approved. He was right: it kept the old structure with new colours.
Rebuilt to the approved boards: payment and "paid" in the sale's own panel, the shop scan screen (last item, sale lines, quick keys, total, ID, ways to pay),
table and customer buttons, and the 3D "Which table?" picker, now drawn live from each store's own `pos_tables` (`floor-scene.ts`), not a picture of one cafe.

| | |
|---|---|
| Files | `src/app/pos/(fullscreen)/terminal-next/{page,layout}.tsx`, `till-next.css`, `src/components/pos/till-next/{parts,FloorPicker}.tsx`, `floor-scene.ts`, `src/lib/pos/till-next.test.ts` |
| Changed outside the copy | `middleware.ts` matcher (+1 path, so the trial copy gets the till's checks), `POSShell.tsx` (business-type question not asked twice on the copy), `scripts/pos/terminal-replay.mjs` (`--variant`) |
| Same behaviour | replay: 54/54 scenarios, 60 distinct requests, same order, same bodies, same storage writes. `--wide` plays the shop scan screen too; one scenario is left out there (it removes "the first line", and that screen lists newest first) |
| Drift test | the code above the first screen must be identical; mutation (one comparison changed in the copy) turned it red |
| Replay tool fix | two tab scenarios failed old-against-old on `b22f17c`: one fake server was shared by both plays. Built per play now; 54/54 |

**Where things moved:** custom item, price check, scan customer cart, parked, refund, cashier, clock in/out, training, customer display, open/close
register, item order and the back-office links are in **All tools**. The menu slides in from the menu button. Discount, note, park,
split and clear sit with the sale; everything for the sale is also in All tools. Ask Aria is a button at the top; the full page is in All tools.

**Added:** items-in-sale count on each tile; last scanned item (shops); change to give on the paid screen; change next to each cash amount; ID notice (shops).
**Left out:** the moving green backdrop.

**Checked in Chrome** against a scripted server at 1440x900, 1024x768, 390x844, dark and light. NOT checked: a signed-in session on the real system,
a real barcode scanner, a receipt printer. Shared pop-ups (item options, returns, split, editing tables) take the new colours but keep their old layout.

**Found, not changed:** `AriaInlineCard` (both tills) shows products and prices written into the code ("Schweppes Soda 1L $4.99", "24-pack costs 18% less") that are not the
store's, and its "+ Add" only writes to the console. That breaks GROUNDING-TEETH. Needs a founder decision.

**When he decides:** keep new -> move `terminal-next/page.tsx` over `terminal/page.tsx`; keep old -> delete the files in the first row. Either way delete the loser, the
matcher line and the drift test.

## TILL-NEXT, third pass (24 Dec 2026) — back to the approved mockup, checked against Sip's real products
- The shelves and tray (3b3d99b1) were built without being shown first. The founder wanted the mockup, so they are gone.
- Tiles as drawn: photo fills the tile, price right under the name. The phone has its own layout: search on top, three tiles across, every table as a full-size button under the 3D room.
- `FloorEditor.tsx`: the owner sets the room out in 3D on the till, saved through the existing `/api/pos/tables` calls. Five starter rooms for a shop with none. The old list editor stays, under "Edit as a list". No DB change.
- NOT done: signed in on the real system; real scanner, printer or card machine; saving a room against the live database.

## New look for the owner app (24 Dec 2026)

Off by default, one switch per device: `/dashboard?look=next` turns it on, "Simple look" at the foot of the menu (or `?look=now`) turns it off. No page was rewritten and nothing was removed.

- **What changes:** the menu (eight areas plus "Everything", which also lists pages today's menu never shows), the top bar, five phone tabs, a sales chart on top of the retail Home, and colours.
- **How:** `src/lib/ui/look.ts` (switch), `src/lib/ui/look-paint.ts` (recolours what pages type inline, undone when off), `src/styles/look-next.css`, and `look-next.generated.css` (written by `npx tsx scripts/ui/build-look.ts`; a test fails when it is stale).
- **Colours that belong to the owner** (price tickets, staff, loyalty tiers, chat widget preview) carry `data-own` and are never recoloured. New colour pickers or previews need it too.
- **Checks:** `node scripts/ui/look-parity.mjs` opens every dashboard page in both looks and fails if a word, button or link is missing; `node scripts/ui/look-use.mjs` uses the menu, search, briefing and phone tabs by hand. Both need the pretend database (`scripts/phone-pass/start.sh`).
- **Not covered:** `/pos` back office, `/owner`, `/profile`, `/businesses`, customer pages, light theme. Ask Aria keeps its own colours. Four pages crash on the pretend data in both looks (`audit-checks`, `community`, `marketplace`, `settings/sharing`).

## Three designs for the trial till (25 Dec 2026)

Docket (default), Counter and Tiles, chosen in POS Settings > Till design or in the till's own All tools. Kept per device (`aria_till_design`); an open till follows at once, mid-sale included.

- **Looks only.** The page puts the name on `data-design` and only `till-designs.css` reads it. A test fails if code asks which design is on, if a rule hides anything, or if a rule is not tied to a design.
- **Proof:** `terminal-replay.mjs --base=origin/main --variant=terminal-next --design=<docket|counter|tiles> [--wide]`: 63 + 62 scenarios, all as the current till, in each design.
- **Light and dark** can be picked beside the designs (same switch as the side menu's). Every till screen and pop-up was measured for readable text in both. Pop-ups shared with the current till write dark colours by hand; `till-next.css` corrects them on the trial till only, so on the current till several are still hard to read in light mode.
- **Terminal opens what the device chose** (`terminal/layout.tsx`): the current till, whose page is untouched, until a design is picked in settings; then the new one at the same address. "Current till" in settings, or "Back to the current till" in All tools, goes back.

## The Register screen as a shop (25 Dec 2026)

A device that picked a till design (Docket, Counter, Tiles) sees `/pos` as the shop: lit with "Open" on the door while the register is open, dark and "Closed" when it is not. The current till keeps the old screen, unchanged. `src/app/pos/page.tsx` still does all the work; the new screen is handed the same figures and the same actions. No new request, no new figure. The session total is on the chalkboard and the reorder count is on the crate. Checked against a stand-in store, not the live one.

## Several tables on one bill (25 Dec 2026)

Before, a bill had one table; the rest of a big party looked free. Now every table of the party points at the same bill (`pos_tables.current_sale_id`, no database change). `pos_sales.table_id` stays the first table. "Add tables" is on the order strip and "Add tables / Change tables" on the bill, in all four till designs. The order, docket, receipt and printed bill say "Tables 4 + 5 + 6"; any of them opens the bill; paying, moving, joining or closing frees every one; paying for some items leaves them all on what is left. A table with its own bill is never taken: join the bills first. A sale paid straight away seats them all.

Checks: 8 new tests in `open-bills.test.ts`; `scripts/phone-pass/tables-flow.mjs` presses the real buttons. All against a pretend store.

Simple and Focus compared on all 165 owner pages, desktop and phone: nothing missing. The differences are chart and roster axis marks, which follow the width of the column. Fixed on the way: roster shifts could not be read in Focus.

## The shop: every POS page behind the till (26 Dec 2026)

Approved from pictures 1 to 3. A device that picked a till design gets the shop look on all POS pages; "Current till" keeps every page as it was. `ShopLook.tsx` turns on `html[data-shop]` and the painter from the Focus dashboard (`look-paint.ts`), so page code is not rewritten for colour; `shop-pos.css` holds dark and light. The old light sheet stands down with `:not([data-shop])`.

Drawn pages: products on shelves, the shelf ticket in the product form, the count on a clipboard, order bags, the cash drawer, the sales receipt, the reports newspaper, promotion posters, the customer card box, the delivery van, kitchen dockets on a rail, brass switches. Each drawn list has a "List view" button and remembers it. The shelf, card, poster, receipt and van use the page's own buttons and handlers.

New, not only looks: tapping notes and coins in the drawer adds them up and fills in "Actual cash in till". It saves nothing by itself. The van shows a delivery only when a purchase order has a date.

Known, from before and not changed: Export, Import and Merge on the customers page do nothing, and its Price List filter is empty. `/pos/sales-history` goes to `/pos/history`.

Check: `scripts/ui/shop-parity.mjs` opens every POS page in both looks. All on a pretend store.

Tools on these pages: Hallmark's checker and Unslop's list of signs were run after the pages were drawn. Emoji icons became line icons (`Mark.tsx`, shop look only), the palette became tokens, spacing went onto a 4 px grid, presses are felt, and empty pages carry a Hairline figure. 21st was not used: no key is set. Hallmark still counts 84 colour literals, mostly note, coin and drawing colours and the light values.

## 26 Dec 2026: what was broken, and the external links (design left alone, founder's call)

Picture 4 (customer pages) and the external apps in picture 5 are NOT to be redesigned: "they are great already just check for errors". `scripts/phone-pass/external-links.mjs` opens all of them (104 pages, signed in, as a visitor, and read-only against the live site) and lists crashes, failed calls, dead links and missing pictures.

- POS customers: spend read a column the route never sent, so everyone showed $0.00; the list stopped at 50; Export, Import and Merge had no handlers; the price-list and group filters matched nobody. All work, through the dashboard's own import and merge routes.
- Online store: took a product with required options without asking. It now asks. A basket saved before this with a missing choice drops that line.
- Item page: a missing choice was explained off the screen; a group asking for more choices than it has could never be added.
- Limit on `/api/public`: 30 a minute was shared by everyone on the shop's own internet, screens included. Reading is 100, each pickup screen counts on its own, saving stays at 30.
- Owner chat: `>` inside a `<style>` child made React throw the server's page away. Same fix on five siblings.
- Order page: "Ready in any moment", and "~15 min" for ever on an old order.
- Four dashboard pages fell over on a value they did not know.

Not changed, for the founder: "Open Drawer" on /pos/close and "Settings" on a connected integration have no handler; a merge keeps the higher points and spend, it does not add them.

Later on 26 Dec: booking times now stay inside opening hours when those are set (founder: "after 9"). Shorter booking hours still count; a place that closes after midnight keeps its booking end time.

The pickup board (picture 6) is built: `src/components/pickup/`, on the same address and the same data as before. The plain lists stay, one tap away, remembered on each screen. The founder wants nothing else from picture 6: no dashboard light mode, Canopy, customer screen or kiosk redesign.
