# RUN-FIX-MOBILE-2 — phone layout, links and loaders (autonomous)

Branch `fix-mobile-2` off `main` @ `00d978a`, worktree `/home/claude/wt/fix-mobile`. Input: `Phone audit of every page.md`
(20 Dec 2026, 500×900, production). Slice: **LAYOUT, LINKS, LOADERS**. A sibling agent owns wrong statements / false states on
the same pages (BAS, cash flow, finance, dashboard cards, AriaSays wording, "all clear" empty states) — this run kept to
layout/CSS, links and loaders and lists every overlap below.

Not pushed (instruction). `npm run build` skipped (instruction). No DDL. Gates per phase: `tsc --noEmit` (6 GB heap — 4 GB
OOM-aborts on this tree), eslint on changed files, full `vitest run`, canon rail guard.

<!-- SUMMARY is written at the end of the run, below this line. -->

## Phase log

### PHASE 1 — phone layout rail + the two floating buttons
- **Files:** `src/app/globals.css` (+≈55, one `@media (max-width: 640px)` block — desktop untouched), `src/components/AriaFloatingButton.tsx` (+2, class `aria-fab-talk`), `src/components/aria/AriaBrainPanel.tsx` (+4, classes `aria-fab-brain` / `aria-brain-drawer`, `aria-label`), `src/lib/ui/mobile-rail.test.ts` (new).
- **What changed on a phone:** "A" (Talk to Aria) shrinks to 44 px at bottom-right 12 px; 🧠 shrinks to 40 px and stacks above it at 64 px (was 180 px up, over page buttons); the brain drawer goes full-width inside 12 px gutters; the dashboard's scrolling `<main>` gets 120 px bottom room so the last card/button can always be scrolled clear of both buttons. Opt-in helpers for later phases: `m-stat-row` (2-col stat cards), `m-tab-scroll` (tab bar scrolls inside itself), `m-stack` (side-by-side panes stack), `m-table-scroll` (+ `min-width:640px` table), `m-wrap`, `m-full`, `m-auto-height`, `m-pad`, `m-order-first`, `m-canvas`.
- **Decision:** a first draft also put `overflow-x:hidden` on the dashboard `<main>`; removed before commit — hiding sideways overflow makes cut-off content unreachable (RULE 0). Each page is fixed instead.
- **Sweep:** `position: 'fixed'` + bottom/right floating launchers in components → 2 (these two). Others found (`ApiErrorToaster`, `InstallPrompt`, `SpotlightTour`) are transient toasts/overlays, not permanent — untouched.
- **Mutation:** removed `className="aria-fab-talk"` → 1 of 12 rail tests red.

### PHASE 2 — dead links
- **Files:** `components/dashboard/Sidebar.tsx` (slow-day href), `app/dashboard/churn/page.tsx` (`id="slow-day"`), `app/dashboard/marketplace/page.tsx` (`?tab=` via `useSearchParams`), `app/dashboard/integrations/page.tsx` (`id="bank"`, `href="#"`→no href + `aria-disabled` + title on Shopify / Lightspeed / Xero, heading "Integrations · Migration Hub"), `components/dashboard/DashboardShell.tsx` (scroll to `#hash` once content renders), `components/dashboard/AriaSays.tsx` + `components/aria/AriaAwarenessBar.tsx` (self-link → "Ask Aria what to do →"), `app/dashboard/staff/page.tsx` (`?tab=`; also phone classes `m-pad`, `m-tab-scroll` on its tab row), `app/dashboard/inventory/page.tsx` (`?tab=`; also `m-stat-row`, `m-tab-scroll`). New: `lib/ui/query-tab.ts`, `lib/ui/hash-scroll.ts`, `lib/ui/insight-link.ts` + tests.
- **Slow day filler:** a dedicated `/dashboard/slow-day` page already exists and is where `page-insight`'s slow-day card links — the sidebar now goes there. `id="slow-day"` was also added on Churn's slow-day section so old `churn#slow-day` bookmarks land.
- **`#bank`:** the bank (Basiq) section exists on Integrations; it just had no id. Anchors failed anyway because dashboard content renders after the business loads — the shell now retries for ~3 s until the target exists.
- **Shopify / Lightspeed `href="#"`:** these were *disabled-until-typed* buttons, not missing integrations — the real destination (`/api/integrations/<x>/connect?…`) appears once a store URL/prefix is entered. `#` replaced with no href + `aria-disabled` + a title saying what to enter. Kounta's "Coming soon" stays (it is an honest pending-certification state, already explained in its card).
- **"Take action →":** `page-insight` returns the page's own URL for most pages. The client now compares the link with the current path: a different page → unchanged; the same page → the button becomes "Ask Aria what to do →" (opens Ask Aria with the insight as the question; the owner's click sends it). The API's `link` values were not changed (route + cached-client rule).
- **Sweep:** dashboard links carrying `?tab=` or `#`: 6 hits. `marketplace?tab=enquiries` fixed; `staff?tab=performance` (from profit-leaks + intelligence) fixed — was dead too, not in the audit; `integrations#bank` fixed; `churn#slow-day` fixed; `warehouse?tab=expiry` ×2 **left** (warehouse is parked scope). "Take action" literals elsewhere: 2 (DailyBriefingModal label, intelligence section title) — not links to self.
- **Decision (code over report):** Inventory opening on *Valuation* is deliberate (`INV-NAV-FIX` comment). Default kept; `?tab=overview` now works.
- **Mutation:** query-tab → 2 red; hash-scroll (no retry) → 1 red; insight-link (always keep link) → 2 red.
- **Not done:** Ask Aria ignores `?topic=` entirely (so every "Ask more" opens a blank Ask Aria; the parcel page's `topic=delivery` is a label only). Fixing it is in AskAriaTransition, which the sibling agent is editing — listed for them.
