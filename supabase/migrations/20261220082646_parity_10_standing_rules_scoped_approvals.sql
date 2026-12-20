-- DDL-PACK-PARITY · 10 · PARITY-12 / M86 HOUSE-RULES-1 (K5, K6, K11) — standing rules compiled to policy + scoped approvals
-- PROPOSED. NOT APPLIED. Depends on 01 (house_rule kind must be insertable).
--
-- REUSE (live, 20 Dec 2026):
--   * The owner's SENTENCE already has a home: aria_business_memory kind='house_rule' (house-rules.ts),
--     with versioning via superseded_by. It is not duplicated. (The index rows S1-2 / M86 name a table
--     `aria_house_rules` — it does not exist and 0 references in src/; this pack does NOT create it.)
--   * What is missing is the COMPILED form an action gate can check, and its firing record. New tables.
--   * aria_autopilot_actions (2,143 rows) is the action queue: domain CHECK money|people|growth|supply|compliance,
--     plus kind, amount_cents bigint, outlet_id, requires_stepup, resolved_by. Rules and grants match on these.
--   * Approval levels today: Suggest / Co-pilot (code). No grant table exists.
-- SEMANTICS the gate must implement (code, stated here so the schema fits it): deny before allow;
--   no matching active allow-rule or grant = needs approval (missing policy permits nothing);
--   a rule is ACTIVE only once the owner confirmed it (confirmed_by NOT NULL) — Aria may PROPOSE a
--   compiled rule (M87) but cannot activate one.
-- MONEY: a scoped approval lets Aria execute without a per-action tap, inside hard caps. Every grant needs
--   expires_at (≤ 90 days), a per-action cap, and the granting user. Usage is append-only and one action
--   can consume a grant once (UNIQUE). The founder approved "approve/reject buttons on"; whether grants may
--   cover domain='money' at all is decision R1 in DDL-PACK-PARITY.md — the CHECK below allows it only with
--   a step-up timestamp.
-- PERSONAL DATA: rules can name staff ("Maya can't approve her own variance") → scope may hold a staff id.
-- RETENTION: rules and grants kept for the business's life (they are an audit of authority). Firings 2 years.
-- ROLLBACK: drop table aria_approval_grant_uses, aria_approval_grants, aria_rule_firings, aria_standing_rules;

begin;

create table if not exists public.aria_standing_rules (
  id              uuid primary key default gen_random_uuid(),
  business_id     uuid not null references public.businesses(id) on delete cascade,
  memory_id       uuid references public.aria_business_memory(id) on delete set null,  -- the owner's words
  effect          text not null check (effect in ('deny','require_approval','allow')),
  domains         text[] not null default '{}' check (domains <@ array['money','people','growth','supply','compliance']::text[]),
  action_kinds    text[] not null default '{}',          -- empty = any kind in the domains
  max_amount_cents bigint check (max_amount_cents is null or max_amount_cents >= 0),
  scope           jsonb not null default '{}'::jsonb check (jsonb_typeof(scope) = 'object' and octet_length(scope::text) <= 4096),
                                                          -- {outlet_id, weekdays[], supplier_id, staff_member_id}
  status          text not null default 'proposed' check (status in ('proposed','active','paused','retired')),
  proposed_by     text not null check (proposed_by in ('owner','aria')),
  confirmed_by    uuid references auth.users(id),
  confirmed_at    timestamptz,
  valid_from      timestamptz not null default now(),
  expires_at      timestamptz,
  fire_count      integer not null default 0 check (fire_count >= 0),
  last_fired_at   timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint aria_standing_rules_active_needs_owner check (status <> 'active' or (confirmed_by is not null and confirmed_at is not null)),
  constraint aria_standing_rules_has_target check (cardinality(domains) > 0 or cardinality(action_kinds) > 0),
  constraint aria_standing_rules_window check (expires_at is null or expires_at > valid_from)
);
create index if not exists aria_standing_rules_live_idx on public.aria_standing_rules (business_id, status) where status = 'active';
create index if not exists aria_standing_rules_memory_idx on public.aria_standing_rules (memory_id) where memory_id is not null;

create table if not exists public.aria_rule_firings (
  id                  uuid primary key default gen_random_uuid(),
  business_id         uuid not null references public.businesses(id) on delete cascade,
  rule_id             uuid not null references public.aria_standing_rules(id) on delete cascade,
  autopilot_action_id uuid references public.aria_autopilot_actions(id) on delete set null,
  outcome             text not null check (outcome in ('blocked','held_for_approval','allowed','card_suppressed')),
  created_at          timestamptz not null default now()
);
create index if not exists aria_rule_firings_rule_idx on public.aria_rule_firings (rule_id, created_at desc);
create index if not exists aria_rule_firings_business_idx on public.aria_rule_firings (business_id, created_at desc);

