# RUN — MOBILE-CHECK-2 (19 Dec 2026)

Fixes for the founder's live mobile check of the logged-in app (www.ariaos.site at ~500px wide,
real owner account, business "My Business", no sales data). Local commits only — not pushed.

## Summary

4 of 4 fixes done, 0 parked, 4 local commits (c486af4 F1 · 368c177 F2 · c297d63 F3 · F4 = this
commit). Not pushed (coordinator instruction). `npm run build` NOT run (sandbox memory: an OOM kill
already happened during vitest; tsc 0 + full vitest green on every commit).

Three things to know:
1. **Briefing sheet** now auto-opens at most once a day per business and reuses a day cache; its
   loading state is a small closable pill on phones; a 25 s timeout never leaves a sheet up; duplicate
   / mis-buttoned / token-leaking cards are cleaned client-side. The *server* still generates them
   that way — four server changes are listed under F1 for a follow-up.
2. **Ops alerts** (`system_health`, 7 pending rows incl. "Briefing pipeline stalled") are now hidden
   from all 8 owner read sites — including Ask Aria's answer context. **No admin surface lists them
   yet** (decision needed).
3. Nothing here was verified in a browser at 500 px — please re-check on the phone.

---

## F1 — Daily Briefing sheet

**Files:** `src/lib/aria/briefing-display.ts` (new, pure), `src/lib/aria/briefing-display.test.ts`
(new, 22 tests), `src/components/dashboard/DailyBriefingModal.tsx`.

