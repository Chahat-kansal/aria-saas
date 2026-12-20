# RUN — FIX-ROUND-5 (autonomous)

Branch `fix-round-5` from `main` = `df7c342`, worktree `/home/claude/wt/round5`. NOT pushed (sprint order: never push).
`npm run build` skipped by sprint order (it is OOM-killed in this sandbox — see RUN-FIX-ROUND-4A/4B).
No DDL. No row edits. Read-only SQL only (project nxfzippunqvqsvkmwtjv).

## SUMMARY (read this first)

**6 phases done, 0 parked whole.** Branch `fix-round-5` from `main` `df7c342` (main has not moved), worktree
`/home/claude/wt/round5`. **Not pushed** (sprint order). Commits: P1 `07165f7` · P2 `55bc893` · P3 `9b7a891` ·
P4 `8c6b067` · P5 `00cf993` · P6 `eb9ff68` · this summary (docs only).
Final tree: tsc 0 · vitest 4,439 green · eval:ask 45/45 pass^5 (floor 45) · canon pass vs main · eslint 0 errors on
changed files. `npm run build` not run (order; OOMs here). AI cost (RULE 11): $1.2003 → **$1.2094 /business/day**.

The three things to know:
1. **Owners can now set trading hours** (Settings → Business Profile → Trading hours, per day, closed days, 12-hour
   AU times, venue time zone). It writes the same `business_hours` rows onboarding seeds; every "Set your trading
   hours" link lands on it. Overnight hours (close after midnight) are refused on purpose — the menu pages can't show
   them. Check it once on a phone: change a day, save, reload.
2. **The in-store poster QR now works** — it carries a live `?t=` token from the existing issuer, so a scan opens the
   chat instead of "Scan the QR in-store". Printed posters still last 5 days (unchanged). Any poster printed from the
   In-store page before this change never worked and should be reprinted.
