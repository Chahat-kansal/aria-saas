# RUN — BRAIN-1 + BRAIN-3 (facts substrate · evidence ledger · one verifier)

Branch `brain-1-3` (worktree `/home/claude/wt/brain13`, from local `main` @ `c51d1bb`). Autonomous (RULE 20).
Not pushed (sprint instruction: NEVER push — the coordinator lands it).

## SUMMARY (top of run — updated as phases land)

_(filled in at the end of the run)_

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
