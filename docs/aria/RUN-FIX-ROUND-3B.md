# RUN — FIX-ROUND-3B (crashes + layout + links, phone audit second pass)

Branch `fix-round-3b` off `main` @ `64ab422`. Autonomous (RULE 20). Not pushed (coordinator merges).
Input: `/home/claude/reports/Phone audit second pass.md` (audited build `46ae73c`, which already
contained FIX-MOBILE-2 phase 1 `789be73` — so every "Partly/Still" row below was re-checked
against code that already had that rail).

Gates per phase: `tsc --noEmit` 0 · full `vitest run` green · eslint on changed files ·
canon-rail-guard against `main`. `npm run build` skipped per sprint instruction. Out of scope
here (another agent): wrong statements / Ask Aria quality / insight wording.

## Summary
_(filled in at the end of the run)_

---

## PHASE 1 — /pos/import crash (audit N1, critical)

- **Cause confirmed in code:** `/api/integrations/status` returns `{square, shopify, lightspeed_x, kounta, csv}`;
  `src/app/pos/import/page.tsx` typed and read `status.lightspeed.connected` → `TypeError` on
  every load once the status arrived. An error body (`{error}`) would have crashed the Square/Shopify
  reads the same way.
- **Fix:** new `src/lib/integrations/import-status.ts` → `normalizeImportStatus(raw)` maps the real
  route shape (`lightspeed_x`, store id from `domain_prefix`) to the page's model and tolerates
  missing/malformed bodies as "not connected". Page reads via optional chaining everywhere; counts
  fall back to "—". Route shape **unchanged** (RULE 20 consumer test: installed clients may hold old
  bundles; `/dashboard/integrations` and `/dashboard/system-health` read it).
  Also: Shopify credentials grid `1fr 1fr` → `repeat(auto-fit, minmax(200px,1fr))` so it stacks on a phone.
- **Test:** `src/lib/integrations/import-status.test.ts` (9) drives the REAL route handler with faked
  Supabase reads, asserts the route emits `lightspeed_x` (and that the old read throws `TypeError`),
  and that the normaliser reads it; malformed bodies tolerated.
- **Mutation:** `r.lightspeed_x ?? r.lightspeed` → `r.lightspeed` ⇒ 1 test red ("reads the real route shape"). Restored.
- **Sibling sweep** — consumers of `/api/integrations/status`: 4.
  `pos/import` (fixed) · `dashboard/integrations` (reads `lightspeed_x` correctly, optional chaining — OK) ·
  `dashboard/system-health` (iterates `Object.entries`, guards `if (!i)` — no crash; cosmetic: shows a
  "csv — Not connected" tile, listed not fixed) · `dashboard/staff/[id]` (fetches and discards the
  result — dead call, listed not fixed).
- **Gates:** tsc 0 · vitest 461 files / 3956 tests green · eslint clean.
- **Not verified in a browser** — no session in this environment. Owner check: open `/pos/import` on a
  phone, wait 5 s, page must stay up and show "Not connected" for all three.

## PHASE 2 — POS on a phone (audit rows 20, 21, 31-POS)

- **/pos/products (row 20):** the table was in `m-table-scroll` (scrolls inside its card) — the audit
  still saw Cost → Actions off-screen and a truncated empty-state line. New generic helper
  `m-table-cards` (globals.css, ≤640px): each row becomes a labelled card from `data-label` on every
  `<td>`; header visually hidden except the `m-keep` select-all cell; `colspan` empty/loading rows span
  and wrap. Actions wrap right-aligned. Off-palette blue `#006AFF` → sage `#7FB897` text and forest
  `#2D5240` filled buttons (+ Add Product, Apply, Save, Import, variant save); active filter pill tint sage.
- **🧠 Aria Brain FAB on POS phones (rows 20/21/31):** hidden on POS screens below `sm` (it is the owner
  dashboard widget and had no clear parking spot over the table/grid). Still on desktop/tablet POS and on
  every dashboard page; POS phone menu → Dashboard reaches it. The "A" talk button was already excluded on `/pos`.
- **/pos/terminal (row 21), additive only:** six className tokens added (no markup/logic removed):
  `pos-term-topbar`, `pos-term-actions`, `pos-term-quickrow`, `pos-term-cust`, `pos-term-askfab`,
  `pos-term-scango` (+ `aria-label` on Scan). CSS in `pos-design-system.css` (<640px): register actions
  wrap to their own full-width row (no more clipped "Close reg."), quick-sale row wraps, "+ Cust." input
  88px; "Scan customer cart" and Ask Aria orb lifted above the 64px bottom tab bar (they sat on it) and
  compacted; product grid gets 64px bottom room. Sale path untouched — no handler, state or await changed.
- **Sibling sweep:** POS pages with a `<table>` and no phone handling: **48** (history, sessions, customers,
  suppliers, transfers, close, stocktake, …). Fixed generically: on phones `.pos-shell` tables not already
  in `m-table-scroll`/`m-table-cards` become their own horizontal scroll box. 8 pages already had handling.
- **Test:** `src/app/pos/products/mobile-cards.test.ts` (3) — every header has a matching `data-label` in
  order; wrapper opts in; helper lives in the phone media block.
  **Mutation:** removed `data-label="Cost"` ⇒ 1 red. Restored.
- **Gates:** tsc 0 · vitest 462 files / 3959 green · eslint 0 errors (2 pre-existing `<img>` warnings).
- **Not verified in a rendered browser** (no session here). Owner check at 390–500px: /pos/products
  (cards, no sideways scroll), /pos/terminal (Close reg. fully visible on row 2, + Cust. readable,
  bottom tabs uncovered).
