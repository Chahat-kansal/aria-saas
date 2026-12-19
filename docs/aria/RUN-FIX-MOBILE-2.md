# RUN-FIX-MOBILE-2 — phone layout, links and loaders (autonomous)

Branch `fix-mobile-2` off `main` @ `00d978a`, worktree `/home/claude/wt/fix-mobile`. Input: `Phone audit of every page.md`
(20 Dec 2026, 500×900, production). Slice: **LAYOUT, LINKS, LOADERS**. A sibling agent owns wrong statements / false states on
the same pages (BAS, cash flow, finance, dashboard cards, AriaSays wording, "all clear" empty states) — this run kept to
layout/CSS, links and loaders and lists every overlap below.

Not pushed (instruction). `npm run build` skipped (instruction). No DDL. Gates per phase: `tsc --noEmit` (6 GB heap — 4 GB
OOM-aborts on this tree), eslint on changed files, full `vitest run`, canon rail guard.

<!-- SUMMARY is written at the end of the run, below this line. -->

## SUMMARY (read this first)

**5 phases done, 0 parked as phases** (items inside phases parked — table below). Commits on `fix-mobile-2`, not pushed:
`789be73` rail + floating buttons · `8d24125` links · `511f346` loaders · `2cd9dfd` POS · phase 5 (this commit) layouts.
Gates on the final tree: tsc 0 · eslint 0 errors on changed files · vitest 414 files / 3,445 tests green · canon rail guard pass (`--base=00d978a`).
Build skipped by instruction; pre-push hook did not run (no push).

**The three things to know**
1. **Nothing here was checked in a real phone browser.** Logic changes (tab parsing, anchor scrolling, self-link detection, the
   loader, the AI-usage axis, the staff route) are unit-tested with mutation checks. Every layout change is CSS behind
   `@media (max-width: 640px)` and has only been checked by reading the code. A 500 px pass over the 11 broken pages is the
   one remaining proof step.
2. **"Take action →" no longer loops to the same page** — when the insight's link is the page you are on, it becomes "Ask
   Aria what to do →" and opens Ask Aria with that insight as the question (one Ask Aria call per click, the owner's choice).
   The insight API itself still returns self-links for most pages; giving each page a real destination is a content decision.
