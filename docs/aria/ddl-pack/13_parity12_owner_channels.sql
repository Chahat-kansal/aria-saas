-- DDL-PACK-PARITY · 13 · PARITY-12 — owner channel preferences as their own table (OPTIONAL, NOT REQUIRED).
-- PROPOSED. NOT APPLIED. Nothing in PARITY-12 depends on it: the preferences live today in
-- agent_settings (agent_type='owner_channels', enabled=false, config jsonb) — see src/lib/aria/proactive/channels.ts.
-- Why a table would be better: agent_settings is the AGENT table; the autonomy POST updates `mode` on every
-- row of a business (harmless here, but it counts this row as "an agent"), and one-time approval-code hashes
-- live in the same jsonb as the preferences. Migrating = copy config into these columns, then point
-- loadPrefs/savePrefs at the table. Owner-only (R5).
begin;
create table if not exists public.aria_owner_channels (
  business_id     uuid primary key references public.businesses(id) on delete cascade,
  prefs           jsonb not null default '{}'::jsonb check (jsonb_typeof(prefs) = 'object' and octet_length(prefs::text) <= 16384),
  owner_email     text,
  sms_phone       text,  sms_verified_at timestamptz,
  wa_phone        text,  wa_verified_at  timestamptz,
  updated_at      timestamptz not null default now()
);
create unique index if not exists aria_owner_channels_sms_uniq on public.aria_owner_channels (sms_phone) where sms_verified_at is not null;
create table if not exists public.aria_owner_reply_codes (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  code_hash text not null, autopilot_action_id uuid not null references public.aria_autopilot_actions(id) on delete cascade,
  channel text not null check (channel in ('sms','whatsapp')), expires_at timestamptz not null, used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists aria_owner_reply_codes_live on public.aria_owner_reply_codes (business_id, code_hash) where used_at is null;
alter table public.aria_owner_channels enable row level security;
alter table public.aria_owner_reply_codes enable row level security;
create policy aria_owner_channels_owner_select on public.aria_owner_channels for select to authenticated
  using (business_id in (select id from public.businesses where user_id = auth.uid()));
-- reply codes: no client policy at all (server only).
commit;
