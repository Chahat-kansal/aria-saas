-- 28_staff_rules.sql — TEAM-8 (safety lane, item 7). DRAFT ONLY. NOT APPLIED. For the founder to approve; Claude in chat applies it (RULE 10a).
--
-- IN PLAIN WORDS
--   The staff app sends every message and every training result through our server. But the database would also take them straight from a staff
--   login, for someone who knows how to skip the app. Today such a person could:
--     - put a message in front of anyone, in any business, if they know that person's id (only the sender is checked, not who it is to);
--     - change the words of a message the owner sent them;
--     - mark their own training as passed and certified.
--   This closes all three: only the business owner may write to these three tables with their own login. Staff can still read what they read now.
--
-- WHAT CHANGES FOR PEOPLE: nothing. Messages, replies, "read" marks, quizzes and certificates keep working, because the server does the writing.
--   This is stricter than "only the read mark": no page writes the read mark with a staff login, so none is allowed.
--
-- WHAT WAS CHECKED (26 Dec 2026, in the code): every insert, update and delete on these tables in src/.
--     staff_messages            messages.ts, chat.ts, notices-store.ts, api/staff/messages/[id]: all with the service role, which these rules do not limit.
--     training_enrolments       api/staff/portal/training: service role. api/training/enrolments: the owner's own login, still allowed below.
--     training_lesson_progress  api/staff/portal/training: service role.
--   No browser code writes to any of the three.
-- TRIED on an empty throwaway Postgres 16 with the policies from our migrations: before, a staff login could do all four things; after, none, while
--   staff still read, the owner still writes and the service role still writes. Running the file twice is fine.
-- WHAT WAS NOT CHECKED: the live database was not read for this draft. The policies named here are the ones in the migrations and in the job note.
--   BEFORE APPLYING, read them, and make sure row security is on (or none of this does anything):
--     select tablename, policyname, permissive, cmd, roles, qual, with_check from pg_policies where schemaname = 'public'
--       and tablename in ('staff_messages', 'training_enrolments', 'training_lesson_progress') order by 1, 4;
--     select relname, relrowsecurity from pg_class where oid in ('public.staff_messages'::regclass, 'public.training_enrolments'::regclass, 'public.training_lesson_progress'::regclass);
--   If a live policy lets another kind of login write here (a till login, say), find out who uses it before applying.
--
-- RESTRICTIVE policies only narrow what is already allowed; they give nobody anything new. No existing policy is changed or dropped.
-- ORDER: any time. The code works the same before and after. TO UNDO: drop the five policies below.

begin;

-- ── 1. messages ─────────────────────────────────────────────────────────────────────────────────────────────────────────
drop policy if exists staff_messages_owner_writes_insert on public.staff_messages;
create policy staff_messages_owner_writes_insert on public.staff_messages as restrictive for insert to authenticated
  with check (business_id in (select id from public.businesses where user_id = (select auth.uid())));

drop policy if exists staff_messages_owner_writes_update on public.staff_messages;
create policy staff_messages_owner_writes_update on public.staff_messages as restrictive for update to authenticated
  using (business_id in (select id from public.businesses where user_id = (select auth.uid())))
  with check (business_id in (select id from public.businesses where user_id = (select auth.uid())));

-- ── 2. training results ─────────────────────────────────────────────────────────────────────────────────────────────────
drop policy if exists training_enrolments_owner_writes_update on public.training_enrolments;
create policy training_enrolments_owner_writes_update on public.training_enrolments as restrictive for update to authenticated
  using (business_id in (select id from public.businesses where user_id = (select auth.uid())))
  with check (business_id in (select id from public.businesses where user_id = (select auth.uid())));

drop policy if exists training_lesson_progress_owner_writes_insert on public.training_lesson_progress;
create policy training_lesson_progress_owner_writes_insert on public.training_lesson_progress as restrictive for insert to authenticated
  with check (business_id in (select id from public.businesses where user_id = (select auth.uid())));

drop policy if exists training_lesson_progress_owner_writes_update on public.training_lesson_progress;
create policy training_lesson_progress_owner_writes_update on public.training_lesson_progress as restrictive for update to authenticated
  using (business_id in (select id from public.businesses where user_id = (select auth.uid())))
  with check (business_id in (select id from public.businesses where user_id = (select auth.uid())));

commit;

-- ── 3. check it landed ──────────────────────────────────────────────────────────────────────────────────────────────────
-- select policyname, permissive from pg_policies where schemaname = 'public' and policyname like '%\_owner\_writes\_%';   -- 5 rows, all RESTRICTIVE
-- As a staff login (inside begin ... rollback, with role authenticated and that person's id in request.jwt.claims):
--   insert into public.staff_messages (...)                                      -- refused, 42501
--   update public.staff_messages set body = 'x' where recipient_id = <their id>  -- 0 rows
--   update public.training_enrolments set certified = true where ...             -- 0 rows
--   insert into public.training_lesson_progress (...)                            -- refused, 42501
-- Then send a reply and finish a quiz in the staff app: both still work.
