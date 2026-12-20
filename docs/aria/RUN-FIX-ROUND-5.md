# RUN — FIX-ROUND-5 (autonomous)

Branch `fix-round-5` from `main` = `df7c342`, worktree `/home/claude/wt/round5`. NOT pushed (sprint order: never push).
`npm run build` skipped by sprint order (it is OOM-killed in this sandbox — see RUN-FIX-ROUND-4A/4B).
No DDL. No row edits. Read-only SQL only (project nxfzippunqvqsvkmwtjv).

<!-- SUMMARY (written last) -->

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
