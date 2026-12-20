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
- Gates: tsc 0 · vitest all-clear-verdict 21/21 · eslint 0 errors. Commit (P2) `37ecd6c`.

## P3 — W4 load Fraunces

- CLAUDE.md design system checked: "Fraunces italic for branding/totals" — so the face is meant to show; loading it is the fix.
- `src/app/layout.tsx` — `Fraunces` from `next/font/google`, `style: ['normal','italic']`, `variable: '--font-fraunces'`,
  `display: 'swap'`, on `<body>` beside the other three. Variable font (font-data: weights 100–900 + `variable`), so no weight
  list: every weight in use (400–800) is covered by one file per style.
- next/font serves a generated family name, so a literal `'Fraunces'` never matches it. Codemod (string values on
  `fontFamily` lines only): `Fraunces` → `var(--font-fraunces, Fraunces)`, rest of each stack unchanged. **101 stacks in 45 files.**
  Passes round 7's font-stack rail (var has a fallback; generic family outside the var).
- Not changed, and why: `app/pos/(fullscreen)/terminal/page.tsx:2116` (1 stack, "Floor Plan — Select Table") — CLAUDE.md:
  terminal page edits additive only; a string edit is not additive. HTML strings that open in a new window / PDF / email
  (`dashboard/in-store/page.tsx:133` poster, `lib/aria/thread-export.ts`, `lib/menu/*`) — no `--font-fraunces` there;
  public menu pages already link Fraunces from Google Fonts themselves. `styles/aria-tokens.css` uses
  `var(--font-display, 'Fraunces')` = Cormorant by design.
- Rail: `src/lib/ui/phone-audit-6.test.ts` W4 — layout loads it; no inline `fontFamily` names Fraunces outside the var (terminal exempt).
- Mutation: drop `${fraunces.variable}` from `<body>` → 1 red; put SEO's h1 back to `'Fraunces, serif'` → 1 red. Restored, 2/2.
- Not verified in a browser (no cloud browser by order; build skipped, so the Google font fetch at build time is not exercised here).
- Gates: tsc 0 · vitest phone-audit-6 + font-stack 9/9 · eslint 0 errors (13 pre-existing warnings). Commit (P3) `7631ac9`.

## P4 — W5 Loyalty tabs · W6 floating Preview button · W8 "menu" on a shop

- W5 `app/dashboard/loyalty/page.tsx` — the tab row gets the existing `m-tab-scroll` helper (≤640px: one row that
  scrolls inside itself; the page no longer scrolls sideways).
  Sweep: dashboard files with `setTab(`/`setActiveTab(` and no scroll/wrap helper — 9 (warehouse ×3 parked vertical,
  settings, staff/[id], recipes, bas, gift-cards, Prompt55Extensions). Not touched: no audit row says they overflow
  (most have 2–4 tabs); listed for the next phone pass.
- W6 the general rule, not a per-page nudge: `lib/ui/fab-dodge.ts` + `components/ui/FabDodge.tsx` — a page's own
  floating control marked `m-float-dodge` is probed with the SAME covering test as the 🧠/A buttons and gets
  `data-float-state` from the same `decideFabState` (tucked while it would cover text/a field or while scrolling;
  hidden while a field has focus). `globals.css` (≤640px only): tucked = slides to a 16px tab at the right edge
  (still tappable), hidden = off. Floating controls never count as the content under each other. Opt-in, because
  the wholesale cart bar (`m-bottom-bar`) is meant to sit over content. Website chat's Preview control opts in
  only while the preview is closed (when open, the owner asked to see it). `m-bottom-bar` kept (still lifts the 🧠/A).
  Old assertion in `fab-clearance.test.ts` rewritten to the new className template (comment says why).
- W8 `lib/industry/vertical-copy.ts` + `components/settings/TradingHoursEditor.tsx` — new `tradingHoursShownOn`:
  retail "Shown on your online shop and booking pages", café/restaurant "Shown on your menu and booking pages".
  **The public `/menu/<slug>` URL path is left as is** — changing it breaks printed QR codes and shared links.
  Sweep "your menu" on owner pages: 5. Fixed 1 (surcharge-ban "the table below is your menu as it stands" →
  "shows your prices as they stand", all verticals). Left: recipes ×2, RecipeInsightsTab, CafeSetupModal (café-only
  surfaces), agents "analyse your menu" (the menu-engineering agent's own name/feature).
- Tests: `phone-audit-6.test.ts` W5/W6/W8 (+5). Mutations: drop `m-tab-scroll` → 1 red; FabDodge `covering(FLOAT…)` →
  `covering()` → 1 red; retail copy back to "menu" → 1 red. Restored 8/8; `src/lib/ui` + `src/lib/industry` 387/387.
- Not verified on a phone (no cloud browser by order): the tuck geometry on Website chat at 500px is the founder check.
