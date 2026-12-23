-- 21_team2.sql — DRAFT. NOT APPLIED. Nothing in TEAM-2 depends on it: every feature works without it.
-- For the founder to approve; Claude in chat applies DDL (RULE 10a). Read live on 23 Dec 2026 (project nxfzippunqvqsvkmwtjv).

-- 1. A staff login can change ANY column of a message that was sent to it.
--    Live policy: staff_messages_recipient_update, UPDATE, to authenticated,
--    USING / WITH CHECK (recipient_id IN (select id from staff_members where user_id = auth.uid())).
--    That lets a person rewrite the body of a message or notice they received, or un-hide one the owner removed.
--    The app marks a message read through a server route (supabaseAdmin), so the policy is not needed at all.
drop policy if exists staff_messages_recipient_update on public.staff_messages;

-- 2. One notice per key per person, enforced by the database as well as by the code.
--    Notices are staff_messages rows whose thread_id is one of two fixed ids; `subject` holds the notice's key.
--    Two sweeps running at the same moment could, today, both insert the same key (the app shows it once and buzzes once either way).
create unique index if not exists staff_messages_notice_once
  on public.staff_messages (business_id, thread_id, coalesce(recipient_id, '00000000-0000-0000-0000-000000000000'::uuid), subject)
  where thread_id in ('0a71ce00-0000-4000-8000-000000000001'::uuid, '0a71ce00-0000-4000-8000-000000000002'::uuid);

-- 3. Due notices are looked up by (business_id, sent_at is null, scheduled_for <= now()) every 15 minutes.
create index if not exists staff_messages_notice_due
  on public.staff_messages (business_id, scheduled_for)
  where sent_at is null and thread_id in ('0a71ce00-0000-4000-8000-000000000001'::uuid, '0a71ce00-0000-4000-8000-000000000002'::uuid);

-- Check after applying:
--   select policyname from pg_policies where tablename = 'staff_messages';                       -- no staff_messages_recipient_update
--   select indexname from pg_indexes where tablename = 'staff_messages' and indexname like 'staff_messages_notice_%';  -- 2 rows
