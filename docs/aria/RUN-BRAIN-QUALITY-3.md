# RUN — BRAIN-QUALITY-3 (19 Dec 2026)

## Summary (read this first)

- **Phases:** 4 done, 0 parked. Commits are local only (not pushed — coordinator instruction).
- **⚠ `npm run build` could NOT complete on this box** — killed by the kernel for memory three times
  (SIGKILL / exit 137, 7 GB box; prior runs record the same). Gates that DID run green on the final tree:
  full `tsc --noEmit` (0 errors), full `vitest` (360 files), eslint on every touched file, canon-rail-guard.
  **Run `npm run build` before these commits are pushed.**
- **Root cause fixed (RULE 19):** the brain had no fact saying the business had **never traded**, and
  its known-unknowns list began *"Whether the shop was physically open today"*. A brand-new owner
  (0 products, 0 staff, 0 sales ever) was therefore interrogated about opening hours. There is now
  ONE computed lifecycle fact (`setup` / `early` / `trading`) with the concrete missing setup steps,
  fed into every council turn (Ask Aria + Daily Brief), the morning cron, Ask chips and the panel.
- **Three things to know:**
  1. A business in `setup` now gets a deterministic **setup coach** as its Daily Brief — no model
     call, $0, one card per missing step linking to the real page. The council still runs for
     `early`/`trading`.
  2. Date/time is now a computed fact: venue-local date, weekday, **AEDT/AEST label for the date**,
     and days-until for Christmas etc. The "4 days before Christmas" (was 6) and "05:01 AEST" (was
     AEDT) class is no longer left to the model.
  3. **Not verified through a live model call or a browser** — no `.env.local`/session in this
     sandbox. The SQL-level facts were checked against production; the pure logic is unit-tested
     with mutation checks. The Ask Aria answer text after the fix is **unverified** (see "what the
     founder must check").

---

## Live evidence (production, read 19 Dec 2026)

| business | completed sales | trading days | products | staff | hours | target |
|---|---|---|---|---|---|---|
| My Business (`324375ca…`, created 13 Dec) | 0 | 0 | 0 | 0 | 0 | 0 (unset) |
| Sip Café | 1,802 | 80 | 74 | 4 | 7 | 0 (unset) |

`staff_members` has **no `is_active` column** (has `status`, CHECK `active|on_leave|terminated|probation`).

### Where the ~50 s went (f) — measured from `aria_ai_calls`, My Business, 18:46 AEDT

| step | time | evidence |
|---|---|---|
| two intent classifiers (`intent_classifier`, `aria_intent_classifier`) | ~1.3–1.8 s each | 18:46:24 |
| **context assembly before the advisors start** (business context, health signals, goal context, memories, quality) | **~12 s** | classifiers done 18:46:24 → first advisor started ≈18:46:36 |
| 4 Haiku advisors in parallel (slowest) | 11.1 s | `council_risk` 11,148 ms |
| synthesis (Haiku for this turn) | 7.0 s | `council_synthesis` 6,985 ms, 9.5k in / 612 out |
| router total (server) | **36.8 s** | `ask_aria_router` latency_ms 36,770 |
| remainder to ~50 s on screen | ~13 s | not logged: request admission/auth before routing + stream/render + post-turn memory extraction (`memory_extractor` 935 ms at 18:47:26) |

**Contention, same minutes:** the Daily Brief ("Analyse this business…") ran a FULL council
(4 Haiku + Sonnet synthesis, ~19–20 s each) **five times between 18:41 and 18:47** — the modal
re-loading on dashboard navigation (being fixed by the parallel MOBILE-CHECK-2 worker). Those runs
competed with the Ask turn for the same provider capacity. For a `setup` business the brief no
longer calls a model at all (P3).

**Not changed (no model/price change without its own decision):** the two serial-ish classifiers and
the 12 s pre-advisor context assembly are the biggest controllable chunks. Candidates for a
latency sprint: run the two intent classifiers as one; start the advisors on the already-built
business context while the slower memory/quality reads finish.

---

## PHASE 1 — the lifecycle + venue-clock facts

- **files:** `src/lib/aria/business-lifecycle.ts` (new), `src/lib/aria/venue-clock.ts` (new),
  `src/lib/date-au.ts` (+`zoneAbbreviation`, `zoneOffsetMinutes`, `ymdDiffDays`),
  `src/app/api/setup/progress/route.ts` (migrated onto the reader), 2 test files.
- **preflight / N-copies:** searched for existing helpers. Found: the setup-guide counts inline in
  `/api/setup/progress` (the only copy → migrated onto `readLifecycleCounts`, so the checklist and the
  brain read one source); timezone rail `date-au.ts` (`businessNow`, `todayAEST`) + `business-timezone.ts`
  (`resolveBusinessTimezone`) + `greeting.ts` (`currentGreeting`) — all REUSED, nothing re-implemented;
  holidays `external-apis.ts AU_HOLIDAYS_2026` — reused (fixed-date occasions also projected into the
  next year because that table ends on 31 Dec 2026).
- **bug fixed in passing:** `/api/setup/progress` counted staff with `.eq('is_active', true)` — no such
  column; the error was discarded, so "Invite a staff member" could never auto-tick. Reader uses
  `status <> 'terminated'` and THROWS on any read error (a false zero would tell a trading business it
  never sold).
- **stage rule:** setup = 0 completed sales ever; early = < 30 sales or < 14 distinct venue-local
  trading days; trading otherwise. Trading days counted from the earliest 1,000 sales (lower bound flagged).
- **mutation checks:** `<= 0` → `< 0` in classify: 3 red. Zone label forced to numeric: 5 red.
  `ymdDiffDays` off by 2: 4 red.

## PHASE 2 — feed the facts to the brain (single injection point)

- **files:** `src/lib/aria/health-signals.ts`, `src/lib/aria/answer-council.ts`,
  `src/app/api/cron/generate-briefings/route.ts`, test `health-signals-lifecycle.test.ts`.
- `computeHealthSignals` (already consumed by the council for BOTH Ask Aria and the Daily Brief, the
  morning cron, the manager agent and `/api/owner/ask`) now carries `business_lifecycle` and
  `venue_clock`, and `pos_health.last_sale_recorded_local` / `last_sync_local` ("today at 5:01 pm AEDT").
- `known_unknowns` is stage-aware: in `setup` it no longer contains "whether the shop was open today";
  its one entry is whether the business trades outside Aria (which the import/connect steps answer).
- DOW bucketing moved off a fixed +10 h onto the venue zone (was wrong for 23:00–24:00 AEDT sales).
- Weather "as of" now venue-local, was a UTC `HH:MM`.
- The council's `diagnosticPointer` gains three computed lines (VENUE_CLOCK / BUSINESS_STAGE /
  SETUP_STEPS_REMAINING); `current_week_revenue` label says the real zone label, not literal "AEST".
