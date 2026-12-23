# RUN — UI-CRAFT-1 Phase 1 (tools) and TILL-NEXT (23 Dec 2026)

**Summary**
- Four design tools are set up: Hallmark, Unslop, Hairline (npm + two skills), 21st (reads `API_KEY_21ST`; without it the server does not work and nothing else is affected).
- The new till design is a COPY at `/pos/terminal-next`. `/pos/terminal` is byte-identical to `b22f17c`.
- Not merged to `main`. Founder decides after trying both.

## TILL-NEXT
| | |
|---|---|
| Files | `src/app/pos/(fullscreen)/terminal-next/{page,layout}.tsx`, `till-next.css`, `src/components/pos/till-next/parts.tsx`, `src/lib/pos/till-next.test.ts` |
| Changed outside the copy | `middleware.ts` matcher (+1 path, so the trial copy gets the till's checks), `POSShell.tsx` (business-type question not asked twice on the copy), `scripts/pos/terminal-replay.mjs` (`--variant`) |
| Same behaviour | replay: 54/54 scenarios, 60 distinct requests, same order, same bodies, same storage writes |
| Drift test | the code above the first screen must be identical; mutation (one comparison changed in the copy) turned it red |
| Replay tool fix | two tab scenarios failed old-against-old on `b22f17c`: one fake server was shared by both plays. Built per play now; 54/54 |

**Where things moved:** custom item, price check, scan customer cart, parked, refund, cashier, clock in/out, training, customer display, open/close
register, item order and the back-office links are in **All tools**. The menu slides in from the menu button. Discount, note, park, lay-by, split
and clear sit with the sale. Ask Aria is a button at the top; the full page is in All tools.

**Added:** items-in-sale count on each tile; last scanned item (shops); change to give on the paid screen; change next to each cash amount; ID notice (shops).
**Left out:** the moving green backdrop.

**Checked in Chrome** against a scripted server at 1440x900, 1024x768, 390x844, dark and light. NOT checked: a signed-in session on the real system,
a real barcode scanner, a receipt printer. Shared pop-ups (floor plan, item options, returns, split) take the new colours but keep their old layout.

**Found, not changed:** `AriaInlineCard` (both tills) shows products and prices written into the code ("Schweppes Soda 1L $4.99", "24-pack costs 18% less") that are not the
store's, and its "+ Add" only writes to the console. That breaks GROUNDING-TEETH. Needs a founder decision.

**When he decides:** keep new -> move `terminal-next/page.tsx` over `terminal/page.tsx`; keep old -> delete the files in the first row. Either way delete the loser, the
matcher line and the drift test.
