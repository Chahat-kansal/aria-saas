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

## TILL-NEXT, third pass (24 Dec 2026) — the counter, not a form
- Items stand on lit shelves with a ticket on the shelf edge; the sale is shown on a tray; the shop scan screen has its own shelf. Pictures are rendered by us: `public/images/till/` (70 KB in all).
- `FloorEditor.tsx`: the owner sets the room out in 3D on the till (drag, turn, seats, shape, size, copy, remove, undo, inside/outside), saved through the existing `/api/pos/tables` calls. Five starter rooms for a shop with none. The old list editor stays, under "Edit as a list". No DB change.
- Replays 58/58 and wide 57/57 against `origin/main`; vitest 7,257; build 0. Mutation: breaking `touching` turns 2 of 5 editor tests red.
- NOT done: signed in on the real system; real scanner, printer or card machine; saving a room against the live database.
