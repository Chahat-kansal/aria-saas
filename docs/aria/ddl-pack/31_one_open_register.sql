-- 31_one_open_register.sql — MS-TILL (M62). DRAFT ONLY. NOT APPLIED. For the founder to approve; Claude in chat applies it (RULE 10a).
--
-- IN PLAIN WORDS
--   A shop should have one open register at a time (one per named register, where registers are named). Today the server looks first and then
--   writes, so two tills that press "Open" in the same instant can both get through, and the cash is then split over two registers.
--   This makes the database itself refuse the second one. The till already understands that refusal: it asks the person whether it is the
--   same drawer. Without this file everything works the same, except in that one instant.
--   It changes no row. It cannot be applied while a shop has two open registers: run the first query, and close the extra ones by hand.
--
-- NOT read from the live database. Column names are from scripts/db-shape/schema.json.
--
-- Before: expect 0 rows.
--   select business_id, outlet_id, register_id, count(*), array_agg(id) from public.pos_cash_sessions where status = 'open' group by 1, 2, 3 having count(*) > 1;
-- 1 Jan 2027: outlet_id added. Without it a business with two shops could not have a register open in both. Checked live that day: 5 open, none doubled.

create unique index if not exists pos_cash_sessions_one_open
  on public.pos_cash_sessions (business_id, coalesce(outlet_id, '00000000-0000-0000-0000-000000000000'::uuid), coalesce(register_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where status = 'open';

-- After: expect 1 row.
--   select indexname from pg_indexes where tablename = 'pos_cash_sessions' and indexname = 'pos_cash_sessions_one_open';
-- To undo: drop index if exists public.pos_cash_sessions_one_open;
