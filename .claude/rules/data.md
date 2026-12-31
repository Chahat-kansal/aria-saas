---
paths:
  - "src/**/*.{ts,tsx}"
  - "supabase/**"
  - "scripts/**/*.{ts,mjs,js}"
  - "e2e/**/*.ts"
  - "tests/**/*.ts"
---

# Data rules

Moved word for word from `CLAUDE.md` on 2026-12-29 to cut what every session loads. **Still binding.** Rule numbers are unchanged.

## 🔒 RULE 6 — DATA CORRECTNESS (from the audit)

Confirmed column/table traps — use the CORRECT name:
- staff_members: first_name + last_name (NO `name`)
- pos_sales: total_amount (NO `total`); revenue/"real sales" queries: status filter
  `= 'completed'` (NOT `!= 'voided'` — corrected 2026-07-16, BRIEF-INTEGRITY-2, live-data
  confirmed. `!= 'voided'` silently counts `draft` rows (held/parked carts — see
  pos/sales/draft/*, explicitly not-yet-real revenue until promoted) as revenue, and includes
  `refunded` rows (a separate row with a NEGATIVE total_amount, linked via original_sale_id —
  see return-engine.ts — an existing distinct "gross vs net" concept per
  reconciliation-agent.ts, not something to blend into one revenue figure by filter alone).
  Use `src/lib/aria/revenue-snapshot.ts`'s `getRevenueSnapshot()` for any AEST-day-boundary
  revenue figure instead of re-querying pos_sales directly — one canonical implementation,
  not a filter to get right by hand at every call site.)
- pos_sale_items: line_total (NO `total_price`)
- pos_timesheets (NOT pos_timesheet_sessions); hours_worked (NO `total_minutes`)
- pos_inventory_transfers (NOT pos_stock_transfers)
- pos_outlet_inventory: items_on_hand (NOT qty_on_hand / stock_quantity)
- pos_product_modifier_groups + pos_modifier_groups (NOT pos_product_modifiers / pos_modifiers)
- pos_customers: NO customer_segment / churn_risk (those are on `customers`)
- pos_products: price (NO retail_price / selling_price); NO kds_skip_routing
- pos_products VALID new cols: shelf_capacity, qty_backroom, expiry_date
- pos_outlets (NOT `outlets`); pos_staff.is_active (NOT `active`)
- google_reviews.has_reply (NOT reviews.response)
- business_expenses: label (NO `name`); amount in dollars
- community_live_streams: cf_stream_uid, cf_playback_hls, cf_whip_url
- THREE briefing tables (different columns): daily_briefings, aria_daily_briefings, pos_daily_briefings
- All amounts DOLLARS (numeric) except columns named *_cents
  (exception: staff_members.pay_rate_cents IS cents; staff_pay_rates.hourly_rate_cents IS cents)
- Display amounts with `(Number(x)||0).toFixed(2)`

**GROUNDING-TEETH — no invented dollar or percentage figures, ever.** An honest "unknown" beats a
plausible number. This has already caused a real bug: a briefing computed every percentage against
a fabricated $999,999 target.

**ALLERGEN HARD RULE — no model output may answer allergen or dietary-safety questions on any
surface**, gated or disclaimed or not. Structured owner fields only. Same for prices and stock.

---

## 🔒 RULE 7 — SILENT FAILURE PREVENTION

- RLS-protected tables: use supabaseAdmin for server/cron/admin reads (anon key returns silent empty [])
- Always check the `error` from Supabase destructuring — never ignore it
- await every insert/update/delete/upsert
- .single() crashes on 0 rows → use .maybeSingle() unless the row is guaranteed
- Never swallow errors as empty results (no `catch { return [] }`)
- Every business-data route must verify the user owns the business_id (cross-business leak = critical)

**Incident record (ARIA-MERGE-FIX-1, 2026-08-17):** a sweep of `pos_customers` writes found **14 of
22 call sites discarded their error**. Two were in `/api/customers/merge`, where the discarded
error was a `pos_customers_phone_uniq` rejection — the route then soft-deleted the source row
anyway, so the merged data was never written and the row holding it was gone, and the caller got a
200. `.maybeSingle()` also ERRORS on >1 row rather than returning the first: `.limit(1)` is
required, not decorative.