create table if not exists public.aria_approval_grants (
  id                   uuid primary key default gen_random_uuid(),
  business_id          uuid not null references public.businesses(id) on delete cascade,
  label                text not null check (char_length(btrim(label)) between 1 and 200),  -- "Bidfood POs under $200, this week"
  domain               text not null check (domain in ('money','people','growth','supply','compliance')),
  action_kinds         text[] not null check (cardinality(action_kinds) between 1 and 20),
  scope                jsonb not null default '{}'::jsonb check (jsonb_typeof(scope) = 'object' and octet_length(scope::text) <= 4096),
  per_action_cap_cents bigint not null check (per_action_cap_cents > 0),
  total_cap_cents      bigint check (total_cap_cents is null or total_cap_cents >= per_action_cap_cents),
  max_uses             integer check (max_uses is null or max_uses > 0),
  granted_by           uuid not null references auth.users(id),
  stepup_verified_at   timestamptz,
  valid_from           timestamptz not null default now(),
  expires_at           timestamptz not null,
  revoked_at           timestamptz,
  revoked_by           uuid references auth.users(id),
  created_at           timestamptz not null default now(),
  constraint aria_approval_grants_window   check (expires_at > valid_from and expires_at <= valid_from + interval '90 days'),
  constraint aria_approval_grants_money_stepup check (domain <> 'money' or stepup_verified_at is not null),
  constraint aria_approval_grants_revoke_pair  check ((revoked_at is null) = (revoked_by is null))
);
create index if not exists aria_approval_grants_live_idx on public.aria_approval_grants (business_id, domain) where revoked_at is null;

create table if not exists public.aria_approval_grant_uses (
  id                  uuid primary key default gen_random_uuid(),
  business_id         uuid not null references public.businesses(id) on delete cascade,
  grant_id            uuid not null references public.aria_approval_grants(id) on delete restrict,
  autopilot_action_id uuid not null references public.aria_autopilot_actions(id) on delete restrict,
  amount_cents        bigint not null check (amount_cents >= 0),
  used_at             timestamptz not null default now(),
  constraint aria_approval_grant_uses_once unique (autopilot_action_id)
);
create index if not exists aria_approval_grant_uses_grant_idx on public.aria_approval_grant_uses (grant_id);

-- Grant uses are a money record: append-only.
create or replace function public.aria_grant_uses_block_update() returns trigger
  language plpgsql set search_path = '' as $$
begin
  raise exception 'aria_approval_grant_uses rows are append-only' using errcode = 'check_violation';
end $$;
drop trigger if exists aria_approval_grant_uses_no_update on public.aria_approval_grant_uses;
create trigger aria_approval_grant_uses_no_update before update on public.aria_approval_grant_uses
  for each row execute function public.aria_grant_uses_block_update();

alter table public.aria_standing_rules      enable row level security;
alter table public.aria_rule_firings        enable row level security;
alter table public.aria_approval_grants     enable row level security;
alter table public.aria_approval_grant_uses enable row level security;

do $$
declare t text;
begin
  foreach t in array array['aria_standing_rules','aria_rule_firings','aria_approval_grants','aria_approval_grant_uses'] loop
    if not exists (select 1 from pg_policies where schemaname='public' and tablename=t and policyname=t||'_owner_select') then
      execute format(
        'create policy %I on public.%I for select to authenticated using (business_id in (select businesses.id from public.businesses where businesses.user_id = auth.uid()))',
        t||'_owner_select', t);
    end if;
  end loop;
end $$;
-- No insert/update policies: confirming a rule or creating a grant is an owner action through a server
-- route with step-up (same pattern as PAY-SAFE-1), so a stolen browser session cannot mint authority.

commit;

-- RULE 10 verification:
--   select table_name from information_schema.tables where table_name in
--     ('aria_standing_rules','aria_rule_firings','aria_approval_grants','aria_approval_grant_uses');  -- 4
--   select tablename, count(*) from pg_policies where tablename like 'aria_%rule%' or tablename like 'aria_approval%' group by 1; -- 1 each
-- MUTATION CHECKS (rolled back): insert a rule with status='active', confirmed_by NULL → 23514;
--   insert a grant expiring in 120 days → 23514; insert two uses for the same action → 23505.