- New fields are OPTIONAL in the type (a hand-built fixture in `scripts/verify-manager-agent.ts` failed
  tsc otherwise); `computeHealthSignals` always sets them.
- **RULE 11:** council advisors + synthesis +~900 input tokens/call, suggestions +60.
  `npx tsx scripts/ai-cost-model.ts`: **$1.0439 → $1.0557 /business/day** (+$0.0118). Setup businesses
  no longer run the briefing council at all (~$0.07 per brief saved, not modelled).
- **mutation:** setup branch of `knownUnknownsFor` disabled: 1 red.

## PHASE 3 — Daily Brief: setup coach + server-side de-dup + priority consistency

- **files:** `src/lib/aria/briefing-recs.ts` (new), `src/app/api/aria/briefing/route.ts`, test.
- `setup` → deterministic coach (response additive: `setup_mode: true`, `stage`). Lifecycle read
  failure falls through to the normal path.
- council path → `shapeBriefingRecs`: internal snake_case tokens → owner words; a leading
  "URGENT:/IMMEDIATE:" label stripped (badge carries priority); words that say urgent ⇒ badge `high`;
  near-duplicates (overlap coefficient ≥ 0.6 on content words) collapsed, survivor keeps the highest
  priority of its group; sorted high → low.
- **overlap recorded:** the parallel MOBILE-CHECK-2 worker has CLIENT-side helpers in
  `src/lib/aria/briefing-display.ts` (untracked when this phase was written; it landed in `c486af4` while this run was finishing). Two de-dup/token
  implementations now exist (server here, client there) — **converge them once both land.**
- **mutation:** threshold → 1.01: 1 red; urgent-promotion removed: 1 red; coach priorities flattened: 1 red.

## PHASE 4 — Ask Aria surface: venue greeting, owner labels, chips

