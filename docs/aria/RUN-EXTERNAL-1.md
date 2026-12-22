# RUN-EXTERNAL-1: every link used outside the dashboard and the till

## SUMMARY (23 Dec 2026)

Branch `external-1`, worktree `/home/claude/wt/ext1`, main merged in three times (till-fix-1, M22, FILES-1, POS gap, phone pass). Not pushed. No DDL needed, no production write, nothing ordered, booked, paid or sent. No AI call added: $0.0000/business/day. The full table is `EXTERNAL-LINKS.md`.

**Three things to know**
1. **Customers could not read an invoice.** The venue, every line and the total were near-white on white. Same fault hid every item name on the kiosk. Fixed on every light page, with a test that stops it coming back.
2. **An online order could be made cheaper than it was**: a line of -1 took money off the card charge. The server now decides every quantity, name, price and fee before an order or a payment exists.
3. **The kiosk still cannot place an order** without a customer's phone sign-in on it. Who may order from a venue's own tablet is your decision.

| Phase | State |
|---|---|
| P0 link list | done, `EXTERNAL-LINKS.md` |
| P1 prove each | done; live read-only at 384px, then this branch with stand-in data. Not opened: `/pos/display` and `/pos/kds` (need a till login) |
| P2 fixes | done per surface, commits below; six things left open, listed in `EXTERNAL-LINKS.md` |

## Commits

`cc977561` bookings · `9ecac9e1` ordering · `cf1f2454` customer pages · `75071043` website chat · `9a0ea9e1` share pictures · `4aa23354` documents · `fdbd5964` in-venue screens · `d11153e6` community · `9927c638` inventory app · `f094907d` all your links · `13d7234f` login link, unsubscribe, parcels, addresses · `31708f88` merge · `4018ab4e` invisible text · `82b39c9c` chat letters · `a98de3f7` photos · `50cf3d49` ten reads that hid a failure

## Merge with till-fix-1

Both changed the order route. Sold out moved inside `verifyOrder`, so it is refused with the same words and the same list of items, before anything is written. "Counted" uses both stock flags. The menu answer carries option groups and `sold_out`. Its test needed one stand-in row (ordering switched on), because the server now checks that.

## Mutation checks (fix removed, test must go red)

Quantity check 3 red · past booking time 1 · invoice column 1 · pickup screen main outlet 1 · delivery line from another order 1 · unsubscribe not saved 1 · link list address 2 · login link 1 · chat website rule 1 · sold out 2 · invoice text colour 1. None stayed green.

## Gates (real exit codes, on the merged tree)

full tsc 0 (queue) · eslint 0 errors · canon rail pass · vitest on the touched folders green, one worker · no full suite and no `next build` on this box (asked for) · `eval:ask` not run: no Ask code changed · the pre-push hook has not run, nothing was pushed.

## Decisions taken

- A closed day in trading hours beats booking hours. Booking times inside an open day still follow the owner's booking hours.
- A price lower than the one shown is passed on; a higher one is refused with the new price.
- The pickup screen shows first names only, for 12 hours.
- Each website chat answers only the site named in its settings, or the business's own website.

## Found, not mine

- `src/lib/track-usage.ts:55`, `src/lib/pos/create-sale.ts` and `src/app/api/pos/kds/*` start database writes that are never sent (`void` on a query).
- `order(..., { referencedTable })` in `lib/inventory/buying.ts:30`, `resolve-cost.ts:148` and `:251`, `replenishment-agent.ts:148` does not sort the rows, so "latest purchase price" may not be the latest.
- `api/invoices/[id]/xero` writes a column that does not exist (`xero_invoice_id`).
