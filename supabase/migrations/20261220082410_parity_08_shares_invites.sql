-- DDL-PACK-PARITY · 08 · BRAIN-8 / PARITY-9 (O1–O3, decision D6) — shares and invites, private by default
-- PROPOSED. NOT APPLIED. Depends on 05 (aria_goals), 07 (aria_artifact_versions).
--
-- REUSE CHECK (live, 20 Dec 2026) — four share mechanisms already exist, each single-purpose:
--   * aria_task_outputs.share_token (UNIQUE, raw token) + is_public (0 of 49 public) — artifact link;
--   * dashboard_share_links (raw token, recipient_email, pages_allowed, expires_at nullable) — dashboard pages;
--   * conversations.share_token — legacy user-scoped chat table (not aria_conversations);
--   * staff_invites (email, token, status, expires_at) — staff onboarding, a different trust level.
--   None supports roles (viewer/commenter/editor), comments, or a hashed token. One general table is
--   added for the NEW share surfaces (artifacts, Ask Aria threads, goals). The four existing mechanisms
--   keep working untouched (RULE 0); new code does not write share_token on aria_task_outputs.
-- PRIVATE BY DEFAULT is structural: nothing is shared unless a row exists here, a row is only written by
--   the owner's Share action (server route), every row expires (max 90 days, default 30), and revocation
--   is a timestamp. The token itself is never stored — only its SHA-256.
-- PERSONAL DATA: invitee_email (the accountant, the business partner); comment bodies. Kept until the
--   share is revoked + 90 days (purge in 11), or business deletion.
-- ROLLBACK: drop table public.aria_share_comments; drop table public.aria_shares;

begin;

create table if not exists public.aria_shares (
  id               uuid primary key default gen_random_uuid(),
  business_id      uuid not null references public.businesses(id) on delete cascade,
  subject_kind     text not null check (subject_kind in ('artifact','conversation','goal')),
  subject_id       uuid not null,                 -- polymorphic; the route verifies it belongs to business_id
  pinned_version_id uuid references public.aria_artifact_versions(id) on delete cascade,  -- share one version, or NULL = latest
  mode             text not null check (mode in ('link','invite')),
  role             text not null default 'viewer' check (role in ('viewer','commenter','editor')),
  token_sha256     text not null unique check (token_sha256 ~ '^[0-9a-f]{64}$'),
  invitee_email    text check (invitee_email is null or invitee_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  invitee_user_id  uuid references auth.users(id) on delete set null,
  created_by       uuid not null references auth.users(id),
  created_at       timestamptz not null default now(),
  expires_at       timestamptz not null default (now() + interval '30 days'),
  accepted_at      timestamptz,
  revoked_at       timestamptz,
  revoked_by       uuid references auth.users(id),
  last_accessed_at timestamptz,
  access_count     integer not null default 0 check (access_count >= 0),
  constraint aria_shares_link_is_viewer   check (mode = 'invite' or (role = 'viewer' and invitee_email is null)),
  constraint aria_shares_invite_has_email check (mode = 'link' or invitee_email is not null),
  constraint aria_shares_max_90_days      check (expires_at <= created_at + interval '90 days'),
  constraint aria_shares_pin_is_artifact  check (pinned_version_id is null or subject_kind = 'artifact'),
  constraint aria_shares_revoke_pair      check ((revoked_at is null) = (revoked_by is null))
);
create index if not exists aria_shares_subject_idx on public.aria_shares (business_id, subject_kind, subject_id);
create index if not exists aria_shares_live_idx on public.aria_shares (expires_at) where revoked_at is null;
create index if not exists aria_shares_invitee_idx on public.aria_shares (invitee_user_id) where invitee_user_id is not null;

create table if not exists public.aria_share_comments (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references public.businesses(id) on delete cascade,
  share_id      uuid references public.aria_shares(id) on delete set null,   -- NULL = written by the owner
  subject_kind  text not null check (subject_kind in ('artifact','conversation','goal')),
  subject_id    uuid not null,
  version_id    uuid references public.aria_artifact_versions(id) on delete set null,
  anchor        jsonb check (anchor is null or octet_length(anchor::text) <= 2048),   -- point-on-preview
  author_user_id uuid references auth.users(id) on delete set null,
  author_label  text not null check (char_length(author_label) between 1 and 120),
  body          text not null check (char_length(btrim(body)) between 1 and 4000),
  created_at    timestamptz not null default now(),
  resolved_at   timestamptz,
  deleted_at    timestamptz
);
create index if not exists aria_share_comments_subject_idx on public.aria_share_comments (business_id, subject_kind, subject_id, created_at);

alter table public.aria_shares enable row level security;
alter table public.aria_share_comments enable row level security;

do $$ begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='aria_shares'
                 and policyname='aria_shares_owner_select') then
    create policy aria_shares_owner_select on public.aria_shares
      for select to authenticated
      using (business_id in (select businesses.id from public.businesses where businesses.user_id = auth.uid()));
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='aria_share_comments'
                 and policyname='aria_share_comments_owner_select') then
    create policy aria_share_comments_owner_select on public.aria_share_comments
      for select to authenticated
      using (business_id in (select businesses.id from public.businesses where businesses.user_id = auth.uid()));
  end if;
end $$;
-- Invitees never read these tables through PostgREST: the share page resolves the token server-side
-- (hash, look up, check expiry/revocation, then serve only the subject). Hence no invitee policy.

commit;

-- RULE 10 verification:
--   select table_name from information_schema.tables where table_name in ('aria_shares','aria_share_comments');  -- 2
--   select relname, relrowsecurity from pg_class where relname in ('aria_shares','aria_share_comments');       -- true, true