3. **The Cash flow "Aria says" bug (audit 4's only major)** is fixed at the source: insights are never cut off, never
   show stray `**`, and never contain a link the model wrote; the model is told `/menu/…` is the public shop page and
   products are added at /pos/products. Phones may show the old cached text for up to an hour.

Also: Staff weeks are venue-local (0 shift rows existed, so nothing moves); Price sets page now loads (saving is
honestly disabled — no save route exists anywhere, founder decision); PO prints show the real business name; nine
audit-4 minors and four partly rows fixed (P6 table). Nothing was verified in a browser.

**Listed, not changed:** cash-flow insight revenue uses `!= 'voided'` (RULE 6, money) · menu pages compute open-now
in Sydney time · payroll/leave/bookings UTC-day dates · Inventory insight bar + Custom features "Mine" tab colours ·
small `max_tokens` on other card routes · price-set writes.


---

## PHASE 1 — Trading hours editor in Settings

**Preflight (live, read-only SQL).** `business_hours`: id uuid pk · business_id uuid FK→businesses ON DELETE
CASCADE · day_of_week int NOT NULL CHECK 0..6 (0 = Sunday) · open_time time · close_time time · is_closed bool
default false · created_at · **UNIQUE (business_id, day_of_week)** · idx_bh_business. RLS: "Owner access" (ALL,
owner's businesses) + "Public read" (true). 21 rows / 3 businesses / 0 duplicate days. Sip's live closed day is
`is_closed=true, open_time=null, close_time=null`. **The storage can hold the editor** — no PARK.
Venue zone: `businesses.timezone` (IANA; already read by `resolveBusinessTimezone`, `resolveTimezone`).

**Changes.**
- `src/lib/trading-hours.ts` (new) — pure: normalise `HH:MM[:SS]`, Australian 12-hour labels (`5:30 pm`), 15-min
  options, rows → 7 editor days (Mon-first; a day with no row stays unset, never invented), validation (all 7
  days once, both times, close after open, closed day = null times), Australian zone allowlist (+ the zone the
  business already has).
- `src/app/api/settings/trading-hours/route.ts` (new) — GET/PUT. Owner-only via the canonical
  `resolveOwnerBusinessId` (only returns a business whose `user_id` is the caller; no business id is taken from
  the client) → 403 otherwise. Body through `validateBody` (WALL 11). Upsert of 7 rows
  `onConflict: 'business_id,day_of_week'` — the same table/row shape onboarding provision seeds. Optional
  `businesses.timezone` write (allowlisted, skipped when unchanged). Every Supabase error → 500 with its message;
  saved rows are read back and returned.
- `src/components/settings/TradingHoursEditor.tsx` (new) — per-weekday Closed checkbox + open/close selects
  (Australian labels), time-zone select, its own "Save trading hours" button, load/save errors shown, "✓ saved"
  only after the server says so. Carries `id="trading-hours"` and the `data-tour="set_hours"` anchor.
- `src/app/dashboard/settings/page.tsx` — renders the editor on Business Profile; `?guide=set_hours` opens that
  tab and scrolls to it. The `data-tour="set_hours"` anchor moved off the profile "Save changes" button (which
  never saved hours) onto the editor.
- `src/lib/aria/business-lifecycle.ts` — `TRADING_HOURS_EDITABLE = true`; step href →
  `TRADING_HOURS_HREF = '/dashboard/settings?guide=set_hours'`.
- `src/lib/aria/answer-app-links.ts` — `isAppPath` accepts a plain `?key=value` query (lowercase word chars only)
  so Ask's step link to `…?guide=set_hours` navigates in place instead of opening a new tab as an external link.
  Encoded chars, `:`/`/` in values, fragments, `/api` still refused (tested).
- Copy: `TourSpotlight` tooltip and `tour-steps` narration no longer say "save your business details" (that
  button never saved hours).
- `src/app/api/onboarding/provision/route.ts` — sibling sweep: its `business_hours` insert discarded its error,
  so a failed seed still marked the step done (RULE 7). Now it fails the step.

**Links → editor.** Ask setup step (lifecycle href) ✓ · `SetupGuide.tsx` (already `?guide=set_hours`) ✓ ·
`SetupGuideCard.tsx` (`/dashboard/settings` + `?guide=` + `guideParam`) ✓ · `TourSpotlight.tsx` (keyed by
`data-tour`, anchor now on the editor) ✓ · `SpotlightTour`/`tour-steps` (`href: '/dashboard/settings'` kept —
SpotlightTour compares `pathname === href`, a query would break it; it highlights by `dataTourId: 'set_hours'`,
which is now the editor) ✓.

**Readers still parse what the editor writes (12 readers swept).** till-fraud-watch `hoursVerdict` and
export-watch `isOutsideTradingHours` (closed day → `closed_day`/outside; missing row → unknown — the editor always
writes all 7, so no quiet day is turned into "unknown"); menu pages ×3 (`split(':')`, `!is_closed`); locations page
(`slice(0,5)`); public bookings + pos/business + bookings page (`!is_closed`, `open_time ?? '09:00'`); aria-tools;
counters (onboarding-tour, setup-guide, setup/progress, lifecycle: `count > 0`). Tested against the real
`hoursVerdict` / `isOutsideTradingHours` functions, not a model of them.

**Decision (two plausible implementations).** Overnight trading (close past midnight): till-fraud-watch and
export-watch understand it, but the three menu open-now pills test `open <= now < close` and would show "closed"
all night. The editor refuses close ≤ open with a message naming the day ("use 11:59 pm") rather than write a row
three readers misread. Logged under discovered.

**Tests changed to assert the new behaviour (each file says why):** fix-round-4a-data (step now present AND lands on
a page that has the editor), business-lifecycle, briefing-recs (7 cards, "6 more steps"), setup-period
("0/7 of 7"), eval tasks `setup.no-trading-hours-step` (id kept; now `must` link to the editor) and two step counts
(6 → 7). The eval's `setup_steps` subject now also prints `href`.

**Sibling sweep.** `business_hours` writers: 1 (provision) → error now checked. Readers: 12, all compatible.
`set_hours` links: 6 (Ask lifecycle, SetupGuide ×2, SetupGuideCard, TourSpotlight, tour-steps) → all land on the
editor. `isAppPath` consumers: 2 (AnswerMarkdown, linkify) — linkify's paren regex unchanged.

**Mutation checks — 5 of 5 caught.** flag back to false → 6 red · drop close-after-open check → 2 red · revert
`isAppPath` query → 1 red · route ignores upsert error → 1 red · closed day written as 9–5 → 4 red.

**Gates.** tsc 0 · vitest full green (517 files) · eslint 0 on changed files · eval:ask 45/45 pass^5 (floor 45) ·
canon-rail-guard pass (`--base=main`) · build skipped (order) · hook did not run (no push).

**NOT done.** Not exercised in a browser (the cloud browser is reserved for the running audit; no session here) —
founder check: Settings → Business Profile → Trading hours: change Monday, mark Sunday closed, Save, reload, see it
stick; then the public menu page's open-now pill. Overnight hours not supported (above).

**Discovered.**
- Menu pages (`menu/[slug]`, `menu/[slug]/[menu_key]`, `pos/(fullscreen)/menu`) compute open-now in hard-coded
  `Australia/Sydney`, not the venue zone — off by 30 min to 3 h for SA, NT, QLD (in summer) and WA venues.
  Not changed (customer-facing page, outside this slice).
- `resolveBusinessTimezone` caches 10 min per server instance — a zone change from the editor reaches Ask/brief
  paths within 10 minutes, not instantly.
- `pos_settings.timezone` is still a third copy of the zone (date-au.ts already records this); the editor writes
  `businesses.timezone` only, the column the rail reads.

---

## PHASE 2 — Staff schedule week maths → venue-local dates

**The bug (confirmed, not assumed).** `dashboard/staff/page.tsx` built every week date as
`new Date(ymd + 'T00:00:00')…toISOString().slice(0, 10)` — LOCAL midnight rendered as a UTC date. On a device at
UTC+8…+11 that is always the previous day, so the "Mon–Sun" grid ran Sun–Sat, fetched shifts for Sun–Sat and
"+ add" under "Mon" created a shift dated Sunday. Timesheet windows were sent naive (`…T00:00:00`), which the
server (UTC) reads as UTC midnight, 10–11 h from the venue's midnight. Proven in a test: the old formula run with
`TZ=Australia/Melbourne` returns `2026-12-13` for the week of Mon 14 Dec; under `TZ=UTC` it returns `2026-12-14`
(why the auditor's browser looked right).

**Read-only count before fixing (RULE: report, no backfill, no row edits).**
- `staff_shifts`: **0 rows in production** (as `postgres`, so not an RLS-empty read) → **0 shift rows would appear
  on a different day.** (Had there been rows: for anyone viewing from an Australian device, EVERY row would move
  one weekday-column left-to-right correctly — the date never changed, only the column it was drawn under.)
- `pos_roster_templates.week_starting` (the roster the Schedule tab matches on `week_starting === ws`): 4 rows,
  **all Mondays** (dow 1) — written by `/api/aria/roster`'s `startOfWeekAEST()`. The fixed `ws` is always a
  Monday, so these now match reliably; before, `ws` was the Sunday whenever an AU device loaded before ~10–11 am.

**Changes.**
- `src/lib/staff/schedule-week.ts` (new, composes the rail — no new date implementation): `venueToday` =
  `businessToday(tz, at)`, `mondayOf`/`weekDatesFrom`/`shiftWeek` = calendar maths via `addDaysYmd`,
  `venueDayWindow` = `toAESTStart`/`toAESTEnd` (true UTC instants of venue midnight).
- `src/app/dashboard/staff/page.tsx` — `monOfWeek` removed in favour of `venueMonday(tz)`; Schedule `weekDates`,
  `navWeek`; Roster `weekDates`; Timesheets week + Prev/Next; Labour metrics week; Live "on shift" and Clock widget
  "today"; Performance 7-day timesheet window — all venue-local. Venue zone = `businesses.timezone` from the
  provider row (it selects `*`), null → Melbourne (the rail's default). Query params now URL-encoded ISO instants.
- Sibling sweep, same domain: `staff/timesheets/page.tsx` `getMondayOf` and `staff/roster/page.tsx`
  `getMondayOfWeek` rendered "now" (not midnight) as a UTC date → the previous week's Monday before ~10–11 am on
  an AU Monday. Both now return `venueMonday(tz, d)` (signature kept, `tz` added).

**Server routes unchanged.** `/api/pos/staff-shifts` filters `shift_date` (a `date`) by `from`/`to` YYYY-MM-DD —
now correct dates are sent. `/api/pos/timesheets` does `new Date(param)` — an ISO instant with `Z` parses exactly.
`/api/pos/sales` `since` is a `created_at` gte — now the true instant of venue Monday 00:00.

**Tests.** `schedule-week.test.ts` — every case run with the device zone pinned via `process.env.TZ` to
Australia/Melbourne, UTC and Australia/Perth: Mon–Sun dates, prev/next across a month end, venue Monday at Mon 08:00
AEDT (still Sunday in UTC), Melbourne window instants in AEDT and AEST, the old formula's off-by-one shown, and
source checks on the three pages.

**Mutation checks — 4 of 4 caught.** `weekDatesFrom` back to the old formula → 3 red (Melbourne + Perth device
cases; UTC passes, as expected) · `venueToday` as UTC date → 3 red · staff page reverted to main → 2 red · roster
page reverted → 1 red.

**Gates.** tsc 0 · vitest 518 files / 4,391 green · eslint 0 on changed files · eval:ask 45/45 · canon pass · build
skipped (order) · no push.

**NOT done.** Not exercised on a phone/browser. The first render uses Melbourne until the provider row loads (its
zone is read at mount); the venue Monday differs between AU zones only in the ~3 h around Monday midnight.
**Listed, not changed (not week maths, other screens):** `staff/payroll` default period (1st / 14th via
`toISOString` of "now"), `staff/leave` `todayStr`, `staff/training` CSV filename date — same UTC-day class, ≤ a
morning off on the 1st/today; `dashboard/bookings` `weekStart()` and `components/reports/DateRangePicker`,
`booking/BookingFlow`, `book/[slug]/manage` also build dates from local midnight (bookings domain).

---

## PHASE 3 — In-store poster QR carries a live ?t= token

**Trace of the working flow.** Tokens are issued by `ensureActiveToken()` (lib/kiosk/tokens.ts: newest active,
unexpired `instore_kiosk_tokens` row, else mint a 5-day one) through `GET /api/dashboard/kiosk-share`
(`withBusinessContext`, owner-scoped). A scan of `/in-store/<id>/welcome?t=<token>` (or `/in-store/<id>?t=`)
redirects to `/api/public/instore/session`, which redeems with `validateToken()` (business + token + active +
unexpired) and sets the signed `ariakiosk_<id>` cookie (7 min). Without `?t=` the page renders "Scan the QR in-store".
The Share page already built `…/welcome?t=<token>`; the **In-store page's QR, poster, URL and "Open kiosk" used the
bare `/in-store/<id>`** — the QR pointed at itself.

**Changes.**
- `src/lib/kiosk/kiosk-url.ts` (new) — `kioskEntryUrl(bid, token)`: the Share page's exact entry
  (`https://ariaos.site/in-store/<id>/welcome?t=<token>`), or **null** when there is no token. Never invents one.
- `src/app/dashboard/in-store/page.tsx` — fetches `/api/dashboard/kiosk-share` (the existing issuer) alongside
  config/insights; pairs the token only with the business it was issued for; QR/Download/Print/URL/Open all use
  `kioskEntryUrl`. No token → no QR (download/print stay disabled), a red "couldn't create today's kiosk code — don't
  print a poster until the QR shows". Adds the Share page's 5-day reprint line and ≤2-day expiry warning; the
  "bookmark this on a tablet" line now points to the Share page's tablet link (`?key=`, 30-day) — the poster URL
  expires, so bookmarking it on a tablet was itself a dead end.
- `src/app/dashboard/share/page.tsx` (sibling) — its `kioskUrl` fell back to the token-less `/welcome` URL whenever
  the token failed to load (same self-pointing QR). Now `kioskEntryUrl` → empty → QR not drawn, Copy/Download/Print
  disabled, "Loading today's kiosk code…".

**Validation not weakened.** `tokens.ts`, the session route and the cookie signer are untouched. Test drives the
real session route: live token → 307 to `/in-store/<id>/welcome` + `ariakiosk_<id>` cookie; forged token → no cookie.

**Mutation checks — 3 of 3 caught.** URL without the token → 2 red · In-store page reverted to main → 1 red ·
`validateToken` weakened to accept any token → 1 red.

**Sibling sweep.** `in-store/${` URL builders outside the kiosk itself: 2 → both now through `kioskEntryUrl`. The
poster's printed caption `ariaos.site/in-store/<8 chars>…` is text, not a link (row 35's UUID display stays parked).

**Gates.** tsc 0 · vitest 519 / 4,399 · eslint 0 errors (3 pre-existing `<img>` warnings, same count on main) ·
eval 45/45 · canon pass · no push.

**NOT done.** Not scanned with a phone. Founder check: In-store → the URL under the QR ends `?t=…`; scan it → chat
(or the Scan-and-go chooser), not "Scan the QR in-store". `ensureActiveToken` discards its read error (falls through
to minting) — listed, not changed (kiosk token issuer; works, just mints an extra token on a read failure).

---

## PHASE 4 — Dead GETs: /pos/price-sets and the purchase-order print

**`/pos/price-sets` → `/api/pos/price-sets` (no such route).** Grep: **no route anywhere serves `pos_price_sets`**
(GET or write). The only reader is the product editor, which reads it directly under RLS
(`pos/products/[id]/edit`: `supabase.from('pos_price_sets')…eq('business_id', bid)`; policy `own_price_sets` = the
owner's businesses — read live). Live: 1 row / 1 business.
- READ → that same owner-scoped direct read, limited to the six columns the page shows, filtered to the active
  business, error shown in red (RULE 7) instead of an empty list.
- WRITE (Create / Update / Delete) → **no write path exists**; adding one is a new data API and Delete is a
  deletion (PARK class). So the page says plainly *"Creating, editing and deleting price sets can't be saved yet —
  nothing you enter here would be kept"*, and the buttons are disabled behind `PRICE_SETS_WRITABLE = false`. The
  write code is kept, not deleted (RULE 0), for the day a route ships. Empty state no longer says "Create one above."

**`/print/purchase-order/[id]` → `/api/business/profile` (no such route).** Every printed PO fell back to "Your
Business" with no ABN. → `/api/settings/business` (existing, owner-scoped via its own getBid, GET returns
`{ business: { name, abn, … } }` — the shape the page already reads as `bizData.business?.name/abn`). `email` is not
in that route's select, so it stays null (as before) — not widened.

**Mutation checks — 2 of 2 caught.** price-sets page reverted → 2 red · PO page reverted → 2 red.
**Sibling sweep.** Only these two dead GETs were listed by 4B's sweep; 0 new found in these two files (every
remaining `/api` fetch in the PO page resolves to a route file — asserted).
**Gates.** tsc 0 · vitest 4,403 green · eslint 0 · eval 45/45 · canon pass · no push.
**NOT done.** Price-set writes (needs a route + a deletion decision → founder). Not checked in a browser.

---

## PHASE 5 — MAJOR U1 (phone audit 4): Cash flow "Aria says" showed a cut-off, unpaired-bold, wrong-URL line

Added by the coordinator mid-run (audit 4: `/home/claude/reports/Phone audit fourth pass.md`).

**(a) Truncation.** `page-insight` `callClaude` `max_tokens: 80` → **200** (fits a full 1–2 sentence answer). Every
reply now goes through new `src/lib/aria/insight-text.ts` `finishInsight()`: markdown stripped, then **only complete
sentences** are kept (a `.`/`!`/`?` followed by a space or the end — `A$4.20` and `ariaos.site` are not sentence
ends), and **any sentence carrying a model-written URL or app path is dropped**. Nothing complete left → `null`
(the card already renders null as "no insight"; never a fragment). Text is read by block type, not `content[0]`.
**RULE 11:** entry `fix_round_5_page_insight_max_tokens_200` — AI as-is **$1.2003 → $1.2093 /business/day**
(+$0.009 mid; low +$0.0023, high +$0.036), via `npx tsx scripts/ai-cost-model.ts`.
**(b) Unpaired markdown.** `markdown-lite.ts` `stripMarkdownToPlainText` now also drops leftover `**`/`__`, a lone
`*` hugging a word, and every stray backtick (after the paired strips, so paired behaviour is unchanged).
**(c) Wrong URL.** `get-business-context.ts` adds `menu_url_note` (RULE 19 — the fact): menu_url is the PUBLIC
customer page, read-only, not where the owner adds anything; products are added at Products (`/pos/products`),
online ordering at `/dashboard/pos/online`. The card's action link is the route's own `link` through `insightAction`
(cash-flow → its own page → "Ask Aria what to do"), and finishInsight removes any model-written link from the text.

**Cache note.** AriaSays caches an insight in `sessionStorage` for 1 h, so a phone that already holds the bad text
keeps it until the tab's session ends or the hour passes. Not cleared remotely (no mechanism; listed).

**Test for a truncated, unpaired-markdown reply:** `insight-text.test.ts` uses the audit's exact string → only
"…so the first sale can be rung up." survives; also fragments → null, money figures intact, link sentences dropped,
unpaired markers stripped, route/context source checks. `fix-round-4a-markdown.test.ts` rewritten to assert the
new source strip (it asserted the old `stripMarkdownToPlainText(msg.content[0]…)` line).

**Mutation checks — 3 of 3 caught.** markdown-lite reverted → 1 red · sentence trim removed → 4 red · cap back to
80 → 1 red.

**Sibling sweep.** Small `max_tokens` on text that reaches a card: `price-intelligence` (60), `deliverables.ts:910`
(60), `query-agent` (80), `sms-draft` (100), `barcode-lookup` (100) — **listed, not changed** (other surfaces; the
SMS draft is message wording). Classifiers (`abuse-guard` 5, `privacy-guard` 60, `health/deep` 1) are not prose.
`menu_url` consumers: 1 (the context) — note added beside it.

**Gates.** tsc 0 · vitest green (full run 4,413 after the test rewrite) · eslint 0 · eval 45/45 · canon pass.

**Discovered (not changed).** The cash-flow branch's revenue read uses `.neq('status', 'voided')` — RULE 6 says
`= 'completed'` (it counts drafts and refunds). Money figure → listed for a money slice, not changed here.

---

## PHASE 6 — Phone audit 4 minors (U2–U10, T7) and partly rows (33, 38, 60, N20)

| row | fix | file(s) |
|---|---|---|
| U2 Reels "from your POS data" | ideas route returns additive `has_pos_data` (any 7-day sales or top products); label reads "from your POS data" only when true, "no sales recorded yet — general ideas" when false. Prompt now states empty inputs as facts (RULE 19: "no customer reviews recorded, so no 'what our customers are saying'"; "no sales in 7 days, no best-seller") instead of `[]`. RULE 11 entry `fix_round_5_reel_ideas_empty_facts` (+$0.0001/biz/day mid). | api/reels/ideas, dashboard/reels |
| U3 Studio café wording | vertical-copy gains `studioPromoLabel/Prompt` + `studioImagePlaceholder`: retail → "Flash Sale" + shelf-display placeholder; café keeps Happy Hour; restaurant keeps the BBQ prawns line. Studio renders through `useVerticalCopy`. | lib/industry/vertical-copy, dashboard/studio |
| U4 Deliveroo in AU | new `lib/delivery/platform-availability.ts`: Deliveroo not offered to ADD/IMPORT when `businesses.country` is AU/unset; offered elsewhere and kept for an AU business that already has a Deliveroo connection. `PLATFORMS` entry and `pInfo()` unchanged, so existing orders keep their label. | dashboard/delivery |
| U5 /pos Avg basket A$0.00 | "—" with 0 transactions. | pos/page.tsx |
| U6 terminal "Inventory" | "Products", plus an "Open Products →" link (additive; copy/link only — no sale-path code touched). | terminal/layouts/EmptyLayoutState |
| U7 "Leak profile is stable" with no data | strip hidden when trend is 0 AND there are 0 sales in the window (the "Not enough data yet" card explains). | dashboard/profit-leaks |
| U8 current device "last seen yesterday" | **Cause:** in the sightings fallback, a sighting is recorded at most once per 24 h per device+place (`RECORD_DEDUPE_HOURS`), and the list never knew which row was the caller. GET now derives the request's own device/location keys (same `deviceKey(parseDevice(UA))`/`locationKey(readGeo)` the beacon records) and `sightingsToView` marks that row THIS DEVICE with `last_active = now`. Live-sessions path unchanged. | lib/security/sessions, api/account/security/sessions |
| U9 MM-DD chart dates | `auDayMonth()` ("12-15" → "15/12") on AI usage axis, tooltip and text list, and Community range ends. The API value is unchanged (display only — no response-shape change). | lib/ui/usage-chart, settings/ai-usage, community/CommunityAnalytics |
| U10 "One plan, every morning" | subtitle drops "every morning" when `council.scheduled === false`. | dashboard/agents |
| T7 ⌘K pre-selects an old thread | list order now answer → pages/actions → past threads → shortcuts → Ask; Enter on a page query opens the page. | components/aria/AriaCommandBar |
| 33 Kounta "Coming soon" | "Not available yet" + "can't be connected yet — waiting on Lightspeed's API approval. Until then, bring your products in with the CSV import below." | dashboard/integrations |
| 38 Marketer empty state | both Marketer empty states now say Aria writes from "the products and sales you have in Aria — add products…". | community/marketer, community |
| 60 booking slug on retail | retail copy labels it "(only if you take bookings)" + "Most shops can leave this blank…"; Share checklist row "Only if you take bookings — set it up". Nothing removed (retail's sidebar does include Bookings). | settings/business, share, vertical-copy |
| N20 off-palette | terminal "Scan customer cart" lime → forest/sage (style-only str_replace) · Cash flow "Connect bank" blue → sage · Community "Aria Marketer" purple → sage · Marketer + Winback accent constant purple → sage (Winback's 7 purple rgba tints too); white-on-sage buttons switched to dark text for contrast. **Not done:** Inventory insight bar and Custom features "Mine" tab (not located by grep in this pass — listed). | as named |

**Tests.** `src/lib/fix-round-5-minors.test.ts` (20 tests: pure checks for platform availability, sightings marking,
day-month, vertical copy; source checks for the rest). `vertical-copy.test.ts` (retail strings carry no café words)
passes with the new fields.
**Mutation checks — 5 of 5 caught** (each file reverted to main → 1 red): sessions.ts · AriaCommandBar · delivery
page · /pos page · Studio page.
**Gates.** tsc 0 · vitest 4,439 green · eslint 0 errors (19 warnings, all pre-existing `<img>`/hook-deps classes in
untouched lines) · eval 45/45 · canon pass.
**NOT done.** Nothing seen in a browser/phone. AI cost after P5+P6: $1.2094/biz/day (main $1.2003).