3. **Parked, needs a decision:** duplicate POS nav entries (removal), terminal "+ Cust." / yellow scan button (terminal is
   additive-only), duplicate Social tab bars (removal), Profile's light theme and its two red Sign-out buttons (account-security
   UX), `A$` printed on USD cents in AI usage (money wording), Ask Aria ignoring `?topic=` (sibling agent's file).

### Audit row → outcome (this slice)

| Audit row | Outcome |
|---|---|
| Global: 🧠 and "A" floating buttons cover content | **Fixed** P1 — smaller, stacked, main area gets bottom room; on POS the 🧠 parks mid-right |
| /dashboard/reels — 3-column studio off-screen | **Fixed** P5 — stacks and scrolls |
| /dashboard/price-tickets — 3-pane designer, sideways scroll | **Fixed** P5 — toolbar wraps, panes stack, canvas first. "Empty white colour box" is the colour input showing the white canvas colour — not a bug |
| /dashboard/inbox — light theme, detail pane off-screen | **Fixed** P5 — dark palette, list above detail, scroll to detail |
| /dashboard/weekly-reports — empty right half, `<main>` in `<main>` | **Fixed** P5. "Weekly target 0 vs blank" → sibling (false state) |
| /pos/products + every /pos page — no navigation on a phone | **Fixed** P4 — phone top bar + labelled sidebar; table scrolls; search readable. Duplicate nav entries **PARKED** (removal). Blue button = POS token, not changed |
| /pos/terminal — banner covers header | **Fixed** P4 (one additive class). "+ Cus" clip, yellow scan button **PARKED** (terminal additive-only) |
| winback — stat cards overflow, composer clipped, columns squashed | **Fixed** P5. "All customers visited…" → sibling |
| reviews — 5 stat cards overflow | **Fixed** P5. "Response rate 0%" → sibling |
| agents — tab bar off-screen, sideways scroll | **Fixed** P5. Console errors: text was withheld in the audit; not reproducible here — unverified |
| intelligence — filter tabs cut off | **Fixed** P5 (tabs scroll in place, stats 2-up, detail stacks). "All clear"/"0%" → sibling |
| inventory — tab row scrolls sideways; opens on Valuation | **Fixed** P2/P5 (tabs scroll, stats 2-up, `?tab=` works). Valuation default is deliberate (INV-NAV-FIX) — kept. "A$0" → sibling |
| wholesale — stat cards crushed, search drops a line | **Fixed** P5 (2-up). Search on its own line on a phone is acceptable — unchanged |
| settings/audit-log — table overflows | **Fixed** P5 (scrolls in card). MARA subtitle → sibling |
| reorder — holiday chips overflow ("Boxing Da…") | **Already OK** — the chip row is `overflow-x-auto`; chips are cut at the edge of a scroll strip. No change. False "sufficient stock" → sibling |
| in-store — columns squeezed | **Fixed** P5. "Missed demand A$0", kiosk URL → sibling / not layout |
| delivery — heading and tabs share a cramped row | **Fixed** P5 |
| staff — tab row wraps with stray divider; Auto-schedule under 🧠 | **Fixed** P1/P5. Labour ratio, free-text clock-in → sibling / not layout |
| custom-features — example text cut | **Fixed** P5 (textarea full width). Café wording → sibling |
| social — two stacked tab bars, "Loading posts…" twice | **PARKED** (removing a duplicate tab bar is a removal) |
| profile — page wider than screen, light theme, two Sign-out buttons | **PARKED** (account/security surface; the "dark strip" looks like the scrollbar — unverified) |
| Marketplace enquiries ignores `?tab=` | **Fixed** P2 |
| Slow day filler `#slow-day` missing | **Fixed** P2 (→ /dashboard/slow-day; anchor also added) |
| integrations `#bank` missing; Shopify/Lightspeed `href="#"`; heading "Migration Hub" vs "Integrations" | **Fixed** P2. Kounta "Coming soon" kept — honest pending-certification state |
| Every "Take action →" links to the same page | **Fixed** P2 (client-side). Parcel "Ask more → topic=delivery": Ask Aria ignores `topic` → sibling's file |
| AI usage ~25 s, empty chart despite spend | **Fixed** P3 (timeout+error, cents axis, text fallback). 25 s cause not reproduced; bar invisibility cause not proven |
| Inventory Team stuck "Loading…", swallowed errors | **Fixed** P3 (+ route error check) |
| settings/reports scheduled list stuck "Loading…" | **Fixed** P3 (loader only; cron label → sibling) |
| bundles "Pending approval (0)" before load | **Fixed** P3 |
| profile/devices "Nothing to show yet" flash | **Fixed** P3 |
| community/profile, marketer, ad-network, shift-reports slow loaders | **Not done** — not swallowing in the audited way; listed for a loader sweep |
| Browser tab title identical on every page; "Share" vs "Sharing" | **Not done** — naming/wording, not layout |
| website-chat "no `<main>` landmark" | **Not reproduced** — dashboard pages render inside the shell's `<main id="main-content">` |
| Critical rows (BAS, cash flow, finance, Ask Aria greeting), false "all clear" rows, dashboard widgets, settings placeholders | **Sibling agent's slice** — untouched here |

### Discoveries for later sprints
- `aria_ai_calls` carries **four identical indexes** on `(business_id, created_at DESC)` (`aria_ai_calls_by_business`, `idx_aria_ai_calls_business_date`, `idx_aria_ai_calls_business_created`, `idx_aria_ai_calls_biz_created`) — write amplification on the hottest log table. DDL → founder.
- `insightAction()` (lib/ui/insight-link.ts) is now the one place that decides an insight's action link; the AriaSays "never finishes" bug (sibling's) sits right next to it.
- `loadJson()` (lib/ui/load-json.ts) is the client loader to migrate other `fetch().then(r=>r.json()).catch(()=>({}))` pages onto — the pattern is widespread.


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

