-- DDL-PACK-PARITY · 05 · PARITY-4 + BRAIN-13 (G1, G2, G5, H2–H8; decision D9) — Goals and memory that compounds
-- PROPOSED. NOT APPLIED. Depends on 01 (memory CHECKs), 03 (aria_privacy_settings), 04 (aria_tenant_files).
--
-- LIVE FACTS (20 Dec 2026):
--   * extension `vector` is NOT installed (available 0.8.0). This migration installs it into `extensions`.
--   * memory ALREADY EXISTS: aria_business_memory, 423 rows (fact 224, concern 68, pattern 43, decision 37,
--     goal 22, preference 21, tried 8), with superseded_by / is_active / deleted_at versioning and an
--     owner ALL policy. It is EXTENDED here, not replaced. aria_agent_memory (agent key/value) and
--     aria_conversation_summaries (daily summaries) also exist and stay as they are.
--   * embeddings in code: src/lib/aria/providers/openai.ts uses text-embedding-3-small → 1536 dimensions.
--   * no goals/projects table exists for businesses. `projects` exists but is a user-scoped code-builder
--     table (user_id, framework, files) — wrong shape, not reused. 22 memory rows of kind 'goal' are
--     free-text facts; they are NOT migrated (forward-only; no backfill).
--   * businesses.weekly_revenue_target exists (single number); a goal may point at it but does not replace it.
--
-- PERSONAL DATA: memory can hold facts about people ("Maya is on leave", a regular's name).
--   sensitivity='sensitive' rows (health, family, money troubles, staff performance) are only stored or
--   recalled when aria_privacy_settings.memory_sensitive_opt_in = true — enforced in the writer AND by the
--   recall function below, which filters them out unless opted in.
-- RETENTION: memory lives until the owner deletes it ("forget"), memory reset, or business deletion.
--   Owner delete = hard delete of the row (embedding goes with it); supersede keeps history as today.
-- ROLLBACK: drop function public.aria_memory_recall(uuid, extensions.vector, integer);
--   drop index aria_business_memory_embedding_hnsw; alter table aria_business_memory drop the 6 new columns;
--   alter table aria_conversations / aria_tenant_files drop column goal_id; drop table aria_goals;
--   drop extension vector (only if nothing else uses it).

begin;

create extension if not exists vector with schema extensions;

create table if not exists public.aria_goals (
  id               uuid primary key default gen_random_uuid(),
  business_id      uuid not null references public.businesses(id) on delete cascade,
  title            text not null check (char_length(btrim(title)) between 1 and 120),
  instructions     text check (instructions is null or char_length(instructions) <= 8000),
  -- The tracked number comes from the ledger, never typed by the model. NULL metric = a goal with no number.
  target_metric    text check (target_metric is null or target_metric in
                     ('revenue','gross_profit_pct','waste_cost','labour_pct','avg_ticket','covers','new_customers','custom')),
  target_value     numeric,
  target_unit      text check (target_unit is null or target_unit in ('aud','pct','count')),
  baseline_value   numeric,
  period_start     date,
  period_end       date,
  status           text not null default 'active' check (status in ('active','paused','achieved','abandoned','archived')),
  created_by       uuid references auth.users(id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  archived_at      timestamptz,
  check ((target_metric is null) = (target_value is null)),
  check (target_value is null or target_unit is not null),
  check (period_end is null or period_start is null or period_end >= period_start),
  check ((status = 'archived') = (archived_at is not null))
);
create index if not exists aria_goals_business_status_idx on public.aria_goals (business_id, status, created_at desc);

alter table public.aria_goals enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='aria_goals'
                 and policyname='aria_goals_owner_select') then
    create policy aria_goals_owner_select on public.aria_goals
      for select to authenticated
      using (business_id in (select businesses.id from public.businesses where businesses.user_id = auth.uid()));
  end if;
end $$;

-- Threads and files can belong to a goal ("move into goal", G5).
alter table public.aria_conversations add column if not exists goal_id uuid references public.aria_goals(id) on delete set null;
create index if not exists aria_conversations_goal_idx on public.aria_conversations (goal_id) where goal_id is not null;
alter table public.aria_tenant_files  add column if not exists goal_id uuid references public.aria_goals(id) on delete set null;
create index if not exists aria_tenant_files_goal_idx on public.aria_tenant_files (goal_id) where goal_id is not null;

-- Memory: embedding recall, sensitivity, owner editing, goal link. All nullable / constant default → no rewrite.
alter table public.aria_business_memory add column if not exists embedding        extensions.vector(1536);
alter table public.aria_business_memory add column if not exists embedding_model  text;
alter table public.aria_business_memory add column if not exists sensitivity      text not null default 'normal';
alter table public.aria_business_memory add column if not exists owner_edited_at  timestamptz;
alter table public.aria_business_memory add column if not exists goal_id          uuid references public.aria_goals(id) on delete set null;
alter table public.aria_business_memory add column if not exists source_conversation_id uuid references public.aria_conversations(id) on delete set null;

do $$ begin
  if not exists (select 1 from pg_constraint where conname='aria_business_memory_sensitivity_check'
                 and conrelid='public.aria_business_memory'::regclass) then
    alter table public.aria_business_memory add constraint aria_business_memory_sensitivity_check
      check (sensitivity in ('normal','sensitive'));
  end if;
  if not exists (select 1 from pg_constraint where conname='aria_business_memory_embedding_model_check'
                 and conrelid='public.aria_business_memory'::regclass) then
    alter table public.aria_business_memory add constraint aria_business_memory_embedding_model_check
      check ((embedding is null) = (embedding_model is null));
  end if;
end $$;

create index if not exists aria_business_memory_embedding_hnsw
  on public.aria_business_memory using hnsw (embedding extensions.vector_cosine_ops)
  where embedding is not null and is_active and deleted_at is null;

-- Recall: business-scoped, active only, sensitive rows only when the owner opted in. Service role only.
create or replace function public.aria_memory_recall(p_business_id uuid, p_query extensions.vector(1536), p_k integer default 8)
returns table (id uuid, kind text, topic text, content text, importance smallint, similarity double precision)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.kind, m.topic, m.content, m.importance,
         1 - (m.embedding operator(extensions.<=>) p_query) as similarity
    from public.aria_business_memory m
   where m.business_id = p_business_id
     and m.is_active and m.deleted_at is null
     and m.embedding is not null
     and (m.sensitivity = 'normal'
          or coalesce((select s.memory_sensitive_opt_in from public.aria_privacy_settings s
                        where s.business_id = p_business_id), false))
     and coalesce((select s.memory_enabled from public.aria_privacy_settings s
                    where s.business_id = p_business_id), true)
   order by m.embedding operator(extensions.<=>) p_query
   limit least(greatest(p_k, 1), 50);
$$;
revoke all on function public.aria_memory_recall(uuid, extensions.vector, integer) from public, anon, authenticated;
grant execute on function public.aria_memory_recall(uuid, extensions.vector, integer) to service_role;

commit;

-- RULE 10 verification:
--   select extversion from pg_extension where extname='vector';                                   -- 0.8.0
--   select column_name from information_schema.columns where table_name='aria_business_memory'
--     and column_name in ('embedding','embedding_model','sensitivity','owner_edited_at','goal_id','source_conversation_id'); -- 6
--   select indexname from pg_indexes where indexname='aria_business_memory_embedding_hnsw';       -- 1
--   select relrowsecurity from pg_class where oid='public.aria_goals'::regclass;                   -- true
