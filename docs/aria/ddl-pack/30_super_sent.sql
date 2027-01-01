-- 30_super_sent.sql — M15 PAYDAY-SUPER. DRAFT ONLY. NOT APPLIED. For the founder to approve; Claude in chat applies it (RULE 10a).
--
-- IN PLAIN WORDS
--   A person can mark super on a pay run as sent, for everybody or for some people. Today that is a line in the run's notes
--   ("Super sent on 2027-01-04", or "Super sent on 2027-01-04 for: Mia Tran; Jay Lee"). This gives it a place of its own, with who said so and when.
--   It adds only. No row is changed and nothing Aria does today needs it: src/lib/staff/super-due.ts reads the notes. Once applied, that file
--   and super-due-load.ts are changed to write both.
--
-- NOT CHECKED against the live database. Run the first query before applying.
-- Can be run twice without harm. Row security: the table's existing policies cover the new column; none is added or changed.

-- Before: expect 0 rows.
--   select column_name from information_schema.columns where table_schema = 'public' and table_name = 'payroll_runs' and column_name = 'super_sent';

alter table public.payroll_runs
  add column if not exists super_sent jsonb not null default '[]'::jsonb;

comment on column public.payroll_runs.super_sent is 'M15: [{"staff_member_id","name","sent_on","marked_by","marked_at"}], one per person whose super somebody marked as sent. A note by the owner, not proof that the fund has it.';

-- After: expect 1 row from the query above.
