-- DDL-PACK · 15 · INBOX-1 — customer shared inbox: dedicated tables (SCALE PATH) + KB vector recall
-- PROPOSED. NOT APPLIED. Written by the INBOX-1 run (21 Dec 2026); RULE 10a — Claude applies after founder yes.
--
-- WHAT SHIPS WITHOUT THIS (nothing in P1–P5 is blocked on it):
--   · threads    → widget_conversations (the website chat's own table; UNIQUE business_id+visitor_id;
--                  channel threads use visitor_id 'sms:+61…' / 'email:a@b' / 'wa:+61…')
--   · state, settings, KB, deals, automations → agent_settings rows (agent_type inbox / inbox_threads /
--                  inbox_kb / inbox_deals / inbox_flows, enabled=false), compare-and-swap on updated_at,
--                  capped (state doc prunes closed threads > 90 days; KB 200 entries; deals 500; flows 50).
--   · KB retrieval → lexical (BM25-style) in code.
-- THIS PACK is the upgrade: per-row writes instead of one JSON document per business, Postgres FTS, and
-- the pgvector half of hybrid KB retrieval (extension `vector` 0.8.0 IS live — checked 21 Dec 2026 —
-- but no inbox table holds an embedding yet, so the vector half is PARKED until this lands).
--
-- REUSE CHECK (live 21 Dec 2026): no inbox/thread/deal/pipeline/knowledge/flow table exists
-- (searched %inbox%, %thread%, %deal%, %pipeline%, %knowledge%, %faq%, %automation%, %flow%).
-- social_inbox (0 rows) has no thread/assignment columns; widget_conversations is reused as the thread.
-- PERSONAL DATA: message bodies and customer contact details (phone/email) — same class as
-- widget_conversations today. Retention follows the business (on delete cascade).
-- ROLLBACK: drop the six tables + the function below.

begin;

-- 1 · per-thread state (replaces agent_settings 'inbox_threads')
create table if not exists public.aria_inbox_thread_state (
  thread_id     uuid primary key references public.widget_conversations(id) on delete cascade,
  business_id   uuid not null references public.businesses(id) on delete cascade,
  status        text not null default 'open' check (status in ('open','pending','closed')),
  mode          text not null default 'ai' check (mode in ('ai','human')),
  assignee      uuid references public.staff_members(id) on delete set null,
  customer_id   uuid references public.pos_customers(id) on delete set null,
  tags          text[] not null default '{}',
  auto_count    integer not null default 0 check (auto_count >= 0),
  handoff_note  text check (handoff_note is null or length(handoff_note) <= 500),
  last_read_at  timestamptz,
  updated_at    timestamptz not null default now()
);
create index if not exists aria_inbox_thread_state_biz_idx on public.aria_inbox_thread_state (business_id, status, updated_at desc);
create index if not exists aria_inbox_thread_state_assignee_idx on public.aria_inbox_thread_state (business_id, assignee) where assignee is not null;

-- 2 · knowledge base with FTS + optional embedding (hybrid retrieval)
create table if not exists public.aria_inbox_kb (
  id              uuid primary key default gen_random_uuid(),
  business_id     uuid not null references public.businesses(id) on delete cascade,
  title           text not null check (length(title) between 1 and 200),
  body            text not null check (length(body) between 1 and 8000),
  fts             tsvector generated always as (to_tsvector('english', coalesce(title,'') || ' ' || coalesce(body,''))) stored,
  embedding       extensions.vector(1536),
  embedding_model text,
  check ((embedding is null) = (embedding_model is null)),
  updated_at      timestamptz not null default now()
);
create index if not exists aria_inbox_kb_fts_idx on public.aria_inbox_kb using gin (fts);
create index if not exists aria_inbox_kb_biz_idx on public.aria_inbox_kb (business_id);

