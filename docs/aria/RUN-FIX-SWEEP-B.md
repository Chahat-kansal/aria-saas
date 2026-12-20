# RUN-FIX-SWEEP-B — follow-up sweep after FIX-MOBILE-2 / FIX-HONESTY-1

## SUMMARY (read this if nothing else)

**7 phases done (6 asked + 1 added mid-run by the coordinator), 0 parked as phases, 0 halted.** Branch `fix-sweep-b`
(base `main` @ `8459a98`), 7 commits + this log commit. **Not pushed** (coordinator merges). 194 files, +2.5k/−0.4k lines;
101 of the files are 11-line title layouts.

| phase | sha | what |
|---|---|---|
| P1 loaders | `99154eb` | community profile, marketer, ad network, shift reports: error + Retry instead of fake empty / A$0 / endless Loading |
| P2 phone layout | `592a48c` | social + locations + 43 grids / 29 tables on 30+ unaudited pages; social's two tab bars kept but labelled as levels |
| P3 profile | `9b88373` | /profile + devices + passkey/MFA panels on the dark palette (old colours in a comment); "this device" vs "everywhere" sign-out |
| P4 tab titles | `cd445e4` | 102 routes get their own browser tab title via Next metadata (one map, rail test) |
| P5 honesty | `57ef76c` | 34 model-text surfaces rendered as plain text; 7 fixed "AEST" claims → real dispatcher times; unknown → "—" (locations, wholesale) |
| P6 passkeys | `dab2ee3` | no disabled "Add passkey" stub; "available once switched on for Aria" + real Try again |
| P7 dashboard (coordinator) | `5683e1f` | date heading from the same venue clock as the greeting; council briefing card always ends (no-data / error) |

**The three things to know:**
1. **Two "looks correct, does nothing" finds, PARKED:** the /profile **Danger Zone "Delete" button has no `onClick`** (typing
   DELETE enables a button that does nothing — deletion decision, not touched); and the **scheduled-report hour picker is not
   honoured** — the hour is stored as fixed UTC+10 but the sender runs once a day from the 20:00 UTC dispatcher, so a "3 pm"
   report goes out next morning. The copy now says so; making the hour real is a cron/API change.
2. **The Xero page promised auto-sync "at 1am AEST"; the job runs at 01:00 UTC — midday in Australia.** Copy now computed
   from a constant pinned (by test) to the dispatcher. Same treatment for the council (7 am AEDT in summer, not "6am AEST")
   and the weekly report.
3. **Revenue-window bugs seen, not fixed (money → PARK):** the dashboard's 7-day revenue chart and pulse bucket by **UTC** day
   with `status !== 'voided'`, and /dashboard/locations sums revenue with `!== 'voided'` (RULE 6 says `= 'completed'`).

