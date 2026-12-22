-- SPEED-1 (23 Dec 2026) — DRAFT. NOT APPLIED. DDL is applied by the founder's approval only (RULE 10a).
--
-- profit_leak_history has ONE index, its primary key. Every read is "this business, newest first", so
-- every read scans the whole table (pg_stat_user_tables: 2,524 seq scans, 0 index scans).
--
-- EVIDENCE — EXPLAIN (ANALYZE, BUFFERS) on production, 23 Dec 2026, read-only:
--   select run_at, total_leak_cents, fixed_count from profit_leak_history
--   where business_id = 'ff5055a0-…' order by run_at desc limit 30;
--     Limit (actual time=69.933..69.940 rows=30)
--       -> Sort  (top-N heapsort)
--            -> Seq Scan on profit_leak_history (rows=205, Rows Removed by Filter: 2225, Buffers: 64)
--     Execution Time: 70.003 ms
-- pg_stat_statements for the same query: 2,465 calls, mean 44.8 ms.
--
-- SIZE OF THE WIN, HONESTLY: about 45 ms on one read. It is not why the app feels slow (round trips are).
-- The other tables looked at (pos_sale_items, businesses, user_active_business, pos_kds_orders) need no
-- index now: they are tiny (6, 5 and 83 rows) or their reads already use one.
create index if not exists idx_profit_leak_history_business_run
  on public.profit_leak_history (business_id, run_at desc);

-- VERIFY (must return 1 row):
-- select indexname from pg_indexes where tablename='profit_leak_history' and indexname='idx_profit_leak_history_business_run';
