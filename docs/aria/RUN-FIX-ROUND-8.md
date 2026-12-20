# RUN — FIX-ROUND-8 (autonomous)

Branch `fix-round-8` from `main` = `bd30dcf`, worktree `/home/claude/wt/round8`. NOT pushed (sprint order).
`npm run build` skipped by sprint order. No DDL, no row writes. No cloud browser.
Input: `/home/claude/reports/Phone audit sixth pass.md` (screens `/home/claude/shots/audit6/`).

## SUMMARY (read this first)

_(written at the end of the run)_

---

## P1 — W1 Shopfront card honest about whether it can connect

- `src/lib/integrations/shopfront-config.ts` (new) — `isShopfrontConfigured()`: boolean from `SHOPFRONT_CLIENT_ID`, never the value.
- `src/app/api/integrations/status/route.ts` — additive `shopfront: { available }` (same precedent as `kounta.kounta_available`).
- `src/app/api/integrations/shopfront/connect/route.ts` — reads the same helper (behaviour unchanged: unset → `?connected=shopfront_setup_needed`).
- `src/lib/integrations/import-status.ts` — `shopfrontAvailable: boolean | null` (null = older server / error body → no claim).
- `src/app/pos/import/page.tsx` — configured → the card exactly as before (RECOMMENDED, one click, Connect →). Not configured →
  "NOT AVAILABLE YET" chip, "Not available yet — use CSV export from Shopfront …", and the button scrolls to Spreadsheet Import.
  Unknown → plain description, no "one click" claim, Connect link kept. Card kept (RULE 0).
- Sweep: consumers of `/api/integrations/status` — 4 (pos/import, dashboard/integrations, system-health, staff/[id]).
  Additive key only. Note: system-health iterates every key, so it now also lists "shopfront · Not connected" (true; it
  already lists `csv` the same way). Card's blue gradient background left as is (not a dashboard file; not in the N20 list).
- Test: `import-status.test.ts` +3 cases drive the REAL route. One old `toEqual` rewritten to the new shape (comment says why).
- Mutation: `isShopfrontConfigured` → `return true` — 2 tests red; restored, 15/15 green.
- Gates: tsc 0 · vitest (integrations) 28/28 · eslint 0 on changed files. Commit `72a62b6`.

## P2 — W2 daily-briefing phone layout · W3 no "well-stocked" with no products

- `src/lib/aria/all-clear-verdict.ts` — `briefingStock(productCount, lowCount, names)` built on the existing
  `stockVerdict` (no fourth helper): low → count + names; healthy → "All items well-stocked"; 0 products →
  "No products in Aria yet, so there is no stock to check — add your products to track stock", tile "—" / "No products yet";
  snapshot without `product_count` (older history/cached rows) → no line, tile "—".
- `src/app/dashboard/daily-briefing/page.tsx` — summary line + Low Stock tile read it (the route already writes
  `product_count` into `data_snapshot`; added to the page's `Snap` type). Layout: root row `m-stack`, main + History
  `m-pad`, header rows `m-wrap` (gap 12) — ≤640px only, desktop unchanged.
- Sibling sweep "well-stocked / all stock levels healthy": 9 hits. Fixed 1 more of the same class:
  `api/aria/weekly-order/route.ts` said "All products appear well-stocked" when Aria sees no products → now
  "No products in Aria yet, so there is nothing to reorder — add your products first." RetailDashboard (already fixed
  in round 3A), training game copy, video prompts, replenishment comment: not claims about a shop's stock.
- Not done: the greeting ("Good morning") uses the browser clock — right on an Australian phone; left as is.
- Mutation: `case 'no-products'` renamed (falls to default) → 1 red; restored 21/21.
