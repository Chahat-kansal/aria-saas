-- NOT NEEDED since FEAT-186 (24 Dec 2026), kept for the record: src/lib/aria/permissions keeps the owner's choices in agent_settings ('aria_tool_permissions').
-- Applying it is harmless and does nothing: no code reads it.
-- PARITY-10 P4 — per-tool permission states for Aria's own tools (Read freely / Ask each time / Never).
-- NOT APPLIED. Written by the PARITY-10 run for the founder to approve and apply via Supabase MCP (RULE 10a).
-- Until it is applied, src/lib/aria/permissions reads the table's absence as "use the defaults" (said on the
-- toolkit page) and refuses to save a change, honestly — nothing else depends on it.
--
-- One row per (business, tool) the owner has CHANGED from the default. No row = the default for that tool.
-- The ceiling (a write, send or money tool can never be 'read') is enforced in code AND by the CHECK below
-- for the tool names that are writes today, so a direct SQL write cannot widen them either.
begin;

create table if not exists public.aria_tool_permissions (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references public.businesses(id) on delete cascade,
  tool_name    text not null check (tool_name ~ '^[a-z][a-z0-9_]{1,63}$'),
  mode         text not null check (mode in ('read','ask','never')),
  updated_by   uuid references auth.users(id),
  updated_at   timestamptz not null default now(),
  created_at   timestamptz not null default now(),
  constraint aria_tool_permissions_one_per_tool unique (business_id, tool_name),
  constraint aria_tool_permissions_write_ceiling check (
    mode <> 'read' or tool_name not in ('update_product_price','send_email_now','send_sms_now')
  )
);

alter table public.aria_tool_permissions enable row level security;

-- Owner reads and writes their own business's rows (the app writes through supabaseAdmin after its own
-- owner check; these policies are for any session-client read).
create policy aria_tool_permissions_owner_select on public.aria_tool_permissions
  for select using (exists (select 1 from public.businesses b where b.id = business_id and b.user_id = auth.uid()));
create policy aria_tool_permissions_owner_write on public.aria_tool_permissions
  for all using (exists (select 1 from public.businesses b where b.id = business_id and b.user_id = auth.uid()))
  with check (exists (select 1 from public.businesses b where b.id = business_id and b.user_id = auth.uid()));

commit;

-- Verify (RULE 10):
--   select column_name from information_schema.columns where table_name = 'aria_tool_permissions';      -- 7 rows
--   select conname, pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.aria_tool_permissions'::regclass;
-- Reversal:
--   drop table public.aria_tool_permissions;