### PHASE 3 — slow / stuck loaders (RULE 7)
- **Files:** `app/api/pos/staff/route.ts` (GET now checks the `pos_staff` read error → 500; was 200 `{ staff: [] }`), `app/dashboard/staff/inventory-team/page.tsx` (empty `catch` removed; error + Retry), `app/dashboard/settings/ai-usage/page.tsx` (error + Retry; cents-precision y-axis; sage fill, no bar animation; spend-by-day line under the chart; phone padding), `app/dashboard/settings/reports/page.tsx` (scheduled-reports list: failed read was shown as "No scheduled reports yet"; now error + Retry), `app/profile/devices/page.tsx` ("Nothing to show yet." no longer flashes before the first load), `app/dashboard/bundles/page.tsx` (no "(0)" before load; card grid `minmax(min(320px,100%),1fr)`). New: `lib/ui/load-json.ts` (one client loader: timeout, non-OK = error, `{error}` = error), `lib/ui/usage-chart.ts`, tests incl. `app/api/pos/staff/route.get-error.test.ts`.
- **Live data read (read-only SQL):** "My Business" has 43 priced `aria_ai_calls` in 30 days = 58 c, matching the A$0.58 card; daily max 46 c (19 Dec UTC). So the empty chart was not missing data. The y-axis formatter printed whole dollars (`$0` ×4, `$1`) — fixed and tested. Why the bars themselves were invisible is **not proven**; two candidate causes removed (CSS-var fill on an SVG attribute, entry animation) and the numbers are now also printed as text so the spend is readable either way.
- **~25 s AI-usage load:** not reproduced. `aria_ai_calls` is indexed on `(business_id, created_at)` (four identical indexes — see discoveries); the route reads ~132 rows. Likely a cold start. The page can no longer hang: 45 s timeout then a visible error (deliberately longer than the 25 s seen, so a slow success is not turned into a failure). Default `loadJson` timeout 30 s.
- **Consumer test for the route change:** `/api/pos/staff` GET has one consumer (inventory-team page). A stale cached bundle receiving the new 500 reads `j.staff ?? []` → the same empty list it showed before. Proceeds.
- **Sweep:** same swallow pattern in the audited loaders: 3 fixed (inventory-team, ai-usage, settings/reports). Not touched (not in the audit, other domains): community/profile, community/marketer, ad-network, social "Loading posts…" ×2, shift-reports — listed for a follow-up loader sweep.
- **Mutation:** route without the error check → 1 red; `usage-chart` back to `toFixed(0)` → 2 red; `loadJson` without the `!r.ok` branch → **first attempt did not go red** (the `{error}`-body check masked it); added a "502 with no error text" test → 1 red. Recorded as required.
- **Money label noticed, not changed:** `/api/dashboard/ai-usage` sums `cost_usd_cents` (USD) and the page prints `A$`. Currency wording → sibling agent / PARK.

