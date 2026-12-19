# RUN-FIX-SWEEP-B — follow-up sweep after FIX-MOBILE-2 / FIX-HONESTY-1

_Summary is written at the end of the run (top of file)._

Branch `fix-sweep-b` from `main` @ `8459a98`, worktree `/home/claude/wt/sweep-b`. **Not pushed** (coordinator merges).
Inputs: `docs/aria/RUN-FIX-MOBILE-2.md` and `docs/aria/RUN-FIX-HONESTY-1.md` (their "listed for a later sweep" / parked
rows), `/home/claude/reports/Phone audit of every page.md`. Out of domain: Ask Aria / brain / API routes (another agent),
payroll (another agent). Reused helpers: `src/lib/ui/load-json.ts`, the `m-*` phone classes in `globals.css`.

## Gates used, and what they are worth

- **tsc:** the whole-repo `npx tsc --noEmit` (6 GB heap) was **kernel-killed (exit 137)** on the first try — another agent's
  whole-repo tsc (`wt/sweep-a`, ~3 GB RSS) was running on the same 8 GB box. Each phase is gated by a **scoped typecheck**
  (`/tmp/sb-scoped.sh`): a temporary tsconfig extending the real one, rooted at every `.ts/.tsx` changed on the branch,
  tsc following their full import graphs. **Mutation-proven:** a deliberate type error in a probe file → exit 2, error
  reported. It cannot see a file not reachable from those roots. Full tsc is retried at the end (see bottom).
- **vitest:** the full suite after every phase.
- **eslint** on every changed file; **canon-rail-guard** `--working-tree` before each commit.
- `npm run build` skipped on instruction. Nothing pushed, so the pre-push hook did not run. No DDL. No production writes.

## P1 — loaders that swallowed errors or hung (community profile, marketer, ad network, shift reports)

Pages touched: `/dashboard/community/profile`, `/dashboard/community/marketer`, `/dashboard/ad-network`, `/dashboard/shift-reports`.

- **community/profile:** both reads go through `loadJson` (`Promise.allSettled`). A failed profile read shows the error +
  Retry instead of a permanent "Loading…" or the false "No active business found." The route's own `No business` answer
  still shows that empty state. Highlights failing alone no longer hides the profile — a note + Retry sits in the Highlights card.
- **community/marketer:** an error reply has no `drafts`, so it used to become `[]` and show "No drafts yet — tap Draft this
  week". Now: error + Retry, "not because there are none".
- **ad-network:** a failed read showed "No campaigns yet" and **Revenue this month A$0**. Revenue is now `null` until read,
  shown "—"; the three counts show "—" while loading or failed; error + Retry in the list.
