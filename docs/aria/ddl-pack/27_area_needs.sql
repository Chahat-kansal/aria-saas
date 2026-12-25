-- 27_area_needs.sql — TEAM-7 (roster, bar 13). DRAFT ONLY. NOT APPLIED. For the founder to approve; Claude in chat applies it (RULE 10a).
--
-- IN PLAIN WORDS
--   Today an owner can say how many people the whole shop needs in an hour, but not how many the bakery or the checkouts
--   need. This adds one empty column to the table that already holds those rules, so a rule can be for one area.
--   A rule with nothing in the new column is for the whole shop, exactly as every rule is today.
--   It adds only. No row is changed, nothing is removed, and nothing Aria does today depends on it: the code looks for the
--   column, and until it is there it works as it does now and the screens say what an area needs is unknown.
--
-- WHAT WAS CHECKED (26 Dec 2026, from the repo's own snapshot of the live tables, scripts/db-shape/schema.json; NOT read from
-- the live database today, so run the first query below before applying)
--   * pos_staffing_rules has: id, business_id, outlet_id, day_of_week, hour_of_day, min_staff, required_role. No area_id.
--   * Its only unique rule in the snapshot is the primary key, so a whole-shop rule and an area rule for the same hour can
--     both be there. If the live table has a unique rule on (business_id, outlet_id, day_of_week, hour_of_day), STOP: an area
--     rule would be refused, and that rule has to be looked at first.
--   * staff_areas.id is a uuid; staff_shifts.area_id already points at it.
--
-- WHY "on delete cascade" AND NOT "set null"
--   If an area were deleted and the column emptied, "the bakery needs 3" would turn into "the whole shop needs 3". The rule
--   goes with its area instead. (The app switches areas off; it never deletes them.)
--
-- Can be run twice without harm. Row security: the table's existing policies cover the new column; none is added or changed.

-- Before: expect 7 rows and no area_id; and no unique rule other than the primary key.
--   select column_name from information_schema.columns where table_schema = 'public' and table_name = 'pos_staffing_rules';
--   select conname, pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.pos_staffing_rules'::regclass;
--   select indexname, indexdef from pg_indexes where schemaname = 'public' and tablename = 'pos_staffing_rules';

alter table public.pos_staffing_rules
  add column if not exists area_id uuid references public.staff_areas(id) on delete cascade;

comment on column public.pos_staffing_rules.area_id is
  'The one area this rule is for. Null = the whole shop, as every rule was before this column.';

create index if not exists idx_pos_staffing_rules_area
  on public.pos_staffing_rules (business_id, area_id) where area_id is not null;

-- After (RULE 10): expect 1 row, then 1 row, then 0.
--   select column_name, data_type, is_nullable from information_schema.columns
--    where table_schema = 'public' and table_name = 'pos_staffing_rules' and column_name = 'area_id';      -- uuid, YES
--   select indexname from pg_indexes where tablename = 'pos_staffing_rules' and indexname = 'idx_pos_staffing_rules_area';
--   select count(*) from public.pos_staffing_rules where area_id is not null;                              -- 0
--
-- To undo: alter table public.pos_staffing_rules drop column area_id;   (takes any area rules' areas with it: they would
-- become whole-shop rules, so delete the rows where area_id is not null first.)
