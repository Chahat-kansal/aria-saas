-- APPLIED 26 Dec 2026 (migration 20261226065446_finish_1_super_tiktok_bas_supplier_paid): all of it.
-- 29_pay_run_paid.sql — TEAM-8 (staff portal, bar 17). DRAFT ONLY. NOT APPLIED. For the founder to approve; Claude in chat applies it (RULE 10a).
--
-- IN PLAIN WORDS
--   Approving a pay run works out the money. It does not say the money has gone. Aria now has a "Mark as paid" button, and until it is pressed a
--   pay slip says "Approved, not marked as paid yet". Today that date is kept as one line in the run's notes. This gives it a column of its own,
--   with who said so and when, so it can be searched and never be lost in an edit of the notes.
--   It adds only. No row is changed, and nothing Aria does today depends on it: src/lib/staff/pay-paid.ts reads the line in the notes. Once this
--   is applied, that one file is changed to read and write the columns, and the old lines are copied over by the query at the bottom.
--
-- WHAT WAS CHECKED (26 Dec 2026, from the repo's own copy of the live columns, src/lib/staff/team3-fake-db.ts; NOT read from the live database,
-- so run the first query below before applying): payroll_runs has no paid_on, paid_marked_by or paid_marked_at.
--
-- Can be run twice without harm. Row security: the table's existing policies cover the new columns; none is added or changed.

-- Before: expect 0 rows.
--   select column_name from information_schema.columns where table_schema = 'public' and table_name = 'payroll_runs' and column_name in ('paid_on', 'paid_marked_by', 'paid_marked_at');

alter table public.payroll_runs
  add column if not exists paid_on date,
  add column if not exists paid_marked_by uuid,
  add column if not exists paid_marked_at timestamptz;

comment on column public.payroll_runs.paid_on is 'The day the money left the bank, as said by whoever runs pay. Null = not marked as paid. Approval is approved_at.';

-- After: expect 3 rows from the query above. Then, only with the code change that reads the columns:
--   update public.payroll_runs set paid_on = substring(notes from 'Marked as paid on (\d{4}-\d{2}-\d{2})')::date
--   where paid_on is null and notes ~ 'Marked as paid on \d{4}-\d{2}-\d{2}';
