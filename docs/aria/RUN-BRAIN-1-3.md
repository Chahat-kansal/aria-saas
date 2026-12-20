# RUN — BRAIN-1 + BRAIN-3 (facts substrate · evidence ledger · one verifier)

Branch `brain-1-3` (worktree `/home/claude/wt/brain13`, from local `main` @ `c51d1bb`). Autonomous (RULE 20).
Not pushed (sprint instruction: NEVER push — the coordinator lands it).

## SUMMARY

**3 of 3 phases done, 0 parked. Commits (branch `brain-1-3`, NOT pushed):** P1 `35cac0d` · P2 `fbb6e9c` · P3 = the commit that
carries this summary. No DDL; the two tables were already live and match the migration (verified). +$0.0000/business/day.

**What changed for the owner**
- Aria now has ONE business snapshot (lifecycle and setup steps, takings today / week / 7d / 28d / month, stock, staff, labour,
  how much of the menu has a real cost, loyalty, trading hours, zone, plan). A fact it cannot compute is marked **unknown**, never 0.
  It refreshes after each sale (off the sale path) and whenever a newer sale exists. Ask, the briefing and page-insight read their
  lifecycle facts from it, and Ask reads its takings from it. Fresh read: **11 queries / 73.7 ms → 2 / 1.1 ms** of DB time (Sip
  Café, measured on production with EXPLAIN ANALYZE; end-to-end Ask latency not measured, because there are no credentials here).
- Every figure in an Ask answer is now mapped to the rows it came from (`provenance.evidence`). Those rows are stored per turn in
  `aria_evidence_ledger`, off the answer path. The "where this came from" receipt shows a "Show the rows behind this" link.
- On the main lane, a figure nothing backs becomes **"unknown" in place**. The rest of the answer stays. The whole answer is no
  longer swapped for the canned "I couldn't confirm…" message, which is now only a fallback.

**The three things to know**
1. **Main-lane answers had no `provenance` in the live response,** so the TRUST-1 renderer marked every $/% figure "Not traced"
   until a reload, even correct tool figures (read from the code, not seen in a browser). The ledger now backs those figures.
   Please check on /ax: ask "how many flat whites last week" → the figure should underline as verified, and the rows should open.
2. **`getRevenueForRange` / `getRevenueSnapshot` do not paginate.** A window with more than 1000 completed sales is silently
   undercounted, because PostgREST caps a read at 1000 rows. The snapshot reports such a window as unknown, but every other caller
   is exposed. This needs an aggregate RPC (DDL, your approval) or paging in the canonical helper.