- **shift-reports:** three reads — list (`finally` only, no catch: an error reply became "No shift reports yet."), labour
  card (`.catch(() => {})` → empty card), staff hours (`.catch(() => setStaffLoading(false))` → "No timesheets in this
  window."). All via `loadJson`, each with its own error + Retry, cancelled on unmount. Phone layout on the same page
  (item 2, done here so the file is touched once): labour stat row `m-stat-row`, both tables `m-table-scroll`, shift detail and
  compare panes `m-stack`.
- **Test:** `src/lib/ui/loader-sweep.test.ts` — source rail over the four pages (comments stripped): each URL is read through
  `loadJson`, Retry present, the swallow shapes gone, ad-network revenue starts `null` and renders "—". 21 tests.
- **Mutation:** restored `ad-network/page.tsx` from `main` → **4 red**; restored → green.
- **Sweep:** `.catch(() => {})` / `.then(r => r.json())` on GET reads across `src/app/dashboard/**`: see P2/P5 notes — this phase
  fixed the four named pages only. Writes on these pages that still discard errors (listed, not changed — they are writes, and
  changing write semantics is beyond a loader sweep): marketer `setStatus`/approve-all/edit/delete/rules PUT (`await fetch`
  without checking `ok`), community/profile `deleteHighlight` (optimistic, `.catch(() => {})`), ad-network status/delete,
  shift-reports `runAnalysis` (`.catch(() => null)` → button just stops spinning).
- **Gates:** scoped tsc 0 · vitest 438 files / 3,600 tests green · eslint 0 · canon rail pass.

## P2 — phone grids / wide tables on pages the audit did not cover (+ social, locations)

Every change is a class hook into the existing ≤640px rail (`m-stat-row`, `m-stack`, `m-tab-scroll`, `m-table-scroll`,
`m-pad`) or a `min()` that resolves to the old value on desktop — **desktop rendering unchanged**. No new CSS written.

- **/dashboard/social** — the audit's "two stacked tab bars, Posts and Calendar each twice": **both bars kept** (RULE 0). The
  main bar scrolls sideways on a phone. The inner Posts|Reels toggle is now a labelled pill row ("TYPE · 📝 Feed posts ·
  🎬 Reels"); the inner Calendar|Best Times row is labelled "SCHEDULE" and its calendar pill reads "🗓 Week view" (the main tab
  "📅 Calendar" is the month planner). "Loading posts…" twice → "Loading post suggestions…" / "Loading scheduled posts…".
  Vendor internals: the owner-facing line is now "Aria can make: ✓ Images ✓ Video ○ Voice-over"; the six per-service pills
  (SDXL, DALL·E 3, …) are kept, one tap away under "Which services ▾". Loader (RULE 7): `/api/pos/products` had no catch
  ("Loading posts…" for ever on failure) and a failed posts read became "No suggestions yet" — both via `loadJson`, error +
  Retry. `ContentCalendar` (same page) — same: network failure left "Loading…" for ever; now error + Retry. Four 2/3-column
  panes `m-stack`.
- **/dashboard/locations** — page `m-pad`; add-location form `m-stack`; network KPI row `m-stat-row`; location cards
  `minmax(min(300px,100%),1fr)` (300px wider than a 320px phone's content box); revenue-bar label/value columns
  `min(130px,28vw)` / `min(120px,26vw)`.
- **Grep of every dashboard page** for fixed multi-column grids (`repeat(3..7,1fr)`, `1fr 1fr 1fr`, `Npx 1fr`, `1fr Npx`,
  `2fr…`, `1.6fr…`) without a phone class: **85 hits**. Excluded: warehouse (parked), `staff/payroll` + `staff/timesheets`
  (payroll agent), `ask-aria` + `/dashboard/aria` (Ask/brain agent). Of the rest: **43 class hooks added** (stat rows →
  `m-stat-row`; two-pane `Npx 1fr` layouts and 3-column forms → `m-stack`), BAS's two grid "tables" (4 and 6 columns) →
  `m-table-scroll` + row `minWidth` 520/600. **Left on purpose:** 7-column day calendars (bookings ×3, compliance, staff/leave
  ×2, social-calendar ×2, social/calendar ×2, staff week — same call FIX-MOBILE-2 made), small 3/4/6-tile thumbnail/icon
  pickers (studio assets, reel mode/style, image picker), 2-column stat pairs, `120px 1fr` / `90px 1fr` label rows, parcel
  and community pages whose own `@media` already covers them (`parcel-hero`, `community-stats`). Pages touched: community,
  community/CommunityAnalytics, social/calendar, invoices, cash-flow (+BankTab), slow-day, cash-up, staff/leave,
  wholesale/[id], wholesale/[id]/review, marketing, gift-cards, studio, pos/modifiers, agents, profit-leaks, competitors,
  compliance, reviews, quote-builder, timed-prices, customer-tabs, system-health, bookings, pos, supplier-import, autopilot,
  winback, bundles, bas.
- **Wide tables:** every JSX `<table>` on a dashboard page without a scroll box in its 3 parent lines: **29 wrapped** in
  `<div className="m-table-scroll">` (agents ×3, profit-leaks, recipes, competitors, orders, reviews, quote-builder,
  ad-network, wholesale, wholesale/[id] line items, wholesale/[id]/review, promotions, seo, receipt-scan, system-health,
  gift-cards, variance, studio, pos/customers, supplier-import, reorder, xero, churn, inventory ×2, stocktake, pos/loyalty).
  Not wrapped (reason in the test's allow-list): HTML strings for print (4), roster (parent already scrolls), staff/[id] pay
  history + payroll/timesheets (payroll agent), ask-aria/classic + aria (other agent), wholesale/[id] details mini-table,
  warehouse ×19 (parked).
- **Test:** `src/lib/ui/phone-sweep.test.ts` — (1) a whole-dashboard rail: no JSX table without a phone scroll box, outside
  a named allow-list; (2) each grid fixed here keeps its class. Social/ContentCalendar added to `loader-sweep.test.ts`.
- **Mutation:** restored `orders/page.tsx` + `locations/page.tsx` from HEAD → **4 red**; restored `ContentCalendar.tsx` →
  **4 red**. Restored → green.
- **Not done:** social "connected-account cards empty grey boxes at first" (`SocialConnections` first-paint flash — not
  traced this run). Not rendered in a browser at 390px — the classes are proven by the rail test, the visual result is not.
- **Gates:** scoped tsc 0 · vitest 439 files / 3,653 green · eslint 0 errors (26 pre-existing warnings, none on changed lines
  of logic) · canon rail pass.

## P3 — /profile: light theme → app dark palette; two red Sign-out buttons told apart

Pages touched: `/profile`, `/profile/devices` (+ `PasskeyPanel`, `MfaPanel` — only used on /profile).

- **Theme:** every light token mapped to the app's dark variables (`--bg-base`, `--bg-surface`, `--text-primary/secondary/
  tertiary`, white-alpha borders); password button and links from blue to the design-system green (#2D5240 / #7FB897).
  **Old colours are listed in a comment at the top of `profile/page.tsx`** (asked for). Kept: QR code `bg-white` (must stay
  scannable), plan pill colours.
- **Sign out:** both actions kept. "Sign out of this device" is a plain bordered button (tooltip says other devices stay
  signed in). "Sign out everywhere…" is the red one and asks once more inline ("Sign out every device, including this one?
  · Yes, sign out everywhere · Cancel") before calling `signOut({ scope: 'global' })`. The same handler as before runs; only a
  confirm step was added in front of it. `DecisionSheet` copy that pointed at the old label updated to "Sign out everywhere".
- **Page wider than the screen:** header now wraps (`flex-wrap gap-3`), page padding `p-4 sm:p-6` + `overflow-x-hidden`,
  label/button rows get a gap. Not measured in a browser at 390px.
- **RULE 7 on the way:** the businesses read discarded its `error` → an empty "Your Businesses" list. Now an error line.
- **Test:** `src/app/profile/profile-theme.test.ts` — no light token in the four files (QR excepted); both sign-out calls
  still present; distinct labels + confirm step. **Mutation:** restored `profile/page.tsx` from HEAD → **9 red**.
- **FOUND, PARKED (deletion):** the Danger Zone **"Delete" button has no `onClick`** — typing DELETE enables a button that
  does nothing. That is a "looks correct, does nothing" on a deletion path; wiring account deletion is a deletion/
  authorisation decision, not a sweep fix. Not touched.
- **Gates:** scoped tsc 0 · vitest 440 / 3,687 green · eslint 0 · canon rail pass.

## P4 — per-page browser tab titles via Next metadata

- Root layout already had `title.template: '%s | Aria POS — AI for Australian Retail'`, but no owner page set a title
  (they are all `'use client'`, which cannot export `metadata`), so every tab read "Aria POS — AI for Australian Retail".
- **One map:** `src/lib/ui/page-titles.ts` — 102 routes → titles (from the sidebar labels, page `<h1>`s where the nav label
  was odd, e.g. "Set your trading hours" → "Settings", "Invite a staff member" → "Staff"). **101 new pass-through
  `layout.tsx` files** (one per page directory: `export const metadata = { title: PAGE_TITLES[route] }`, returns children)
  + `metadata` added to the existing `dashboard/layout.tsx` for the home page. Result e.g. "Cash flow | Aria POS — AI for
  Australian Retail". Covers `/profile` ("Account") and `/profile/devices`.
- **Exempt, named in the map's header and the test:** `/dashboard/ask-aria/*` + `/dashboard/aria/*` (Ask/brain agent's
  files — a layout there could collide with theirs), `staff/payroll*` + `staff/timesheets` (payroll agent), warehouse
  (parked), `/dashboard/debug`; dynamic `[id]` pages inherit their parent's title. **Not done:** `/pos/*` (its layout sets a
  fixed "AriaPOS — Point of Sale"; per-page POS titles are a separate small pass), `/businesses`.
- **Test:** `src/lib/ui/page-titles.test.ts` — walks every page dir under dashboard + profile, asserts each non-exempt route has
  a title and a layout exporting it; titles distinct; template intact. 105 tests. **Mutation:** removed
  `dashboard/xero/layout.tsx` → **1 red**.
- **Honest limit:** not checked in a running build (build skipped on instruction) — Next's own layout type check runs only in
  `next build`. The layouts are the standard shape.
- **Gates:** scoped tsc 0 (all 101 layouts are roots) · vitest 441 / 3,792 green · eslint 0 · canon rail pass.
