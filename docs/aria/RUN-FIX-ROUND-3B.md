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