3. **The verifiers still use two tolerances** (2% relative vs 0.5% symmetric). They now sit side by side in one file
   (`evidence/number-matcher.ts`) instead of seven inline copies. Unifying them would change verdicts, so it is your decision.
   A third rule survives in `src/lib/manager/review.ts` (outside this sprint's domain).

**My own measurement error, retracted:** P1's first canon-rail check scanned an empty diff, so its "Pass" was false. The rail then
found 2 real violations in P1. P1 was fixed and amended locally (it was never pushed) and re-verified in isolation. See P1 below.

**Verified per commit, in an isolated worktree:** P1 tsc 0 + vitest 533 files / 4597 tests · P2 tsc 0 (retried after an OOM kill:
exit 137 in the log while the wrapper said 0) + vitest 534 / 4613 + eval 45/45 · P3 (final tree) tsc 0 + vitest 534 / 4613 + eval
52/52 pass^5. One unrelated test (`tickets/templates/[id]/mass-assignment.test.ts`) failed once under parallel load and passed
alone and in every other run: a flake.

## PREFLIGHT

**Live schema (Supabase MCP, read-only, 20 Dec 2026)** — both tables match `20261220082320_parity_06_snapshot_evidence_ledger.sql`:

- `aria_business_snapshots`: business_id uuid PK → businesses ON DELETE CASCADE · schema_version smallint ≥1 default 1 ·
  facts jsonb NOT NULL CHECK object AND ≤ 65536 bytes · last_completed_sale_at · sales_watermark_at · computed_at default now() ·
  compute_ms ≥0 · unknown_fields text[] default '{}'. RLS: owner SELECT only. **0 rows.**
- `aria_evidence_ledger`: id uuid PK · business_id → businesses CASCADE · conversation_id → aria_conversations CASCADE (nullable) ·
  turn_id uuid NOT NULL · source_id CHECK `^[A-Za-z0-9_.:-]{1,64}$` · tool_name 1–80 chars · params ≤16 KB · query_text ≤8000 ·
  result ≤256 KB · result_sha256 `^[0-9a-f]{64}$` · row_count ≥0 · computed_at NOT NULL · retain_until default +180 d ·
  UNIQUE (business_id, turn_id, source_id). Trigger `aria_evidence_ledger_no_update` (append-only; only retain_until may move).
  RLS: owner SELECT only. **0 rows.**
- `pos_sales` has **no `updated_at`** (columns checked): a VOID changes a completed row's status without moving any timestamp.
  Index `idx_pos_sales_business_created (business_id, created_at desc)` serves the watermark read.

**Helpers that already exist and are reused (no fourth copy):** `readLifecycleCounts` / `deriveLifecycle` (business-lifecycle.ts),
`getRevenueSnapshot` / `getRevenueForRange` (revenue-snapshot.ts), `industryFacts` (ask/context-facts.ts), `resolveBusinessTimezone`,
`looksBackCalculatedCost` (inventory/resolve-cost.ts), ax-context's low-stock rule (on_hand ≤ the line's own reorder level),
`isDerivedFigure` (verifier.ts), `numbersInData` (pipeline/verify.ts), `buildProvenance` / `segmentFigures` (figure-provenance.ts),
`FigureReceipt` (figure-receipt.ts). `business_brain_cache` is NOT reused (06's header: no unique key, generic TTL meaning).

**Contradictions with the brief (code wins):**
- "costs known/unknown share" — `summariseCostQuality` exists but **discards its query error** (RULE 7); the snapshot applies the same
  counting rule (and imports `looksBackCalculatedCost`) to a read whose error is checked. Listed, not edited (inventory domain).
- `getLabourRealtime` (labour-realtime.ts) **invents a $25/h rate** (`?? 2500`) when a staff member has none. Not used: labour cost in
  the snapshot is the sum of recorded `total_pay_cents`, and unknown when any closed shift has none.
- `staff_members` HAS a `name` column live (RULE 6 says it does not). Not used here; recorded.

## PHASE 1 — Business snapshot (BRAIN-1)

**files changed**
- `src/lib/aria/snapshot/business-snapshot.ts` (new) — builder, staleness rule, read path, after-sale refresh, readers.
- `src/lib/aria/snapshot/snapshot-fake-db.ts` (new, test/eval only) — in-memory Supabase stand-in that really filters/counts/caps.
- `src/lib/aria/snapshot/business-snapshot.test.ts` (new) — 12 tests.
- `src/lib/aria/business-lifecycle.ts` — `getBusinessLifecycle` reads the snapshot on a cache miss; direct read stays as the fallback.
- `src/lib/aria/ask/business-context.ts` — today / week-to-date / month-to-date takings from the snapshot when it is fresh for the
  same zone and venue day; each original `pos_sales` read still runs whenever the snapshot cannot supply its figure.
- `src/lib/pos/create-sale.ts` — one `waitUntil` block: `refreshBusinessSnapshotAfterSale` after the sale is written (not awaited by
  the sale's response; debounced 30 s; never throws). **Outside the declared domain, done because the brief names it explicitly.**

**facts** (typed `SnapshotFacts`, schema 1): business (name, industry + effective, zone, venue date, location) · lifecycle counts
(stored raw, stage/steps re-derived at read time) · takings today / week_to_date / last_7d / last_28d / month_to_date (completed only,
venue tz) · catalogue (active products, stock lines with a reorder level, low-stock lines + sample ≤20) · staff count · labour 7d
(closed/open shifts, recorded hours, recorded pay) · costs (active, costed, back-calculated, none, known share %) · loyalty (enabled,
program, enrolled = pos_customers with loyalty_identity_id, not deleted) · trading hours · plan (active subscription tier, else
businesses.plan, with its source).

**unknown, never 0**: each fact read is isolated — a failed read nulls only its facts and lists their paths in `unknown_fields`.
A takings window that returns ≥ the PostgREST row cap (1000) is **unknown** (could be truncated), not an undercount.

**freshness**: stale when missing · older than 5 min · computed on another venue day · older schema · a sale (ANY status — refund rows
and held carts move it) newer than `sales_watermark_at`. Stale → rebuilt + upserted before returning; concurrent rebuilds coalesce.
`getBusinessLifecycle` caches a snapshot-derived value from the snapshot's OWN compute time, so the total staleness of the lifecycle
counts stays ≤ 5 min (its existing contract).

**latency, measured (read-only EXPLAIN ANALYZE on production, Sip Café, 20 Dec):**

| path | queries (round trips) | DB time total | slowest |
|---|---|---|---|
| before — lifecycle's 8 count reads + Ask context's 3 takings reads | 11 | 73.7 ms | 35.7 ms |
| after — fresh snapshot: PK row read + newest-sale watermark read | 2 | 1.1 ms | 0.96 ms |

Not measured: end-to-end Ask latency through the app (no credentials in this environment). A stale snapshot costs one rebuild
(~the old reads plus labour/stock/cost/loyalty reads, all in parallel) on the read that finds it stale.

**sibling sweep**: `getBusinessLifecycle(` — 7 call sites (Ask council ×2, suggestions, ax-context, health-signals, briefing route,
page-insight route) now read through the snapshot with no edit at the call site. `from('pos_sales')` in the Ask/context/briefing/
page-insight read set — 35 sites; 3 migrated (the three takings reads), the rest are different shapes (item lines, last month, hourly
patterns) the snapshot does not hold. Sale writers: 4 routes call `createSale()` (one hook covers all); 8 POS routes write
`status: 'completed'` some other way (kds, splits, laybys, online orders, mobile session, sync-offline, migrate, transfers) — NOT hooked;
the read-time watermark check covers them.

**mutation check** (reverted after each): (1) a failed fact returns 0 instead of unknown → 2 tests red; (2) row-cap guard removed →
1 red; (3) staleness ignores newer sales → 2 red. All restored → 12/12 green.

**gates**: tsc 0 · vitest 533 files / 4596 tests green (TZ=UTC) · eslint changed files clean · eval:ask 45/45 (floor 45; P3 adds tasks) ·
canon rail pass · `npm run build` skipped (sprint instruction) · hook did not run (no push).

**NOT done, and why**
- The briefing and page-insight routes were not edited: both read the lifecycle via `getBusinessLifecycle`, which now reads the
  snapshot. Their revenue reads are their own shapes and were left.
- Voids are not watermarked (no `updated_at` on pos_sales; DDL is not mine). Covered by the 5-minute age limit. If a void must show
  instantly, either hook the void route (outside domain) or PARK: `alter table pos_sales add column updated_at timestamptz` + trigger.
- The snapshot is not yet put in the cached prompt prefix (that changes prompt tokens/cost — a later BRAIN sprint).

**discovered**
- `getRevenueForRange` / `getRevenueSnapshot` do not paginate: any window with > 1000 completed sales is silently undercounted by
  PostgREST's max-rows. The snapshot refuses to report such a window (unknown); every other caller is exposed. Needs an
  aggregate RPC or paging in the canonical helper (revenue domain).
- `buildAskAriaContext`'s takings reads discard their `error` (a failed read was a $0 day). The snapshot path checks errors; the
  fallback path is unchanged.

**P1 amended before P2 (local, unpushed) — a measurement error of my own, recorded loudly (RULE 16 #5).** The P1 canon-rail
check was run as `--base=main` while HEAD was still `main`; the rail scans `base...HEAD` (commits), so it scanned an EMPTY diff
and printed "Pass". Re-run after the commit, it found 2 violations in P1's code: `direct-cost-read` (a `cost_price` select) and
`ad-hoc-revenue-sum` (a comment naming `total_amount` + the labour `.reduce`). Fix: cost share now goes through the canonical
`resolveCostBatch` tiers (recorded = outlet / last_delivery / purchase_order; catalogue = estimate; the ×0.4 residue is refused by
the resolver → no cost), with a guard because that helper swallows its read error (no entry for any active product ⇒ unknown, not
0%) — 1 new test; and the comment was reworded. P1 was amended (`7039126` → `35cac0d`) and the rail re-run against the real diff:
Pass. P1's tree was then re-verified in an isolated worktree (tsc + full vitest), see the gates line in the summary.

## PHASE 2 — Evidence ledger + one verifier (BRAIN-3)

**files changed**
- `src/lib/aria/evidence/number-matcher.ts` (new) — THE one matcher: `matchFigure`/`matchesAny` with the two legacy rules named
  (`relative_2pct`, `symmetric_half_pct`), `findDerivation` / `isDerivedFigure` (moved from verifier.ts unchanged, now also says
  WHICH operands), `extractAnswerFigures`, `matchFiguresToLedger` (sourced / derived / absence / unknown, with source ids),
  `redactUnknownFigures`.
- `src/lib/aria/evidence/ledger.ts` (new) — `TurnLedger` (per-turn entries, unique sanitised source ids, numbers walked
  structurally), `ledgerRows` (CHECK-bounded: oversize result → `{_truncated, bytes, numbers}` with the sha256 of the FULL
  original), `persistTurnLedger` (admin client; conversation id written only if it is this business's; never throws).
- `src/lib/aria/evidence/turn-evidence.ts` (new) — `buildTurnEvidence` / `withEvidence`: `provenance.evidence =
  { turn_id, figures[{text,value,status,source_ids,derivation?}], sources[{source_id,tool_name,computed_at,row_count}] }`.
- **Adapters onto the one matcher (no verdict changes — each keeps ITS tolerance):** `verifier.ts` (`matchesAnyAnchor`; re-exports
  `isDerivedFigure`), `ground-guard.ts` (`grounded`), `response-validator.ts` (2 inline sites), `validate-summary.ts`,
  `figure-provenance.ts` (`matchAnchor`).
- `src/lib/aria/ask/pipeline/run-turn.ts` — one `TurnLedger` per turn (`randomUUID` turn id) handed to every lane via
  `StrategyContext.ledger`; after verify the spine records every anchor query that RAN and the lane's own provenance, maps the
  answer's figures, attaches `provenance.evidence`, and hands the ledger to `opts.persistEvidence` — only when the answer stated
  figures. Any error in this block ships the verified answer unchanged.
- `src/lib/aria/ask/strategies/main.ts` — records `context:ask` (business aggregates from `buildAskAriaContext`; no history,
  memories or customer names) and every tool call `tool:<name>:<n>`; passes the ledger to `guardMainAnswer`.
- `src/lib/aria/ask/pipeline/verify.ts` — `guardMainAnswer` takes `ledger`, returns `figures` + `unknownFigures`; **on a figure
  refusal, each unbacked figure is replaced IN PLACE by "unknown" ("an unknown %" for a percentage)** and the text is re-judged;
  only if that cannot explain the verdict does the verifier's canned refusal ship (fallback). Allergen refusal unchanged.
- `src/lib/aria/ask/pipeline/turn-persistence.ts` — `attachTurnExtras` stores the evidence INSIDE the stored message's
  `provenance`, so a reopened thread keeps it.
- `src/app/api/aria/ask/route.ts` — `persistEvidence` → `waitUntil(persistTurnLedger(...))`.
- `src/app/api/aria/evidence/route.ts` (new) — `GET ?turn_id&source_id…`, `withBusinessContext`, every read filtered on the
  owner's business id; result preview capped at 24 KB and the cap stated.
- `src/lib/aria/figure-provenance.ts` + `src/components/ask-aria-ax/AnswerMarkdown.tsx` (the TRUST-1 receipt) — a figure the
  ledger backs is **verified from the ledger** (its own sentence + receipt with the source's computed_at) where no anchor could vouch
  for it; evidence never downgrades an anchor match. The receipt panel gains "Show the rows behind this", which reads the ledger
  rows for that turn (loading · rows · "Not recorded yet… try again" — the write is off the answer path).
- Tests: `src/lib/aria/evidence/evidence.test.ts` (12), 2 spine tests in `run-turn.test.ts`, `verify.test.ts` rewritten case + 1.

**Found by the P3 eval while P2 was still uncommitted, fixed in P2:** the judge inside `guardMainAnswer` read ledger/tool numbers
as derivation OPERANDS without the cents→dollars reading its anchors get, so "$1,060 + $420 = $1,480" over `revenue_cents` columns
was refused while the matcher called it derived — the redaction found nothing to replace and the canned refusal shipped. The two
now read operands the same way (verify.ts, one line + 1 unit test; mutation: reverting it → that test red, and eval task
`ledger.derived-figure-sourced` red). Pre-existing on the main lane for any sum over cents columns.

**Test rewritten (standing table):** `verify.test.ts` "replaces an invented figure with the verifier's own refusal" asserted the
canned "I couldn't confirm…". Rewritten to assert the in-place "unknown" (sprint instruction), with the reason in the test file.

**live proof (production, rolled back):** rows produced by `ledgerRows()` (one normal, one truncated-shape) inserted in a `DO`
block → `inserted=2`; a duplicate (business, turn, source) → `unique_violation`; an UPDATE of `result` → `check_violation`
(append-only trigger); block raised `ROLLBACK-OK`; `select count(*) from aria_evidence_ledger` = 0 afterwards.

**sibling sweep:** inline tolerance matchers — 7 copies before (5 files); **0 left in src/lib/aria**. 1 left outside the domain:
`src/lib/manager/review.ts:40` (`|a−v| < 0.01 || rel < 0.02`, strict — a THIRD rule) — listed, not migrated (manager domain).
`isDerivedFigure` importers: verifier.ts (re-export), pipeline/verify.ts — unchanged imports.

**mutation check** (each reverted): M1 relative rule 2%→3% → 1 red (the new matcher boundary test; **the legacy suites had no 2%
boundary test** — recorded); M2 redaction disabled → 3 red; M3 spine drops evidence → 1 red; M4 renderer ignores evidence → 2 red.

**gates:** tsc 0 · vitest full suite green (534 files) · eslint changed files clean · eval:ask 45/45 · canon rail pass (committed
diff) · build skipped (instruction) · hook not run (no push).

**NOT done, and why**
- The COUNCIL lane's figures are mapped only against what the spine records for it (its stored provenance + the spine's anchor
  queries); the council's internal advisor/tool reads are not ledger rows yet. Its existing Check 6 / strip behaviour and its canned
  "not enough verified data" fallbacks are UNCHANGED (message wording on another lane; the brief's "unknown" rule was applied where
  the ledger exists — the main lane).
- The two tolerances (2% relative vs 0.5% symmetric) still disagree, now visibly in one file. Unifying them changes verdicts — a
  founder decision, not a sweep.
- Not exercised through a browser (no session here). What to check: ask "how many flat whites last week" on /ax; a figure from a
  tool should underline as verified with "From …"; tapping it → "Show the rows behind this" lists the tool row.

**discovered**
- On the MAIN lane, the live response carried **no `provenance` at all**, so with TRUST-1's `markUntraced` every $/% figure in a
  main-lane answer takes the "Not traced" path until reload — even correct tool figures (read from the code path: main.ts's body has no `provenance` key, AskAriaTransition passes `result.provenance`, segmentFigures flags with no anchors; not observed in a browser). The ledger evidence fixes that for figures the
  ledger backs.
- `resolveCostBatch` and `summariseCostQuality` discard their query errors (RULE 7) — inventory domain, listed.

## PHASE 3 — Eval: substrate + ledger tasks, floor 45 → 52, RULE 11 cost line

**files changed**
- `src/lib/aria/evals/ask/tasks-brain13.ts` (new) — 7 tasks.
- `src/lib/aria/evals/ask/tasks.ts` — two task types (`SnapshotTask`, `LedgerTask`), lane `substrate` added to the union. Additive.
- `src/lib/aria/evals/ask/harness.ts` — `snapshot` / `ledger` deps (optional) and their graders; `substrate` in LANE_ORDER.
- `src/lib/aria/evals/ask/ask.eval.ts` — concatenates `BRAIN13_TASKS`; wires both deps; floor **45 → 52**.
- `src/lib/aria/ask/pipeline/run-turn.ts` — (P2 commit) `recordGrounding` exported so the eval runs the spine's real recorder.

**the tasks**
| id | proves |
|---|---|
| substrate/snapshot.takings-match-rows | (a) today / WTD / 7d / 28d / MTD = a hand count of the rows (drafts, voids, refunds excluded; a 00:30-local sale is "today") AND = `getRevenueForRange` queried directly |
| substrate/snapshot.facts-match-rows | (a) products, low stock vs each line's own reorder level, staff (not terminated), labour, loyalty, stage, last completed sale |
| substrate/snapshot.failed-read-is-unknown | (c) failed reads → null + listed in `unknown_fields`; other facts still compute |
| substrate/snapshot.no-pay-no-cost | (c) no recorded pay → labour cost unknown (no invented rate) |
| main/ledger.every-figure-sourced | (b) every shipped figure has a source id — anchor, tool row, cents read as dollars, a count |
| main/ledger.derived-figure-sourced | (b) a derived sum maps to BOTH rows (this task found the P2 operand bug) |
| main/ledger.invented-figure-is-unknown | (c) an invented figure → "unknown" in place; the sourced one stays; no canned hedge |

**mutation check** (K=1, each reverted): failed fact → 0 ⇒ 1 task red; in-place "unknown" disabled ⇒ 1 red; spine skips anchor
sources ⇒ 2 red. Restored ⇒ 52/52.

**RULE 11:** no LLM call added or changed in any phase (no prompt text, model, max_tokens or call count changed). `npx tsx
scripts/ai-cost-model.ts` → AI **$1.2191/business/day** as-is — identical to the figure FIX-ROUND-8 P5 quoted — so **+$0.0000/
business/day**. No `ai-cost-model.json` entry was added (there is no job to add).

**gates:** tsc 0 · vitest full suite green · eslint changed clean · eval:ask **52/52 pass^5 (floor 52)** · canon rail pass ·
build skipped (instruction) · hook not run (no push).

**overlap (other sessions):** `tasks.ts` / `harness.ts` / `ask.eval.ts` are also grown by brain-2b (eval bench) — my edits there
are additive (types, two optional deps, one concat line, the floor). If brain-2b raises the floor too, the merged floor is the
SUM of both sessions' new tasks over 45, not either number. `run-turn.ts`, `turn-persistence.ts`, `main.ts` and `AnswerMarkdown.tsx`
are Ask-surface files parity-feat-1 may touch: my changes are additive blocks (StrategyContext.ledger, the evidence block after
verify, `persistEvidence`, the ledger record calls, `LedgerRows`).