-- Hybrid recall: reciprocal-rank fusion of FTS rank and cosine similarity, this business only.
create or replace function public.aria_inbox_kb_search(p_business_id uuid, p_query text, p_embedding extensions.vector(1536) default null, p_k integer default 4)
returns table (id uuid, title text, body text, score double precision)
language sql stable security definer set search_path = public, extensions as $$
  with lex as (
    select k.id, row_number() over (order by ts_rank(k.fts, websearch_to_tsquery('english', p_query)) desc) as r
    from public.aria_inbox_kb k
    where k.business_id = p_business_id and k.fts @@ websearch_to_tsquery('english', p_query)
    limit 20
  ), vec as (
    select k.id, row_number() over (order by k.embedding <=> p_embedding) as r
    from public.aria_inbox_kb k
    where p_embedding is not null and k.business_id = p_business_id and k.embedding is not null
    order by k.embedding <=> p_embedding limit 20
  ), fused as (
    select coalesce(l.id, v.id) as id, coalesce(1.0/(60+l.r),0) + coalesce(1.0/(60+v.r),0) as score
    from lex l full outer join vec v on v.id = l.id
  )
  select k.id, k.title, k.body, f.score from fused f join public.aria_inbox_kb k on k.id = f.id
  order by f.score desc limit greatest(1, least(p_k, 10));
$$;
revoke all on function public.aria_inbox_kb_search(uuid, text, extensions.vector, integer) from public, anon, authenticated;

-- 3 · pipeline deals + their stage history
create table if not exists public.aria_inbox_deals (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references public.businesses(id) on delete cascade,
  title        text not null check (length(title) between 1 and 200),
  kind         text not null check (kind in ('catering','event','large_order','wholesale','other')),
  stage        text not null check (stage in ('new','quoted','confirmed','won','lost')),
  value_cents  bigint check (value_cents is null or value_cents >= 0),
  customer_id  uuid references public.pos_customers(id) on delete set null,
  thread_id    uuid references public.widget_conversations(id) on delete set null,
  due_date     date,
  notes        text check (notes is null or length(notes) <= 4000),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists aria_inbox_deals_biz_stage_idx on public.aria_inbox_deals (business_id, stage, updated_at desc);
create table if not exists public.aria_inbox_deal_events (
  id          bigserial primary key,
  deal_id     uuid not null references public.aria_inbox_deals(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  from_stage  text,
  to_stage    text not null,
  actor       text not null check (actor in ('owner','staff','flow')),
  at          timestamptz not null default now()
);

-- 4 · automations and their waiting runs
create table if not exists public.aria_inbox_flows (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name        text not null check (length(name) between 1 and 120),
  enabled     boolean not null default false,
  auto_send   boolean not null default false,
  definition  jsonb not null check (jsonb_typeof(definition) = 'object' and octet_length(definition::text) <= 32768),
  updated_at  timestamptz not null default now()
);
create table if not exists public.aria_inbox_flow_runs (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  flow_id     uuid not null references public.aria_inbox_flows(id) on delete cascade,
  thread_id   uuid references public.widget_conversations(id) on delete cascade,
  next_node   text not null,
  resume_at   timestamptz not null,
  context     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists aria_inbox_flow_runs_due_idx on public.aria_inbox_flow_runs (resume_at);

-- RLS: service role only (every read/write goes through /api/inbox/* after withBusinessContext).
alter table public.aria_inbox_thread_state enable row level security;
alter table public.aria_inbox_kb           enable row level security;
alter table public.aria_inbox_deals        enable row level security;
alter table public.aria_inbox_deal_events  enable row level security;
alter table public.aria_inbox_flows        enable row level security;
alter table public.aria_inbox_flow_runs    enable row level security;
revoke all on public.aria_inbox_thread_state, public.aria_inbox_kb, public.aria_inbox_deals, public.aria_inbox_deal_events, public.aria_inbox_flows, public.aria_inbox_flow_runs from anon, authenticated;

commit;

-- VERIFY (RULE 10):
-- select table_name from information_schema.tables where table_schema='public' and table_name in
--   ('aria_inbox_thread_state','aria_inbox_kb','aria_inbox_deals','aria_inbox_deal_events','aria_inbox_flows','aria_inbox_flow_runs');  -- 6 rows
-- select proname from pg_proc where proname = 'aria_inbox_kb_search';  -- 1 row
-- AFTER APPLYING: a follow-up sprint moves lib/inbox/store.ts reads/writes onto these tables (forward-only;
-- the agent_settings docs are read once to seed, never backfilled silently) and turns on KB embeddings
-- (lib/aria/memory/semantic.ts embeddingColumns — OPENAI_API_KEY, $0.02/M tokens).
