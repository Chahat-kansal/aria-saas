# RUN — FIX-ROUND-6 (autonomous)

Branch `fix-round-6` from `main` = `a92c9d2`, worktree `/home/claude/wt/round6`. NOT pushed (sprint order: never push).
`npm run build` skipped by sprint order. No DDL. No row edits. Read-only SQL only (project nxfzippunqvqsvkmwtjv).

## SUMMARY (read this first)

**4 phases done, 0 parked whole** (6 single lines parked inside P1). Branch `fix-round-6` from `main` `a92c9d2`,
worktree `/home/claude/wt/round6`. **Not pushed** (sprint order). Commits: P1 `8a0765c` · P2 `e6064e6` · P3 `62848e0` ·
P4 `0ac9aa7` · this summary (docs only). Final tree: tsc 0 · vitest 526 files / 4,488 green · eval:ask 45/45 pass^5 ·
canon pass · eslint 0 errors on changed files. `npm run build` not run (order). AI cost (RULE 11): $1.2094 →
**$1.2157 /business/day** (P3 only).

The three things to know:
1. **Revenue now means completed sales everywhere it is computed.** All 111 "everything but voided" filters were
   classified: 84 revenue reads → `completed`, 6 cash/Xero reconciliation reads → completed + refunds (refunds still net),
   15 genuinely non-revenue kept with a comment. A rail test fails if a new one appears unmarked. Live effect today is
   small (2 held carts, $9.00, were being counted). **6 lines are parked for you** because changing them changes who
   gets a message or points: review-request, win-back and NPS SMS audiences, campaign sequence stop, referral points.
