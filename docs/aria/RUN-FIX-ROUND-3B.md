# RUN — FIX-ROUND-3B (crashes + layout + links, phone audit second pass)

Branch `fix-round-3b` off `main` @ `64ab422`. Autonomous (RULE 20). Not pushed (coordinator merges).
Input: `/home/claude/reports/Phone audit second pass.md` (audited build `46ae73c`, which already
contained FIX-MOBILE-2 phase 1 `789be73` — so every "Partly/Still" row below was re-checked
against code that already had that rail).

Gates per phase: `tsc --noEmit` 0 · full `vitest run` green · eslint on changed files ·
canon-rail-guard against `main`. `npm run build` skipped per sprint instruction. Out of scope
here (another agent): wrong statements / Ask Aria quality / insight wording.

## Summary

**7 phases, 7 commits, 0 parked phases** (some single rows parked, below). Branch `fix-round-3b`, not pushed.
Every phase: tsc 0 · full vitest green (final 468 files / 3982 tests) · eslint 0 errors · canon-rail pass.
`npm run build` skipped per sprint instruction. **Nothing here was checked in a rendered browser** — every
fix is proven by tests + mutation checks at the source/CSS level; the owner checks are listed per phase.

**The three things to know**
1. **/pos/import no longer crashes** (critical N1). It read `status.lightspeed` but the route sends `lightspeed_x`; the page
   now normalises the real shape and a test drives the real route handler. Ask Aria's "Connect Square, Shopify or Lightspeed"
   step lands on a working page.