- **files:** `src/lib/aria/ax-context.ts`, `ax-context-types.ts` (additive `greeting`, `stage`),
  `src/components/ask-aria-ax/AskAriaTransition.tsx`, `src/lib/aria/block-content.ts`,
  `src/components/dashboard/BlockRenderer.tsx`, `src/components/aria/BlockRenderer.tsx`,
  `src/lib/aria/ask/chip-text.ts` (new), `src/lib/aria/ask/suggestions.ts`, `answer-council.ts`
  (follow-up chip rule + prompt example), tests.
- Greeting computed server-side in the venue zone (`currentGreeting(tz)`); browser clock only as a
  fallback for an old payload. ax-context "today" revenue now uses the venue zone.
- Setup businesses: the "Nothing has gone through the till today" notice is replaced by the next
  setup step.
- Council lane names → owner words: growth→Opportunity, risk→Watch out, strategy→Next move,
  context→Around you; "Council read" → "Aria's read".
- Chips: ≤ 60 chars, plain, no internal tokens (generated, cached, fallback and follow-ups all pass the
  rule). Setup → deterministic step chips, no model call, not cached. Early → history chips as the
  fallback. An existing source-text test (`suggestions.test.ts`) asserted the old fallback name; its
  assertion was updated (not deleted) with a note — the property it guards (fallback returned, never
  cached) is unchanged.
- **mutation:** chip limit 200: 2 red; renderer back to raw role: 1 red; surface back to browser clock:
  1 red; ax-context greeting without tz: 1 red.

---

## Before / after

**Daily Brief, My Business** — before: four cards "URGENT/IMMEDIATE: verify whether the shop was
open, staff present, off-POS sales", badges `low`. After (pinned by `briefing-recs.test.ts`):

> My Business hasn't recorded a sale in Aria yet (you opened your account 6 days ago), so there's no
> trading to review — a $0 day is expected right now. Next: add your products. After that, 6 more
> setup steps will get Aria reading your sales, stock and staff.

Cards: Add your products (high, Start here → /pos/products) · Import your past sales (medium) ·
Connect Square, Shopify or Lightspeed (medium) · Ring up your first sale · Add your team · Set a
weekly sales target · Set your trading hours (low, each → its page).

**Ask Aria welcome** — before "Morning." at 18:45 Sydney; after "Evening." (server, venue zone).
Chips before: "Why is my revenue $0.00 today and this entire week? Should I investigate if there's a
technical issue…"; after: "What should I set up first?" · "How do I add my products?" · "Can I import
my past sales?" · "Can you connect to my Square or Shopify?".

**Ask Aria answer** — before: "Before I can advise, I need to know: was the shop physically open…".
After: the council receives `BUSINESS_STAGE: setup — … A $0 day is expected, not a problem to
investigate…` + the ordered steps + `VENUE_CLOCK: … 7:00 pm AEDT … Christmas Day is in 6 days`.
**The resulting model text was NOT observed** (no live call possible here).

## What the founder must check (could not be done here)

1. Ask Aria (My Business): "How is my business doing this week and what should I do next?" — expect a
   setup-coach answer, no "was the shop open", any time shown as AEDT.
2. Daily Brief (My Business): the setup coach above, 7 cards, real links.
3. Ask Aria welcome after 17:00 local: "Evening."
4. Sip Café Daily Brief: still a council brief, no duplicate cards, badges match wording.

## Discovered / not done

- **Other browser-clock greetings (not in this domain, listed not fixed):** `src/app/dashboard/page.tsx`
  ×5 (`now.getHours()`), `DailyBriefingModal.tsx`, `WarehouseDashboard.tsx`, `staff/portal/page.tsx`,
  `visa/page.tsx`, `dashboard/daily-briefing/page.tsx`. Same bug class.
- **Literal "AEST" labels in prompts — 18 remain** across `facts-packet.ts`, `get-business-context.ts`,
  `goal-context.ts`, `ask/strategies/main.ts` (also `Today is … timeZone: 'Australia/Sydney'`),
  `pos-chat`, `daily-briefing-submit`, `aria-intelligence`, `clv-agent`, `cost-guard`. The council now
  also carries the correct label, but these should move to `zoneAbbreviation()`.
- `AU_HOLIDAYS_2026` ends 31 Dec 2026: movable 2027 holidays (Easter, King's Birthday, Cup) are
  missing; fixed-date ones are projected by `venue-clock.ts`.
- `response-validator.ts` still appends "(Some figures couldn't be verified — focus on confirmed numbers
  above.)" when it strips a figure — grounding disclosure, kept; its wording is owner-facing (PARK under
  the message-wording rule if it should change).
- "Council split — your call" header still says "Council" (lane labels inside it are mapped).
- No DDL needed; nothing parked.
