# RUN — MOBILE-CHECK-2 (19 Dec 2026)

Fixes for the founder's live mobile check of the logged-in app (www.ariaos.site at ~500px wide,
real owner account, business "My Business", no sales data). Local commits only — not pushed.

## Summary

_(filled in at the end of the run)_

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