### PHASE 4 — POS on a phone (navigation, terminal banner, products table)
- **Files:** `components/pos/POSShell.tsx` (phone-only top bar on every /pos page except the terminal: ☰ opens the existing POS sidebar overlay, business name, "Register", "Dashboard"), `components/pos/POSSidebar.tsx` (the desktop icon-only rail preference is not restored below 768 px, so the phone overlay shows labels), `styles/pos-design-system.css` (`.pos-mobile-topbar` ≤767 px; `.pos-mobile-banner`; 🧠 parked mid-right on POS phones), `app/pos/(fullscreen)/terminal/page.tsx` (**one additive class token** `pos-mobile-banner` on the banner div — nothing else), `app/pos/products/page.tsx` (header buttons wrap, search full-width and surface-coloured, table scrolls inside its card).
- **Sale path:** untouched. The terminal diff is 1 line, a className token; no handler, state or network call changed.
- **Terminal banner:** was `position:fixed` over the header (hiding Refund / Owner / Close reg.). The class makes it `position:relative` so it sits above the header and pushes it down; background deep forest `#2D5240` so the white title reads (was white on sage `--violet`). "Stay" still dismisses it.
- **Search box:** was `#FFFFFF` with `var(--text-primary)` text — light-on-white in the dark theme. Now `var(--bg-input, var(--bg-surface))` on that one input.
- **Sweep:** POS pages lacking any phone navigation: all non-terminal /pos pages share POSShell → fixed in one place. `+ Add Product` blue (`#006AFF`) is the POS light-theme `--violet` token — design decision, not changed.
- **Not done / PARKED:** duplicate POS nav entries (`/pos/settings/roles`, `/pos/price-sets`, `/pos/promotions` each appear in two sections of `components/pos/sidebar-nav.ts`) — removing a nav entry is a removal (RULE 0); needs a decision on which section keeps each. Terminal "+ Cust." clipping and the yellow "Scan customer cart" button over the bottom bar — terminal edits are additive-only and both need real layout changes; PARKED for a supervised terminal pass.
- **Mutation:** CSS/markup only; no logic to mutate. Proof is by inspection — **not exercised in a browser in this run** (no session here).

### PHASE 5 — desktop layouts crushed into a phone
- **Files:** `app/dashboard/reels/page.tsx` (studio: header wraps, tabs scroll, the 3 panels stack and the page scrolls instead of a fixed 100vh box), `components/tickets/PriceTicketApp.tsx` (toolbar wraps; Design / Print / Batches panes stack with the canvas first in its own scroll box), `app/dashboard/inbox/page.tsx` (dark palette instead of the light #fafafa/#fff theme; list above detail; tapping an item scrolls the detail into view), `app/dashboard/weekly-reports/page.tsx` (list above report; nested `<main>` → `<section aria-label>`; 4-up stats → 2-up), `app/dashboard/winback/page.tsx` (stat row 2-up, tabs scroll, composer and Lapsed/History stack), `reviews` (5 stat cards 2-up), `agents` (tab bar scrolls; 6 stat rows 2-up; 3 two-column blocks stack; phone padding), `intelligence` (filter tabs scroll without a visible bar; stat row 2-up; detail panel stacks full-width), `wholesale` (stat cards 2-up), `in-store` (settings/QR columns stack), `delivery` (heading/tabs wrap, tabs scroll, form grid stacks), `settings/audit-log` (records table scrolls in its card), `custom-features` (textarea above the button).
- **Every change is a `className` from the Phase 1 rail** (only active ≤640 px) except the inbox palette constants, the inbox scroll-into-view and the `<main>`→`<section>` swap. Desktop rendering is unchanged.
- **Inbox palette:** the old constants are kept in a comment in the file. Accent changes from lime `#d9f54e` to forest `#2D5240` because the ink is now light; every role (border, accent, soft text, live dot) is preserved.
- **Sweep:** `gridTemplateColumns: 'repeat(3..5, …)'` / fixed-px multi-pane grids on the audited pages: 27 hits, 27 given a phone class. Same pattern on pages *not* in the audit (social ×6, staff week grid, locations/competitors/share/training `minmax(320px)`) — left, listed here. The staff 7-day week grid was tried with `m-tab-scroll` and reverted (cards would shrink to content width); it fits at 500 px per the audit screenshot.
- **Mutation:** CSS/markup only; the rail test (Phase 1) guards the classes. Not verified in a browser in this run.
- **Overlap with the sibling (wrong statements) agent:** same files, different lines — `winback` (they may change "All customers visited within 60 days"), `intelligence` ("All clear", "0%"), `reviews` ("Response rate 0%"), `in-store` ("Missed demand A$0"), `settings/reports` (cron label, l.≈143; this run changed only the list loader), `settings/audit-log` (MARA subtitle, l.≈136; this run changed only the table wrapper), `staff` ("Labour ratio 0.0%"), `inventory` ("Inventory value A$0"). Expect trivial merge context, no semantic conflict.