2. **Phones: a reusable rail, not one-off patches.** `m-table-cards` (records tables become labelled cards — POS products,
   audit log), `m-bottom-bar` (floating 🧠/A lift above a page's bottom control — Website chat Preview, wholesale cart),
   `m-fab-clear`, `m-example-ph`, `AuDateInput` (dd/mm/yyyy on any browser). The terminal got additive class hooks only;
   48 other POS tables now scroll inside their own box instead of off the page; 🧠 is hidden on POS phone screens.
3. **Parked, needs a decision:** in-store kiosk URL shows the business UUID (session/cookie keyed on the id → authorisation,
   RULE 20 PARK); Delivery ↔ Parcel shared insight key (insight wording → other agent); Audit-checks Aria card (new LLM call).

### Audit row → status

| row | item | status | phase / commit |
|---|---|---|---|
| N1 | /pos/import crash | **fixed** | P1 |
| 20 | POS products table cut off; blue buttons; 🧠 over table | **fixed** | P2 |
| 21 | Terminal: Close reg. / + Cust. clipped; Scan + orb over bottom | **fixed** (additive) | P2 |
| 31 | Floating 🧠/A cover controls (Website chat, POS products, Scheduled reports) | **fixed** | P2, P3 |
| 23 | Audit-log raw table off-screen; "Check this" wraps | **fixed** | P3 |
| 59 | Website chat: buttons cover "Preview widget" | **fixed** | P3 |
| 51 | Online ordering "Share your menu link" with no link | **fixed** (slug URL) | P4 |
| 53 | Invoices heading low contrast | **fixed** | P5 |
| 60 | Settings › business white address box, invisible link | **fixed** (booking slug on retail not touched — product decision) | P5 |
| 36 | Community lower-case headings | **fixed** · "Engagement 0%" with 0 followers **parked** (figure honesty → other agent) | P5 |
| 44 | Studio marketing hero fills first screen | **fixed** (phone compaction) | P5 |
| 55 | SEO "yourcafe" placeholder looks like data | **fixed** · N12 wrong pointer = wording, other agent | P5 |
| 50 | Audit checks: low contrast, fonts, no Aria card | contrast + primary action + stacking **fixed** · fonts **not done** (no target) · Aria card **parked** | P5 |
| 66 | mm/dd/yyyy date pickers | **fixed** on Finance + audit log; 68 other date inputs listed | P6 |
| 3 | Finance date pickers mm/dd/yyyy | **fixed** (via row 66) | P6 |
| N16 | "Aria:No…" missing space | **fixed** | P7 |
| 30 | Profile "Sign out everywhere…" clipped | **fixed** (layout part; console errors not checkable here) | P7 |
| 35 | In-store kiosk URL exposes UUID | **parked** (session/auth keyed on id) | — |
| 6 / 48 / N11 | Delivery "Take action" → parcel; Parcel "Ask more" topic | **parked** (shared insight key — insight domain) | — |
| N17 | Ask Aria floating pill overlaps header | **not done** — Ask Aria surface belongs to the other agent this round | — |
| N18 | Two-tone background band at ~780px (xero, marketing, competitors) | **not done** — cannot locate without a rendered page; listed | — |
| N20 | Off-palette buttons (orders, competitors, reviews, pos/import, pos home) | **partly** — POS products done (P2); others listed | — |
| 15 | Winback composer placeholder clipped | **not done** (cosmetic; listed) | — |
| 27 | Staff: stray divider, free-text clock-in, ISO range | **not done** (clock-in is behaviour; listed) | — |
| 52 | Inventory opens on Valuation tab | **not done** (behaviour/default-tab choice; listed) | — |
| others | wording / Ask / invented-figure rows (N2–N9, N12–N15, 34, 38, 45, 46, 16, 19, 25, 61, 64, N10) | **out of this slice** (other agent: wrong statements / Ask quality) | — |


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

## PHASE 3 — floating buttons vs bottom controls; audit-log table (rows 23, 31, 59)

- **General mechanism (globals.css, ≤640px):** a page marks a fixed bottom control with `m-bottom-bar`;
  `body:has(.m-bottom-bar)` lifts the Talk "A" button to 76px and the 🧠 to 128px (+ safe area), moves the
  brain drawer up to match, and grows the scrolling main area's bottom room to 180px. `m-fab-clear` adds
  96px room under any element. Desktop untouched.
- **Applied:** Website chat "Preview widget" (row 59) · Wholesale new-order mobile cart button (same
  overlap class, found by the sweep) · Scheduled reports empty state (row 31, `m-fab-clear`).
- **Audit log (row 23):** raw-records table → `m-table-cards` with `data-label` per cell (one card per
  record, nothing off the right edge); "Check this" and action pills `whitespace-nowrap` (they wrapped
  mid-word); filter row wraps.
- **Sibling sweep:** fixed bottom elements on owner pages: 12. Persistent controls tagged: 2 (website-chat,
  wholesale cart). The other 10 are transient toasts (intelligence, slow-day, roster, payroll, integrations,
  profit-leaks, daily-briefing ×2, ApiErrorToaster) and ask-aria/classic's decorative avatar — left alone.
  Tables still on scroll-in-box `m-table-scroll` only: 28 dashboard pages — not flagged by the audit; listed,
  not converted (each needs per-cell labels).
- **Test:** `src/lib/ui/fab-clearance.test.ts` (4) — numeric clearance from the phone CSS (Talk ≥ preview top + 8,
  🧠 ≥ Talk + 44 + 4), Website chat marked, audit-log labels match headers in order.
  **Mutations (3, all red then restored):** removed the lift rule ⇒ 1 red; dropped `m-bottom-bar` from website-chat ⇒ 1 red;
  removed `data-label="IP Address"` ⇒ 1 red.
- **Gates:** tsc 0 · vitest 463 / 3963 green · eslint 0 problems.
- **Not rendered in a browser.** Owner check at 500px: Website chat → "Preview widget" fully tappable with 🧠/A above it.

## PHASE 4 — Online ordering: a real link to share (row 51)

- **Was:** the Queue tab said "Share your menu link to start receiving orders" with no link on the tab; the only
  link lived on Settings (and only when an outlet row exists), built as `/menu/<business uuid>`.
- **Now:** `src/lib/ui/public-menu-url.ts` → `publicMenuUrl(origin, slug, id)`: canonical `/menu/<slug>` (the route
  every other link uses — CX hub, tracking SMS, `/pos/menu`, `get-business-context.menu_url`), id fallback (the
  route's `resolveBusinessId` accepts a UUID), `null` instead of a dead link. Queue empty state shows the link,
  Copy (with "✓ Copied"), and "QR code & settings". Settings QR/preview/copy now use the slug URL too. Slug taken
  from `useBusiness()` only when its id matches the page's business. Sentence wording untouched (wording is the other agent's).
- **Test:** `src/lib/ui/public-menu-url.test.ts` (3). **Mutation:** prefer id over slug ⇒ 1 red. Restored.
- **Sweep:** other id-based `/menu/` link builders: **0**.
- **PARKED (row 35):** `/dashboard/in-store` kiosk URL exposes the business UUID. The kiosk route
  `/in-store/[business_id]` keys its session cookie and `/api/public/instore/*` calls on the raw id
  (`hasValidKioskSession(biz)`, `/api/public/instore/session?biz=`), so a slug URL changes session/auth handling —
  RULE 20 PARK (authorisation). Needs: resolve slug→id at the route edge before the session check.
- **PARKED (row 6/48, N11):** Delivery's "Take action →" goes to parcel tracking because Delivery and Parcel tracking
  share the `delivery` insight key in `/api/aria/page-insight`. Fix = a separate `parcel-tracking` insight key, i.e.
  insight generation/wording — the other agent's domain per this sprint's split.
- **Gates:** tsc 0 · vitest 464 / 3966 · eslint 0 errors (1 pre-existing `<img>` warning).

## PHASE 5 — visual rows: Invoices, Settings address, Community, Studio, SEO, Audit checks

| row | fix |
|---|---|
| 53 Invoices heading | 12 text uses of forest `#2D5240` on the dark surface (h1 "Invoices", "New Invoice", section heads, totals, modal titles) → `var(--text-primary)`; "View Invoice PDF" link → sage. Button backgrounds untouched. |
| 60 Settings › white address box | `AddressAutocomplete` gains optional `tone: 'light' \| 'dark'` (default light → onboarding unchanged). Settings › Customer hub links passes `tone="dark"`: dark input, light text, sage "Enter manually" / "enter it manually" links. Suggestion list unchanged (dark text on white, readable). |
| 36 Community lower-case headings | "community stats / follower growth / top posts this week / best times to post" → sentence case (the uppercase-transformed labels were already fine). |
| 44 Studio hero | phone-only (≤640) compaction via class hooks + the page's own CSS string: hero padding 52/40 → 18/16, h1 50 → 26px, sub 13px, mode tiles become one wrapped line of chips (second line hidden), tab row scrolls (`m-tab-scroll`). Nothing removed; desktop unchanged. |
| 55 SEO "yourcafe" placeholder | placeholder → "e.g. https://www.yourbusiness.com.au", new global `m-example-ph` (faint italic, same as Settings), input/button row wraps on a phone. |
| 50 Audit checks | secondary text 40%/20% white → 62%/45%; "+ Do Audit" is now a filled forest primary when not active; history/detail grid stacks on a phone (`m-stack`) with the detail pane first (`m-order-first`). |

- **Tests:** `src/components/AddressAutocomplete.tone.test.ts` (3) and `src/lib/ui/phone-audit-3b.test.ts` (4) —
  source-level (this repo's vitest cannot import `.tsx`: tsconfig `jsx: preserve`; an attempted SSR render
  failed to parse, recorded).
  **Mutations (4, each 1 red then restored):** removed `tone="dark"` in Settings; Invoices h1 back to `C.dark`;
  "community stats" lower-cased; `m-example-ph` dropped from the SEO input.
- **Sweep:** `yourcafe` placeholders: 2 → SEO fixed; `components/ask-aria-ax/rooms/MadeForYouRoom.tsx`
  ("you@yourcafe.com.au") is Ask Aria — the other agent's surface, listed.
- **PARKED:** Audit checks "no Aria card" (row 50) — adding `<AriaSays page="audit-checks">` adds an LLM insight
  (RULE 11 cost line + insight wording = the other agent's domain). Audit checks "fonts" — no defined target in the
  report; not guessed. Community "Engagement 0% with 0 followers" (row 36) — a figure-honesty fix in the analytics
  route, wrong-statement domain.
- **Gates:** tsc 0 · vitest 466 / 3973 · eslint 0 errors (7 pre-existing warnings, identical count on base).

## PHASE 6 — dd/mm/yyyy date pickers (row 66)

- **Why native inputs can't just be "set to AU":** `<input type="date">` draws its value in the browser's own
  locale (the audit browser was US). The value is always ISO `yyyy-mm-dd`, which every route expects — so the
  value is kept and only the display changes.
- **Helper (sweep first, RULE 16 #4):** `src/lib/date-au.ts` (the canonical AU date module) had no ymd → dd/mm/yyyy
  formatter; `formatAuDate()` added there — pure string work (no `new Date(ymd)`, which shifts a day west of UTC).
- **Component:** `src/components/ui/AuDateInput.tsx` — visible box shows `dd/mm/yyyy` (or a faint italic
  "dd/mm/yyyy" hint) with a calendar icon; the real native date input sits on top, transparent, so a tap opens the
  phone's own calendar; desktop Chrome opens it from anywhere via `showPicker()`; focus ring on the box
  (`.au-date:focus-within`). Value/onChange unchanged.
- **Applied where the audit saw it:** Finance P&L From/To (row 3/66) · Audit log raw-records date filter (row 23/66).
  Root `<html lang>` `en` → `en-AU` (Firefox formats date inputs by page language; screen readers/hyphenation).
- **Sweep:** other native date inputs: **68** across dashboard/POS/staff — listed, not converted (each is a
  one-line swap to `<AuDateInput>`; done here only where the audit observed the problem, to keep the diff reviewable).
- **Tests:** `src/lib/date-au.format.test.ts` (3) and `src/lib/ui/au-date-input.test.ts` (4).
  **Mutations:** US order in `formatAuDate` ⇒ 1 red (01/01 is order-symmetric, so only the first case catches it);
  raw date input back on Finance ⇒ 1 red; component showing the raw value ⇒ 1 red. All restored.
- **Gates:** tsc 0 · vitest 468 / 3980 · eslint clean.
- **Not rendered in a browser.** Owner check: Finance on a phone → From/To read like "01/12/2026"; tapping opens the calendar.

## PHASE 7 — two small layout rows found while mapping the report (N16, 30)

- **N16** insight strip "Aria:No reorder alerts…": a real `{' '}` after the label (was margin only — no space in the text).
  Sweep: other `Aria:</span>` labels without a space: 0.
- **Row 30** profile "Sign out everywhere…" clipped at the right edge: the sign-out group gets `min-w-0 max-w-full`
  and the confirm row wraps. (Class-only; the two sign-out actions and their confirm step are unchanged.)
- **Tests:** 2 added to `src/lib/ui/phone-audit-3b.test.ts`. **Mutations:** each reverted ⇒ 1 red; restored.
- **Gates:** tsc 0 · vitest 468 / 3982 · eslint clean.
