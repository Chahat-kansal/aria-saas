-- DDL-PACK-PARITY · 02 · PARITY-1 (A8) — thumbs up/down per Ask Aria answer
-- PROPOSED. NOT APPLIED. Source: RUN-ASK-PARITY-1 Phase 4 (parked). Changes from that draft:
--   * policy copied from the live pattern (business_id IN (select id from businesses where user_id = auth.uid()))
--     and scoped TO authenticated; IF NOT EXISTS / guarded policy so a re-run is harmless;
--   * reason_code added (wrong_number / wrong_advice / not_what_i_asked) — the parity report's down-vote menu;
--   * reason length 500 kept.
-- LIVE FACTS (20 Dec 2026): no table matching %feedback% exists. aria_conversations(id uuid pk) exists,
--   851 rows, FK target. businesses(id) exists.
-- Writes: route POST /api/aria/ask/feedback with supabaseAdmin after ownership check. No insert policy.
-- ROLLBACK: drop table public.aria_message_feedback;  (new, nothing else references it)

begin;

create table if not exists public.aria_message_feedback (
  id              uuid primary key default gen_random_uuid(),
  business_id     uuid not null references public.businesses(id) on delete cascade,
  user_id         uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid not null references public.aria_conversations(id) on delete cascade,
  message_ts      timestamptz not null,               -- stored assistant message's ts; stable across supersede
  rating          text not null check (rating in ('up','down')),
  reason_code     text check (reason_code is null or reason_code in ('wrong_number','wrong_advice','not_what_i_asked','other')),
  reason          text check (reason is null or char_length(reason) <= 500),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint aria_message_feedback_reason_only_on_down check (rating = 'down' or (reason_code is null)),
  constraint aria_message_feedback_one_per_user unique (conversation_id, message_ts, user_id)
);

create index if not exists aria_message_feedback_business_created_idx
  on public.aria_message_feedback (business_id, created_at desc);
create index if not exists aria_message_feedback_down_idx
  on public.aria_message_feedback (business_id, created_at desc) where rating = 'down';

alter table public.aria_message_feedback enable row level security;

do $$ begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='aria_message_feedback'
                 and policyname='aria_message_feedback_owner_select') then
    create policy aria_message_feedback_owner_select on public.aria_message_feedback
      for select to authenticated
      using (business_id in (select businesses.id from public.businesses where businesses.user_id = auth.uid()));
  end if;
end $$;

commit;

-- RULE 10 verification:
--   select relrowsecurity from pg_class where oid = 'public.aria_message_feedback'::regclass;        -- true
--   select policyname, cmd from pg_policies where tablename = 'aria_message_feedback';              -- 1 row, SELECT
--   select conname from pg_constraint where conrelid = 'public.aria_message_feedback'::regclass;    -- 4 FKs/checks + unique + pk