| live finding | fix |
|---|---|
| (a) half-screen skeleton sheet for ~60 s, no close | mobile loading state is now a small bottom-left pill "Preparing your brief…" with a close (clear of the Aria button); desktop keeps the corner skeleton card, now with a close. Closing aborts the fetch. |
| (b) `load()` re-ran on every dashboard navigation (incl. the legacy POST `force_refresh:true` AI fallback) | `decideBriefingMount()` — automatic open at most **once per local day per business** (`aria_briefing_autoopened_<biz>_<day>`); the day's prepared recs are cached (`aria_briefing_cache_<biz>_<day>`, versioned JSON, every localStorage access in try/catch) and reused. The header "Briefing" button (`showAriaBriefing`) and the error-state Retry pass `{force:true}` and always fetch fresh. The attempt is marked even if it times out or is closed, so a slow day never re-hammers the API on each navigation. |
| — "Remind in 2 hours" relied on the re-fetch | kept working: the time is also stored locally (`aria_briefing_remind_at_<biz>`); the first navigation after it reopens today's cached brief. The server PATCH is unchanged. |
| (3) no client timeout | 25 s `AbortController` (`BRIEFING_CLIENT_TIMEOUT_MS`); on timeout no sheet, a closable pill says it'll be ready from the Briefing button (auto-hides after 12 s). Timer cleared in `finally` on every exit path. |
| (c) 4 near-duplicate "verify whether the shop was open / staff present / payment outage" cards | `dedupeRecommendations()` — content-word tokens (stopwords, light stemming, a small synonym map: confirm/check→verify, store/venue/café→shop…), similarity = max(Jaccard, overlap coefficient when the smaller card has ≥5 words), threshold 0.6; keeps the highest priority (ties: first seen). Test: the four live-shaped cards collapse to one; two different sales cards sharing vocabulary do not. |
| (c) leaked `known_unknowns` | `humaniseInternalTokens()` — known internal names mapped to owner words (`known_unknowns` → "things Aria can't verify", `pos_health` → "POS health", `INSUFFICIENT_SAMPLE` → "not enough data yet"…); any other snake_case / UPPER_SNAKE de-underscored; URLs/paths/emails untouched; idempotent. |
| (c) "Win them back" / "Start campaign" on a verify card | `fitActionToRec()` — only when the action is a doing-action (winback/campaign/promotion/review_reply/reorder) AND the text is fact-finding (verify, confirm/check whether, was the shop open, staff present, payment outage, can't verify…) → neutral "View details" opening Ask Aria on that card. Every other rec is returned unchanged (same object). |
| (7) footer covered by the Aria "A" button / 🧠 button | mobile footer bottom padding `calc(92px + safe-area)` lifts "Remind / Dismiss for today" above the A button (52 px at bottom 24); mobile sheet z-index raised to 1300 (desktop unchanged at z-50) so the sheet + backdrop sit above the 🧠 trigger (z 1200, bottom 180) that overlapped the card list; mobile list height now `calc(100dvh - 380px)` so the padded sheet still fits the screen. |

**Pipeline:** every successful load path now goes through one `finish()` → `prepareBriefingRecs()`
(humanise → fit action → de-dupe) → cache → open. The 800 ms open delay, the empty "Aria is ready"
state, 401/429 auth stop, legacy `dismissed_at` / `remind_at` handling and every action route are
preserved.

**Sibling sweep:** `showAriaBriefing` callers — 3 (DashboardShell ×2, ask-aria/classic ×1); all go
through the event handler, which now forces a fresh load, so no caller change needed. Existing
snake_case-humaniser / rec-dedupe helpers in `src/lib`: 0 found (searched `humani[sz]e`, `snake`,
`jaccard`, `dedup`), so no fourth copy was written. Other surfaces rendering briefing recs: 0 (only
this modal consumes `/api/aria/briefing` recommendations client-side).

**Mutation check:** (i) removed the de-dupe `continue`, the fact-finding guard, and the
auto-opened branch → **6 tests red**; (ii) made `humaniseInternalTokens` a no-op → **3 red**.
Restored → 22/22 green.

**Gates:** `tsc --noEmit` 0 · eslint clean (3 files) · canon-rail-guard pass (`git add -N`) ·
full vitest 350 files / 2967 tests green · hook: n/a (not pushed).

**NOT done, and why:**
- No browser verification at 500px in this session (no logged-in browser in this run). The founder
  should check: first dashboard load of the day shows the pill, not a half sheet; navigating to Ask
  Aria does not re-show it; "Dismiss for today" is tappable above the A button.
- Server prompts / `/api/aria/briefing` unchanged, per instruction. What I would change there:
  1. `buildBriefingRecs()` assigns actions from `detectCategory()` keyword matching and, in the
     final_briefing fallback, round-robins categories (`revenue, customers, stock, marketing`) —
     that is the source of "Win them back" / "Start campaign" on verify cards. Fact-finding items
     should map to a neutral action server-side.
  2. Consensus + per-brain + contested + fallback items are pushed without any similarity check,
     so the same "verify the shop was open" point arrives from 3–4 brains. De-dupe server-side.
  3. The council prompt exposes `known_unknowns` / `business_health` / `pos_health` by name
     (`answer-council.ts` ~L996/L1004); the brief text should be told to phrase these for owners.
  4. The legacy POST `/api/aria/daily-briefing` with `force_refresh:true` is a fallback that runs
     an AI call from a client mount; consider a server-side once-per-day guard too.

---

## F2 — Ops alert shown to the owner in Ask Aria

**Source:** `src/app/api/cron/aria-health-monitor/route.ts` `buildRedTitle()` — the wiring monitor
upserts every RED per-business check into `aria_actions` (category `system_health`, source
`cron:aria-health-monitor`), the same table every owner surface reads "pending decisions" from.

**Preflight — how alerts are scoped (production, 19 Dec 2026):** 97 `system_health` rows, all from
that one source (7 pending / 86 expired / 4 dismissed) across 5 checks: `briefing_table_writes_24h`
(31), `pending_aria_actions` (48), `headless_sales` (9), `payments_coverage_pct` (5),
`total_amount_drift` (4). All recommendations are engineering instructions. `aria_actions.category`
is nullable (0 nulls of 546). No other source in `aria_actions` is an ops source. System-level
(business_id null) RED checks go to `support_tickets` → `/admin/support`; there is **no admin
surface that lists the per-business `system_health` rows** — they remain in `aria_actions` and
`aria_wiring_health_checks`.

**Fix:** new canonical `src/lib/aria/ops-alerts.ts` (`OPS_ALERT_CATEGORIES`, `isOpsAlert()`,
`OWNER_VISIBLE_ACTIONS_OR = 'category.is.null,category.not.in.(system_health)'` — keeps NULL
explicitly). Applied as `.or(OWNER_VISIBLE_ACTIONS_OR)` to the 8 owner-facing read sites (7 files):
`ax-context.ts` (Awaiting-you notices + badge count), `/api/aria/live-intelligence`,
`/api/aria/pending-insights`, `/api/aria/actions` GET, `ask/business-context.ts`, `aria/context.ts`,
`get-business-context.ts` (the last three feed Ask Aria's answer context, so Aria would otherwise
still talk about the stalled pipeline). The writer is unchanged.

**Proof against production (SQL equivalent of the filter):** pending rows 38 → owner-visible 31;
"Briefing pipeline stalled…" rows visible after filter: **0**.

**Sibling sweep:** `from('aria_actions')` reads across `src` — 8 owner reads with no category/source
scope (all fixed); by-id reads (`actions/[id]`, `insights/[id]/*`, notice lookup), writers, and
category-scoped reads (`workforce-insights` = staff/workforce_brain, `signal-runner`, `open-loops`/
`event-emitter` = executed only) left alone. Client-side `aria_actions` reads: 0. Other ops-alert
text in code ("Check the … cron", "[Wiring]", "pipeline stalled"): 0 outside the monitor and
comments. **Sibling ops alerts reaching owners: 1 source / 5 check types / 7 currently pending rows
— all now hidden.**

**Mutation check:** removed the `.or()` from ax-context's notice list and emptied
`OPS_ALERT_CATEGORIES` → **3 tests red**; restored → 10/10. (The rail half is a presence check;
the semantics are proven by the pure tests + the production SQL count above.)

**Gates:** tsc 0 · eslint clean · canon rail pass · full vitest 352 files / 2987 tests green.

**NOT done, and why:** no admin/ops surface was built for per-business `system_health` rows (out of
scope; would be new UI). Suggest `/admin` lists `aria_wiring_health_checks` reds, or the monitor
opens a `support_tickets` row per business as it already does for system-level checks — that is a
writer change and was not made. Response shape of `/api/aria/actions` and `/pending-insights` is
unchanged (fewer rows, same fields).

---

## F3 — Duplicate sidebar links

**Source:** `src/components/dashboard/Sidebar.tsx` builds sections from three lists — the hard-coded
Overview list (incl. Invoices), the industry config's sidebar keys via `ALL_ITEMS[key].section`
(Invoices → Revenue, Parcel tracking → Operations) and `ALWAYS_SECTIONS` (Parcel tracking → Growth)
— and only de-duplicated *within* a section.

**Fix:** new pure `src/components/dashboard/sidebar-nav-dedupe.ts` `dedupeNavSections()`, applied
once after the sections are built: an href in more than one *rendered* section is kept in exactly
one — `NAV_HOME_SECTION` (`parcel-tracking → Operations`, `invoices → Revenue`) where that section
holds it, else the first rendered section. Removal only happens when another copy remains visible
(an industry without Revenue → Invoices still gets the Overview link). Sections not in
`SECTION_ORDER` (e.g. `Inventory`, which the sidebar never renders) are ignored. The source lists
were left untouched, so the always-on guarantee still holds for industries that lack an item.

**Sibling sweep:** a one-off script parsed `ALL_ITEMS` (80 keys) + `ALWAYS_SECTIONS` (18) + the
Overview list and resolved every industry config: duplicate hrefs across sections = **2**
(`/dashboard/invoices` Overview+Revenue, `/dashboard/parcel-tracking` Operations+Growth) for
cafe/restaurant/retail/liquor/bar/bakery; no others (Finance and Xero sync are in ALL_ITEMS but in
no industry sidebar list, so they appear once). The runtime helper also covers any future collision.

**Mutation check:** (i) helper returns sections unfiltered → **3 red**; (ii) removed the
`invoices → Revenue` home → **2 red**. Restored → 5/5.

**Gates:** tsc 0 · eslint clean · canon rail pass · full vitest 355 files / 3008 tests green.

**NOT done:** not checked in a browser. Labels, order and icons unchanged.

---

## F4 — Weather said twice in "Today's business plan"

**Source:** `src/app/api/aria/business-brain/route.ts` (daily mode) prefixes the summary with
`It's ${temp}°C and ${condition} in ${city} today — ${business_impact}`, and
`get-weather-context.ts computeBusinessImpact()`'s mild-day fallback is itself
"Mild conditions today (19°C, cloudy) — no significant weather impact expected." (its hot-day line
also repeats the temperature). Rendered by `MorningCommandCentre.tsx` (`data.summary`).

**Fix:** new pure `src/lib/aria/weather-opener.ts` `composeWeatherOpener()` — same opener, but the
impact has any restatement of the reading stripped (`Mild conditions[ today] (…) — ` prefix and
`(NN°C)` parentheticals). Live case now reads: "It's 19°C and cloudy in Melbourne today — no
significant weather impact expected." Route uses it in place of the inline template literal;
response shape unchanged (`summary` string). `computeBusinessImpact()` and `signals/weather.ts` text
untouched.

**Sibling sweep:** `business_impact` consumers — 1 (this route). "Mild conditions" composers — 3
(`get-weather-context.ts`, `signals/weather.ts`, `pos-chat` prompt label): only the first is ever
prefixed by an opener; the helper also handles the `signals/weather.ts` wording. 0 other openers.

**Mutation check:** removed the mild-prefix strip → **2 red**; restored → 6/6.

**Gates:** tsc 0 · eslint clean · canon rail pass · full vitest 357 files / 3022 tests green (the
sandbox OOM-killed one process during this run; the suite still reported all green).

**NOT done:** the hot-day case reads "— Hot day — cold drinks…" (temperature no longer repeated,
two dashes remain); left as is rather than rewriting weather advice wording. Note for a later
sprint (GROUNDING-TEETH): `computeBusinessImpact()` / `signals/weather.ts` assert unmeasured figures
("foot traffic down 20–40%", "reduce production by 20%") — not touched here.