**Gates:** whole-repo `npx tsc --noEmit` **exit 0** at the end of the run (first attempt was kernel-killed while another
agent's tsc ran; each phase used a mutation-proven scoped tsc). vitest **445 files / 3,854 tests green** after P7. eslint 0
errors on every changed file. canon-rail-guard pass before every commit. `npm run build` skipped on instruction; nothing
pushed, so the pre-push hook did not run. No DDL, no production writes, no LLM call added (P7 removes an automatic one).
**Nothing was looked at in a browser** — every UI claim is proven by source rails / pure-function tests, not rendered.

**Every page touched:** /dashboard (home), ad-network, agents, autopilot, bas, bookings, bundles, cash-flow (+BankTab),
cash-up, churn, community, community/marketer, community/profile, competitors, compliance, customer-tabs, customers/[id],
daily-briefing, delivery, gift-cards, in-store, inventory, invoices, locations, loyalty, marketing, missed-demand, orders,
parcel-tracking, pos, pos/customers, pos/loyalty, pos/modifiers, profit-leaks, promotions, quote-builder, receipt-scan,
recipes, reorder, reviews, seo, settings/reports, shift-reports, slow-day, social, social/calendar, staff/leave, stocktake,
studio, supplier-import, system-health, timed-prices, variance, weekly-reports, wholesale, wholesale/[id],
wholesale/[id]/review, wholesale/new, winback, xero, /profile, /profile/devices — plus a title layout on every page dir in
`page-titles.ts`. Components: AriaBriefingCard, ContentCalendar, CommunityAnalytics, DecisionSheet, FirstInsightBanner,
LoyaltyExtensions, MfaPanel, MorningCommandCentre, PasskeyPanel, ProWidgets, Prompt55Extensions, RecipeInsightsTab,
RetailDashboard, SchedulePDFButton.

**Stayed out of:** Ask Aria / brain / API routes (another agent), payroll / timesheets / staff pay history (payroll agent),
warehouse (parked), the 5 protected files.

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

## P5 — honesty sweep over unaudited owner pages (raw markdown, "healthy" on empty, $0 for unknown, fixed "AEST")

Same style and helpers as FIX-HONESTY-1 (`markdownToPlainLines`, `describeUtcCron`, "—" for unknown, "not because there are none").

- **Raw markdown:** grep for model-written fields rendered as text (`analysis`, `summary`, `recommendation`, `insight`,
  `aria_insight`, `ai_note`, `narrative`, `commentary`, …) on dashboard pages/components: **34 sites in 28 files**, all now
  `markdownToPlainLines(String(x ?? ''))` (syntax stripped, words kept). Pages: agents ×2, bookings, cash-flow/BankTab, cash-up,
  customers/[id], daily-briefing ×2, delivery, in-store, inventory, loyalty, missed-demand, parcel-tracking, profit-leaks,
  reorder, reviews, shift-reports, social, stocktake, variance, weekly-reports ×2, wholesale/new; components FirstInsightBanner,
  LoyaltyExtensions, MorningCommandCentre ×2, ProWidgets, Prompt55Extensions ×3, RecipeInsightsTab, RetailDashboard. Every
  field was checked to be typed `string`. **Left:** `AriaSays` (P5 of FIX-HONESTY-1's file, server-shaped insight),
  MorningCommandCentre's `<h3>` title and its edit `value`, the daily-briefing print HTML string.
- **"Healthy" on empty:** grep `🎉|all clear|healthy|everything looks|no issues|on track…` → 7 hits; **1 false**:
  supplier reorder (Prompt55Extensions, on /dashboard/variance) "Stock looks healthy — nothing to reorder" on an empty draft
  → "No order drafted — nothing linked to this supplier would run short in the next 3 weeks at its last-30-day sales rate"
  (what the route actually computes: lead 7 + 14 days cover). Same card: an `{ error }` reply was dereferenced
  (`reorder.draft.length` on undefined) and a network failure vanished — now an error line. The other 6 are true (holiday
  name, SEO fixes applied, a "filter matched nothing" line, warehouse — parked, churn already fixed).
- **$0 for unknown:** `/dashboard/locations` — each store's reads turned failure into `{}` → A$0 revenue / 0 transactions;
  now per-store `salesUnknown`/`stockUnknown` → "—", network totals "—" if any store is unknown, cross-store tips suppressed
  (they compared against a fake 0), avg basket "—" with 0 transactions, and the outer failure (was `console.warn` only, blank
  page) shows error + Retry. `/dashboard/wholesale` — failed orders read → "No wholesale orders yet" + $0 cards; now
  `loadJson`, error + Retry, cards "—"; Avg order "—" with no orders.
- **Fixed "AEST" in UI copy** (grep: 8 hits, 7 changed, 1 was FIX-HONESTY-1's comment). Each schedule now comes from a
  constant pinned to the dispatcher that really runs it (`describe-schedule.ts`: `COUNCIL_UTC_CRON`,
  `XERO_AUTO_SYNC_UTC_CRON`, `SCHEDULED_REPORTS_UTC_CRON`; the test reads the dispatcher file and `vercel.json`):
  - agents ×2 "council runs at 6am AEST" → "every day at 7:00 am AEDT" (venue zone, DST-correct).
  - xero "push yesterday's sales to Xero at **1am** AEST" → the job runs from the **01:00 UTC** dispatcher = **12:00 pm AEDT**.
    The old copy was ~11 hours off.
  - weekly-reports "Generated Monday 8 AM AEST" → "Generated Mondays at 9:00 am AEDT" (same constant as Settings › Reports).
  - settings/reports + SchedulePDFButton "Send time (AEST)" → "Earliest send time (AEST, UTC+10)" + "Reports are sent once a
    day (7:00 am AEDT), on the first run after this time." **Finding:** the hour picker is stored as fixed UTC+10, but the
    sender (`send-scheduled-reports`) runs **once a day from the 20:00 UTC dispatcher**, so a chosen 3 pm send actually goes
    out next morning. The copy now says so; making the hour real is a cron/API change (other domain) — listed.
  - winback "Best time: {model suggestion} AEST" → "(your local time)".
- **Test:** `src/lib/aria/sweep-b-honesty.test.ts` (38) + 4 new pins in `describe-schedule.test.ts` (incl. AEDT/AEST summer/
  winter). **Mutation:** restored `reviews/page.tsx` + `xero/page.tsx` from HEAD → **2 red**.
- **FOUND, PARKED (money):** `/dashboard/locations` revenue uses `status !== 'voided'` (RULE 6 says `= 'completed'` — counts
  held drafts and refund rows). Changing which sales count as revenue is a money decision; not touched. Its low-stock count
  reads `stock_quantity` / `low_stock_threshold` on `/api/pos/products` rows — not verified against the live schema this run.
- **Not done:** `/api/aria/supplier-reorder` discards its Supabase errors (API route — other agent's domain).
- **Gates:** scoped tsc 0 · vitest 442 / 3,834 green · eslint 0 errors · canon rail pass.
- *(P5 correction, recorded rather than hidden)*: P5's test file was written after that phase's scoped tsc ran and carried two
  TS errors (`?? ''` on a literal). Caught by P6's scoped tsc; fixed and folded into the P5 commit with `--amend` (nothing
  pushed, so no history rewritten for anyone). The scoped gate covers every file changed vs `main`, so P6's run re-checked P1–P5.

## P6 — Passkeys "coming soon" stub on /profile → honest "available once switched on"

- **What exists (checked, AUTH-HARDEN-1):** `lib/auth/passkey-client.ts` (register / sign in / list / step-up),
  `passkey-admin.ts`, `/api/account/security/passkeys`, `PasskeyPanel`. Only the Supabase project setting is off. The audit's
  text "Passkeys are not switched on for Aria yet." is exactly `describePasskeyError({ code: 'passkey_disabled' })`, so the
  live failure is that code (inferred from the copy; the Supabase setting itself was not read this run).
- **Was:** "OFF" + that sentence + a **disabled "Add passkey" button** — a button that could never work.
- **Now:** `listMyPasskeys`/`registerPasskey` return the error `code` too (additive field on the failure result; new
  `passkeyErrorCode()`). On `passkey_disabled` the panel shows **"NOT AVAILABLE YET"**, says passkey sign-in is built and
  will appear once it is switched on for Aria, and points to the authenticator app below meanwhile — **no button**. Any other
  failure keeps its message and offers a real **Try again** (re-reads). "Add passkey" renders only when it can work (loaded,
  browser supports it, no failure). Once the setting is on, the normal panel appears with no code change.
- **Test:** `src/components/security/passkey-panel-state.test.ts` (6): `listMyPasskeys` carries `passkey_disabled` (mocked
  Supabase), list → data, code guard; panel switches on the code, never renders a disabled Add, shows the switched-off copy.
  **Mutation:** restored `PasskeyPanel.tsx` from HEAD → **3 red**; removed `code:` from `listMyPasskeys` → **1 red**.
- **For the founder:** turning passkeys on is a Supabase dashboard setting (Auth → passkeys, relying party ID `ariaos.site` —
  see the header of `passkey-client.ts`; the RP ID is permanent once set). Not done here (settings change).
- **Gates:** scoped tsc 0 · vitest 443 / 3,840 green · eslint 0 · canon rail pass.

## P7 — (coordinator, mid-run) dashboard date heading from the venue clock; council briefing card always ends

Pages touched: `/dashboard` (server page + `RetailDashboard` + `AriaBriefingCard`).

- **Date heading:** the greeting was venue time (FIX-HONESTY-1) but the `<h1>` under it was `new Date().toLocaleDateString()`
  in the browser. New `venueHeading(tz, at)` in `lib/greeting.ts` returns **both** the greeting and the date label from ONE
  server instant in the venue zone (same zone resolution as every date helper; greeting rule unchanged, test pins it equal to
  `currentGreeting`). `dashboard/page.tsx` computes it once and passes `greeting` + `dateLabel`; `RetailDashboard` renders
  `dateLabel` (browser date kept only as a fallback for a caller that does not pass it). Also removes a server/browser text
  mismatch on that node (hydration).
- **"Council is deliberating..." for ever:** the briefing read had no timeout and `catch { /* silent */ }`, and the skeleton
  waited on it; for a business with no sales the card also auto-started a (paid) forced generation with nothing to brief.
  New pure `briefing-card-state.ts` decides the final state: `loading` (skeleton, now bounded — 30 s read / 90 s forced
  generation / 20 s data-quality via `loadJson`) → `briefing` | **`no_data`** | **`error`** | `empty`. `no_data` = data-quality's
  `pos_score === 0` (no sales in 30 days): "Not enough data yet for a council briefing — there are no sales from the last
  30 days to look at…", **no auto-generation** (the Generate button stays — the owner can still ask). `error`: the read's
  message + "Nothing was decided — the briefing could not be read." + **Try again**. Auto-generation only from `empty`, once.
- **Tests:** `src/lib/venue-heading.test.ts` (6 — incl. 01:30 AEDT Sunday while UTC is Saturday; Perth differs at the same
  instant; invalid zone → Melbourne) · `src/components/dashboard/briefing-card-state.test.ts` (8). **Mutation:** restored
  `AriaBriefingCard.tsx` + `RetailDashboard.tsx` from HEAD → **3 red**; disabled the `no_data` branch → **1 red**.
- **Found, not fixed (money / revenue windows):** on the same dashboard, `RetailDashboard`'s 7-day revenue chart buckets sales
  by **UTC** date (`created_at.split('T')[0]`, `toISOString()`) with `status !== 'voided'`, and the pulse uses a UTC `today`.
  A morning sale in Melbourne lands on the previous day. Revenue figures → PARK; listed for a revenue-window pass.
  `AriaBriefingCard`'s small "Council · mood · Sat 19 Dec" line still uses the browser date (no venue zone in that client
  card) — listed.
- **Not checked in a browser** (no session). The no-sales state is proven by the state function + source rail, not rendered.
- **Gates:** scoped tsc 0 · vitest 445 / 3,854 green · eslint 0 · canon rail pass.

## End of run

- Whole-repo `NODE_OPTIONS=--max-old-space-size=6144 npx tsc --noEmit` on the final tree: **TSC_EXIT=0**.
- PARKED / listed for others, collected: profile Delete button (deletion) · scheduled-report hour not honoured (cron/API) ·
  `/api/aria/supplier-reorder` discards Supabase errors (API) · locations + dashboard revenue windows (`!== 'voided'`, UTC days;
  money) · POS per-page titles · social connected-account cards' empty first paint · write actions on marketer / ad-network /
  community highlights / shift analysis that still discard errors (writes, not loaders) · Supabase passkey setting (founder,
  dashboard) · AriaBriefingCard's small header date is the browser date.