2. **Days are the venue's day.** The canonical revenue helpers and Ask's facts packet use `businesses.timezone`
   (Melbourne only as fallback); menu open-now no longer uses Sydney; payroll, leave, bookings and the report date
   picker no longer show the previous day on an Australian device (bookings week/month cells and leave cells were all
   one day early; the picker's "Today" sent yesterday→today). All 6 businesses are Melbourne today, so revenue numbers
   don't move; Ask's month-to-date did (it was UTC — 172 of 1,808 sales sit on a different UTC day).
3. **No owner/customer text ships cut off.** Five small caps raised with complete-sentences-only guards; the SMS draft
   used to be sliced at 140 chars and is now refused if incomplete. The kiosk token issuer no longer mints an extra
   token when its read fails.

Not verified in a browser or on a phone; no live model calls (mocked). Founder checks: Bookings → week view shows
Monday's bookings under Mon; Leave calendar; POS Reports → "Today"; a customer SMS draft from a POS customer page.
Discovered for later: Xero sync posts UTC days (money); 38 other hard-coded Sydney sites; 11 more small caps.

---

## P1 — Revenue filters (RULE 6)

**Scope.** Every remaining voided-exclusion filter in `src` (non-test), all spellings: `.neq('status','voided')`,
`.neq('pos_sales.status','voided')` (joined item reads — RUN-FIX-SWEEP-A's "84" missed this form),
`status !== 'voided'` (client and server filters), and one SQL string `status != 'voided'`.
Comment-only mentions (25) are history notes, not filters, and were left alone.

**Count — 111 code occurrences on `main`** (82 `.neq('status')` · 15 `.neq('pos_sales.status')` · 13 `!== 'voided'` ·
1 SQL text), in 81 files. Classified line by line (table kept in this log below):

| class | n | what happened |
|---|---|---|
| REV — revenue / sales-total / sales-volume read | **84** | → `status = 'completed'` (`.eq('status','completed')`, `.eq('pos_sales.status','completed')`, `=== 'completed'`, SQL text `= 'completed'`) |
| NET — money reconciliation that netted refund rows | **6** | → `.in('status', REPORTABLE_STATUSES)` (the rail's completed + refunded): Xero sync ×2 + Xero auto-sync (daily receipts journal), open-session payment totals, cash-movements fallback balance, customer purchase-history list. Refunds still net exactly as before; drafts / open tabs / part-paid splits no longer count. |
| KEEP — non-revenue, stays with a `revenue-rail: not-revenue` comment | **15** | UI action gating ×2 (a voided sale can't be voided again), void-search list, single public receipt by id (a refund receipt is real), `pos_sale_splits` status ×3 (other table), suspicious-transaction flags ×5 in weekly-data (read every live row on purpose), council cache epoch, business records export (status column carried per row), referral "brand-new member" check (conservative) |
| PARK — customer contact / loyalty money, stays with a `revenue-rail: parked` comment | **6** | see below |

**Parked (customer contact or loyalty money — RULE 20; each should become `completed`, but that changes who gets a message / points):**
- `cron/marketing-automations` :90 — review-request SMS audience.
- `cron/loyalty-winback` :49, :54 — win-back SMS audience ("lapsed" = no non-voided sale in window).
- `cron/send-scheduled-campaigns` :67 — sequence stop-on-return (decides who gets the next send).
- `aria/nps` :106 — NPS survey SMS audience.
- `lib/loyalty/referrals.ts` :108 — referral points award gate.
Live effect today is tiny (below), so these are safe to leave for a human, not urgent.

**Live data (read-only, all businesses).** `pos_sales` by status: completed 1,808 ($34,407.77) · voided 102 ·
**draft 2 ($9.00)** · refunded 1 ($0.00). So the REV switch removes $9.00 of held carts (and one $0 refund row) from
the figures that used to include them. No other status exists live.

**Notable REV fixes.** `page-insight` cash-flow branch (the one RUN-FIX-ROUND-5 listed) · Ask `business-context`
today/week/month/last-month/top-items/recent ×6 · Ask query tool (`aria-tools` generic sales query: injected default is
now `status='completed'`; an explicit status still wins; guard event renamed `completed_filter_injected`) · `pos/dashboard`
today tile · `cash-sessions/[id]` and `sessions` PATCH session totals (session-scoped; refund rows carry no
`session_id`; cash refunds are subtracted separately from `pos_sale_returns`) · `inventory/reports` ×2 — these net
returns with `returned_quantity`, so the old filter ALSO counted the negative refund-row items: returns were subtracted
twice; now once · `schema-registry` completeness SQL text.
Client filters over `/api/pos/sales` (cash-flow ×2, cash-up, staff page) → `=== 'completed'`; that route already
defaults to `status='completed'`, so they change nothing today, they just stop advertising the wrong rule.

**Rail.** `src/lib/pos/revenue-voided-rail.test.ts` (4): scans all of `src` (non-test) for every spelling; any
occurrence without a `revenue-rail: not-revenue|parked` marker on its line or the line directly above fails; detector
unit-tests for each spelling and the marker rules; the exception list is pinned at 15 + 6 so growing it is a reviewed
edit. canon-rail-guard still blocks a new literal `.neq('status','voided')` in a diff (the test builds its fixture by
concatenation so it does not trip that rule itself).

**Test rewritten (old behaviour).** `deliverables-grounding.test.ts` asserted exactly ONE `neq('voided')` left in
aria-tools (the query guard). Now asserts zero and that the guard injects `completed`; why is written in the test.

**Mutation check — caught.** `lib/aria/context.ts:37` reverted to `.neq('status','voided')` → rail test 1 red
(`lib/aria/context.ts:37`). Restored.

**Sibling sweep.** All 111 code occurrences classified (0 left unclassified; rail test proves it). Comment-only: 25 (left).

**Gates.** tsc 0 (first run OOM-killed while another tsc ran in the sandbox; retried clean) · vitest 523 files /
4,443 green (after the rewrite) · eslint 0 errors on changed files (1 pre-existing hooks warning in cash-flow page,
same on main) · eval:ask 45/45 pass^5 · canon-rail-guard pass (`--working-tree`) · build skipped (order) · no push.

**NOT done.** Day boundaries / server-local hours in these same reads were not touched in P1 (P2 covers the named
ones). Not exercised in a browser. Sites switched from neq to completed use rolling windows, not the canonical helper,
because they need rows (hours, customers, items), not just a total; migrating them to getRevenueForRange would change
their windows.

**Discovered (not changed).**
- Xero sync / prepare / auto-sync use **UTC** day boundaries (`T00:00:00.000Z`) — an AU venue's "day" posted to Xero
  is 10–11 h off. Money posting → needs its own slice.
- `pos/dashboard`, `live-staffing`, `pricing-intelligence`, `hourly-heatmap`-style routes bucket by server-local hour
  (`setHours`, `getHours`) — UTC on Vercel.
- `cash-sessions/[id]` subtracts refunds from `pos_sale_returns` while `return-engine` writes `pos_returns` — two
  return tables; whether cash refunds reach the drawer maths is unverified.

---

## P2 — Day boundaries: the venue's day, not Melbourne's / the server's / the device's

**Scope and what changed.**
- `revenue-snapshot.ts` — `getRevenueSnapshot(bid, date, tz?)` and `getRevenueForRange(bid, start, end, tz?)`: boundary
  zone = the caller's `tz`, else `businesses.timezone` via `resolveBusinessTimezone` (cached 10 min). Melbourne is the
  documented fallback for no/invalid zone. `getRevenueComparison` resolves once for both periods. Optional trailing
  param → every existing caller is unchanged in shape; provenance now records the zone (v1.1.0). (getRevenueSnapshot is
  the sibling of the named helper — same Melbourne-only bug, fixed together.)
- `ask/facts-packet.ts` — today / this-week / same-week-last-month / default calendar week use the venue zone; the
  window label shows that zone (AWST, ACDT…). **`last_month` MTD was not Melbourne but server-local `new Date(y,m,d)` =
  UTC on Vercel** (month started 10–11 h late; "today" was the UTC date) — now venue calendar days, same month
  arithmetic. `windowPairForPeriod` exported for the test. RULE 11: prompt facts change only in which rows are summed
  and the zone label — no token change, no new call.
- Menu pages (`menu/[slug]`, `menu/[slug]/[menu_key]`, `pos/(fullscreen)/menu`) — open-now and the daypart menu use the
  venue wall clock (`toAESTWallClock(now, businesses.timezone)`; selects add `timezone`). The greeting on the two public
  pages now gets the venue zone too (`currentGreeting(tz)` — was called with none).
- Payroll — default period is the 1st–14th of the venue month (was the UTC date of local midnight on the 1st = the last
  day of the PREVIOUS month on an AU device).
- Leave — today, "approved this month" and every calendar cell are venue dates (cells were `new Date(y,m,i).toISOString()`
  → each cell looked up the previous day's leave on an AU device).
- Bookings dashboard — `dateStr` reads local calendar fields (every week/month cell was the previous day and the week
  ran Sun–Sat under Mon–Sun headings); today / new-booking default / Today buttons / tomorrow's reminders are venue
  dates. Public `BookingFlow` and `book/[slug]/manage` — "today" (past-day gating) is the venue's, not the guest
  device's.
- Report date picker — presets come from the venue's today; maths moved to `components/reports/date-range.ts`
  (re-exported, unit-testable). Six report pages read picked days with `rangeYmd` (was `.toISOString().split('T')[0]`
  → "Today" sent yesterday→today on an AU device). **Also fixed in the same function:** "This Week" on a Sunday jumped
  to NEXT Monday and "Last Week" on a Sunday returned this week (`getDate()-getDay()+1`) — Monday-first now.
- Helpers: `schedule-week.ts` gains `calendarYmd(Date)` and `localDateOfYmd(ymd)` beside the existing venue helpers
  (no fourth date implementation; date-au remains the rail).

**Read-only counts — rows whose day would read differently (no backfill, forward-only).**
- `businesses.timezone`: all **6** businesses are `Australia/Melbourne` → revenue-helper / facts today-week / menu
  open-now changes move **0** rows and **0** `business_hours` rows today. They matter the day a non-Melbourne venue signs up.
- facts-packet `last_month` (UTC → venue day): **172 of 1,808** completed sales sit on a different UTC date vs Melbourne
  date — those are the rows whose MTD bucket changes.
- payroll_runs: **0** rows (the bad default never produced a run). staff_leave: **1** (approved) — display only.
- bookings: **39**; **0** were dated on the UTC day of creation where that differs from the Melbourne day (no stored
  date was written wrong by the old default that the data can show).

**Tests.** `src/lib/aria/fix-round-6-venue-tz.test.ts` (28): every behavioural case runs with the process clock
pinned to **UTC** and to **Australia/Perth** — snapshot (Perth / Melbourne / null / invalid zone), range (Adelaide +
explicit-tz override, the query's `gte` instant and `status='completed'`), facts today/week/SWLM (Perth vs Melbourne,
AWST label), last_month across New Year (venue already in January while UTC is in December), buildFactsPacket reads the
venue zone, open-now wall clock, calendarYmd round-trip (and proof the old read is the previous day in Perth), picker
presets on a Sunday; plus source checks on the three menu pages, payroll/leave/bookings and six report pages.

**Mutation checks — 4 of 4 caught.** snapshot ignores zone → 2 red · facts "today" back to Melbourne → 2 red · old
week formula → 2 red · `calendarYmd` via `toISOString` → 2 red (the Perth runs — under UTC the old read is right, which
is exactly why the TZ pin matters).

**Sibling sweep (listed, not changed).** `'Australia/Sydney'` still hard-coded at **38** sites outside the menu pages
(inventory app day keys, loyalty lifecycle, Ask main.ts "current date" prompt line, marketing/briefing date strings,
booking fallbacks). `.toISOString().slice(0,10)`/`split('T')[0]` remains in **22** dashboard/component files (not all
are the local-midnight shape; not audited one by one). **3** callers pass a Melbourne `todayAEST()` date string into
getRevenueSnapshot (pos/tables, run-manager, labour-realtime) — the window is now venue-zoned, but "which date is today"
there is still Melbourne's (differs only around midnight for non-Melbourne venues).

**Gates.** tsc 0 · vitest 524 files / 4,471 green · eslint 0 errors (1 pre-existing font warning) · eval:ask 45/45 ·
canon pass · build skipped (order) · no push.

**NOT done.** Not exercised in a browser or on a phone. Client screens read the zone from the BusinessProvider row,
so the first render uses Melbourne until the row loads (same as RUN-FIX-ROUND-5 P2). Leave calendar's first-day offset
(day 1 always under "Mon") is a pre-existing layout bug — listed. Xero UTC day boundaries (P1 discovered) not touched.

---

## P3 — Small output caps that could cut owner/customer-facing text

| site | was | now | guard |
|---|---|---|---|
| `api/aria/price-intelligence` (POS upsell tip, Sonnet + web search) | 60 | 200 | text read by block type (with web_search on, `content[0]` is usually the tool call — the old read got nothing); `finishInsight` → complete, link-free sentences or no tip |
| `lib/aria/agents/query-agent.ts` summary (Haiku) | 80 | 200 | `finishInsight`; nothing complete → the existing "N rows returned" summary |
| `api/pos/customers/sms-draft` (Haiku) | 100 **+ `text.slice(0, 140)`** | 200 | **`finishSms`** (new, in insight-text.ts): `stop_reason='max_tokens'`, > 140 chars, or an unfinished tail → **refused**: `{ message: null, error: "…came back incomplete…" }`. The client only fills the text box when `message` is set, so a refused draft leaves the box as it was — nothing cut can be sent. Wording of drafts unchanged. |
| `api/products/barcode-lookup` JSON cleanup (Haiku) | 100 | 200 | a reply cut at the cap is not parsed; the raw Open Food Facts name/category stand (never a half product name in `global_products`) |
| `lib/aria/deliverables.ts:910` title (Haiku) | 60 | 100 | a title cut at the cap → the existing "Business Overview" fallback |

The other two barcode-lookup routes (`aria/`, `pos/import/`) make no model call. `deliverables.ts:151` (150) untouched.

**RULE 11.** `scripts/ai-cost-model.json` entry `fix_round_6_small_caps_raised`: low/mid/high **$0.0008 / $0.0063 /
$0.0463** per business per day (output-token delta only; volumes assumed). `npx tsx scripts/ai-cost-model.ts`: AI as-is
**$1.2094 → $1.2157 /business/day**.

**Tests.** `src/lib/aria/fix-round-6-caps.test.ts` (13): finishSms (complete kept, quotes dropped; cap-cut refused even
when it reads finished; over-length refused not sliced; unfinished tail refused); the real sms-draft route with a mocked
model (complete → returned whole; cap-cut → `message: null` + reason; 160-char complete draft → refused); the real
queryAgent (cap-cut summary → row count; complete summary kept); source checks for each cap + guard.

**Mutation checks — 3 of 3 caught.** finishSms ignores `stop_reason` → 1 red · query-agent ships the raw summary → 2 red
· sms-draft back to `slice(0, 140)` → 2 red.

**Sibling sweep (listed, not changed).** Other caps ≤ 128 on prose: **11** — parcel-insights 120, first-insight 120,
cash-flow/analysis 120, quick-promo-suggest 120, market-prices 120, reorder-agent 128, pricing-agent 100 ×2,
labour-optimisation 100, schedule-agent 120; privacy-guard 60 is a classifier (not prose). `price-intelligence` builds a
system prompt with business context and never sends it (unused `systemPrompt`) — listed.

**Gates.** tsc 0 · vitest 525 files / 4,484 green · eslint 0 on changed files · eval:ask 45/45 · canon pass · build
skipped (order) · no push.

**NOT done.** No live model call was made (all model replies mocked). The POS SMS modal shows no message when a draft
is refused — the staff member simply gets no draft; a visible "incomplete" note would be a UI wording change (not made).

---

## P4 — ensureActiveToken checks its read error (RULE 7)

**Change.** `src/lib/kiosk/tokens.ts` — the newest-live-token read now destructures `error`; on a failed read it
logs and returns `null` (the function's existing failure value — `/api/dashboard/kiosk-share` already returns
`token: null` for a failed mint) instead of falling through and minting another live 5-day token. Clean read with no
live token still mints exactly one; a live token is still returned; a failed mint still returns null.

**Tests.** `src/lib/kiosk/tokens.test.ts` (4): failed read → null, 0 inserts, logged · live token → returned, 0
inserts · clean empty read → one 32-char token, 1 insert · failed mint → null.

**Mutation check — caught.** error check removed → 1 red (the failed-read case minted).

**Sibling sweep (listed, not changed).** Same file: `validateToken` and `daysUntilExpiry` discard their read error
(**2**) — both fail closed (false / null = unknown), so no extra writes, but the failure is silent; `rotateAll`
discards the deactivation update's and the configs read's errors. Kiosk-share `_POST` discards its update/insert error.

**Gates.** tsc 0 · vitest 526 files / 4,488 green · eslint 0 · eval:ask 45/45 · canon pass · build skipped (order) ·
no push.

**NOT done.** Not exercised against the live table (no writes allowed; behaviour proven with a fake client).

---

### P1 classification table (file:line on main · class · purpose)

```
src/app/api/aria/bundle-builder/route.ts:75	REV	item co-purchase volume
src/app/api/aria/customer-insight/route.ts:38	REV	customer spend history
src/app/api/aria/daily-narrative/route.ts:50	REV	7d revenue
src/app/api/aria/daily-narrative/route.ts:51	REV	30d revenue
src/app/api/aria/dynamic-pricing/route.ts:76	REV	item sales volume
src/app/api/aria/live-intelligence/route.ts:81	REV	today revenue
src/app/api/aria/nps/route.ts:106	PARK	NPS survey SMS audience (customer contact)
src/app/api/aria/page-insight/route.ts:478	REV	cash-flow insight revenue
src/app/api/aria/sale-insight/route.ts:55	REV	customer lifetime value
src/app/api/aria/staff-profitability/route.ts:37	REV	revenue per labour hour
src/app/api/aria/staff-schedule/route.ts:43	REV	hourly revenue for schedule
src/app/api/aria/vitals/route.ts:30	REV	revenue vital
src/app/api/aria/winback-message/route.ts:42	REV	top products (sale ids)
src/app/api/business/export/route.ts:64	KEEP	records export: every row carries its status column; drafts/refunds are records, not a revenue figure
src/app/api/community/owner/ai-draft/route.ts:49	REV	best-seller items
src/app/api/community/owner/marketer/plan/route.ts:87	REV	best-seller items
src/app/api/cron/[task]/route.ts:70	REV	revenue by staff/outlet
src/app/api/cron/clv-outcomes/route.ts:43	REV	customer spend after
src/app/api/cron/clv-outcomes/route.ts:51	REV	customer visit count after
src/app/api/cron/flash-outcomes/route.ts:50	REV	revenue after intervention
src/app/api/cron/flash-outcomes/route.ts:58	REV	transactions after intervention
src/app/api/cron/loyalty-winback/route.ts:49	PARK	win-back SMS audience (customer contact)
src/app/api/cron/loyalty-winback/route.ts:54	PARK	win-back SMS audience (customer contact)
src/app/api/cron/marketing-automations/route.ts:90	PARK	review-request SMS audience (customer contact)
src/app/api/cron/rfm-daily/route.ts:34	REV	RFM monetary/frequency
src/app/api/cron/send-scheduled-campaigns/route.ts:67	PARK	sequence stop-on-return decides who gets the next send (customer contact)
src/app/api/cron/send-scheduled-campaigns/route.ts:204	REV	campaign attributed revenue
src/app/api/cron/xero-auto-sync/route.ts:115	NET	daily receipts journal (refund rows net, as before)
src/app/api/customers/[id]/aria-insight/route.ts:46	REV	items a customer bought
src/app/api/loyalty/aria-insight/route.ts:30	REV	member revenue
src/app/api/loyalty/aria-insight/route.ts:31	REV	non-member revenue
src/app/api/pos/basket-analysis/route.ts:28	REV	basket co-occurrence
src/app/api/pos/cart-intelligence/route.ts:155	REV	co-purchase volume
src/app/api/pos/cash-flow/analysis/route.ts:46	REV	cash-flow revenue
src/app/api/pos/cash-movements/route.ts:39	NET	cash drawer balance fallback (cash refunds net, as before)
src/app/api/pos/cash-sessions/[id]/route.ts:40	REV	session cash/card sales (refunds subtracted separately from pos_sale_returns)
src/app/api/pos/customer-greet/route.ts:62	REV	greet visit/spend history
src/app/api/pos/customers/[id]/route.ts:25	NET	purchase history list: completed sales and refund rows, never held carts
src/app/api/pos/customers/rfm-trigger/route.ts:30	REV	RFM monetary/frequency
src/app/api/pos/dashboard/route.ts:18	REV	today revenue tile
src/app/api/pos/display-suggestions/route.ts:49	REV	customer purchase history for suggestions
src/app/api/pos/hourly-heatmap/route.ts:15	REV	hourly revenue
src/app/api/pos/live-staffing/route.ts:33	REV	this-hour revenue
src/app/api/pos/live-staffing/route.ts:40	REV	same-hour baseline
src/app/api/pos/portfolio/route.ts:43	REV	per-venue revenue
src/app/api/pos/pricing-intelligence/route.ts:27	REV	hourly revenue
src/app/api/pos/revenue-comparison/route.ts:13	REV	revenue comparison
src/app/api/pos/sessions/route.ts:70	NET	open-session payment totals (refund rows net, as before)
src/app/api/pos/sessions/route.ts:239	REV	session cash/card totals (session-scoped; refund rows carry no session_id)
src/app/api/pos/shift-reports/staff-hours/route.ts:41	REV	revenue per staff
src/app/api/pos/splits/[id]/pay/route.ts:50	KEEP	pos_sale_splits status, not pos_sales revenue
src/app/api/pos/splits/[id]/route.ts:62	KEEP	pos_sale_splits status, not pos_sales revenue
src/app/api/pos/splits/route.ts:62	KEEP	pos_sale_splits status, not pos_sales revenue
src/app/api/pos/xero-sync/prepare/route.ts:61	NET	daily receipts journal (refund rows net, as before)
src/app/api/pos/xero-sync/route.ts:73	NET	daily receipts journal (refund rows net, as before)
src/app/api/public/instore/chat/route.ts:334	REV	co-purchase volume
src/app/api/public/receipt/[sale_id]/route.ts:31	KEEP	one receipt by id: a refund receipt is a real receipt
src/app/api/public/widget/chat/route.ts:143	REV	best-seller items
src/app/api/recipes/waste-impact/route.ts:40	REV	sales volume (sale ids)
src/app/api/reels/ideas/route.ts:76	REV	7d vs prior revenue
src/app/api/warehouse/ai-order-suggestions/route.ts:72	REV	sales velocity (sale ids)
src/app/api/warehouse/delivery-schedule/route.ts:64	REV	sales velocity (sale ids)
src/app/dashboard/cash-flow/page.tsx:99	REV	client filter over /api/pos/sales (server already returns completed)
src/app/dashboard/cash-flow/page.tsx:185	REV	client filter over /api/pos/sales (server already returns completed)
src/app/dashboard/cash-up/page.tsx:177	REV	client filter over /api/pos/sales (server already returns completed)
src/app/dashboard/staff/page.tsx:558	REV	client filter over /api/pos/sales (server already returns completed)
src/app/pos/sales/page.tsx:90	KEEP	UI action gating: a voided sale cannot be voided/refunded again
src/app/pos/void/page.tsx:32	KEEP	voidable-sales search list, not a total
src/components/pos/SaleDetailDrawer.tsx:201	KEEP	UI action gating: a voided sale cannot be voided/refunded again
src/lib/agents/inventory-financing-agent.ts:206	REV	revenue
src/lib/agents/inventory-financing-agent.ts:245	REV	sales velocity (sale ids)
src/lib/agents/inventory-financing-agent.ts:315	REV	historical revenue
src/lib/agents/inventory-financing-agent.ts:664	REV	December revenue
src/lib/agents/menu-engineering-agent.ts:84	REV	sales volume (sale ids)
src/lib/agents/proposal-council.ts:640	REV	today revenue
src/lib/agents/proposal-council.ts:641	REV	yesterday revenue
src/lib/agents/reorder-agent.ts:78	REV	sales velocity (sale ids)
src/lib/agents/reorder-agent.ts:110	REV	sales velocity (sale ids)
src/lib/agents/waste-elimination-agent.ts:125	REV	units sold
src/lib/agents/waste-elimination-agent.ts:365	REV	units sold
src/lib/agents/waste-elimination-agent.ts:436	REV	units sold
src/lib/aria-tools.ts:820	REV	Ask query tool default for sales rows (no explicit status)
src/lib/aria/agents/rostering-agent.ts:47	REV	day/hour revenue averages
src/lib/aria/answer-council.ts:677	KEEP	cache epoch: newest sale of any live status invalidates the council cache (broader is the point)
src/lib/aria/ask/business-context.ts:167	REV	today revenue
src/lib/aria/ask/business-context.ts:168	REV	week revenue
src/lib/aria/ask/business-context.ts:169	REV	month revenue
src/lib/aria/ask/business-context.ts:184	REV	top items
src/lib/aria/ask/business-context.ts:197	REV	recent transactions shown as sales
src/lib/aria/ask/business-context.ts:219	REV	last month revenue
src/lib/aria/context.ts:37	REV	velocity revenue
src/lib/aria/data-quality.ts:30	REV	count of real sales for the data-quality score
src/lib/aria/goal-context.ts:36	REV	week revenue vs target
src/lib/aria/goal-context.ts:37	REV	yesterday revenue
src/lib/aria/hypothesis/counterfactual.ts:55	REV	30d revenue
src/lib/aria/hypothesis/counterfactual.ts:56	REV	7d revenue
src/lib/aria/hypothesis/generate.ts:57	REV	30d sales
src/lib/aria/hypothesis/generate.ts:58	REV	7d revenue
src/lib/aria/open-loops.ts:62	REV	revenue for loop outcome
src/lib/aria/schema-registry.ts:178	REV	completeness-check SQL text for revenue by DOW
src/lib/inventory/avt.ts:83	REV	units sold (theoretical usage)
src/lib/inventory/reports.ts:80	REV	net units sold (returned_quantity already nets returns)
src/lib/inventory/reports.ts:100	REV	units/revenue/margin (returned_quantity already nets returns)
src/lib/loyalty/referrals.ts:77	KEEP	"brand-new member" check: any live sale, held carts included, means not brand new (conservative)
src/lib/loyalty/referrals.ts:108	PARK	referral points award gate (loyalty money) — should be completed; awarding is not changed unattended
src/lib/reports/weekly-data.ts:329	KEEP	suspicious-transaction flags read every live row on purpose
src/lib/reports/weekly-data.ts:333	KEEP	suspicious-transaction flags read every live row on purpose
src/lib/reports/weekly-data.ts:337	KEEP	suspicious-transaction flags read every live row on purpose
src/lib/reports/weekly-data.ts:341	KEEP	suspicious-transaction flags read every live row on purpose
src/lib/reports/weekly-data.ts:347	KEEP	suspicious-transaction flags read every live row on purpose
src/lib/staff/workforce-brain.ts:36	REV	revenue per labour
```
