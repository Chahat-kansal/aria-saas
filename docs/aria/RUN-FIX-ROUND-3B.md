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
