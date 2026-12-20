-- DDL-PACK-PARITY · 07 · BRAIN-8 / PARITY-6 (C1–C12, decision D5) — artifacts: versions, honest statuses, private storage
-- PROPOSED. NOT APPLIED. Depends on 06 (evidence turn ids are referenced by value).
--
-- REUSE (live, 20 Dec 2026): aria_task_outputs IS today's artifact table — 49 rows, all status 'ready',
--   5 with pdf_url. It already has business_id, user_id, conversation_id, title, render_html,
--   data_snapshot, share_token (UNIQUE), shared_at, is_public (all 49 = false), owner ALL policy.
--   It becomes the artifact HEAD; versions get their own table. Nothing is renamed or removed.
--   output_kind CHECK = dashboard|comparison|ranked_list|scorecard → widened to the engine's kinds.
--   status CHECK = ready|generating|failed → widened with partial|unable|needs_input (D5).
--   FK into it: aria_user_tasks.output_id (NO ACTION) — unaffected.
-- PRIVACY FINDING: the 5 pdf_url values point at *.public.blob.vercel-storage.com — public, unguessable
--   but unauthenticated URLs. D5 moves new renders to the private bucket below. Moving the 5 existing
--   blobs and deleting the public copies is a data operation (deletion) → founder yes, then code.
-- PERSONAL DATA: an artifact can contain names (roster, top customers). Stored privately; versions are
--   kept until the artifact is deleted (owner) or business deletion. Sources live in the row (≤1 MB) or
--   the bucket.
-- ROLLBACK: alter table aria_task_outputs drop column current_version_id, status_note, kind_detail;
--   drop table public.aria_artifact_versions; restore the two old CHECK lists (only while no row uses a
--   new value — otherwise add them back NOT VALID); delete bucket 'aria-artifacts' if empty.

begin;

insert into storage.buckets (id, name, public, file_size_limit)
values ('aria-artifacts', 'aria-artifacts', false, 104857600)   -- 100 MB (decks with images)
on conflict (id) do nothing;

alter table public.aria_task_outputs drop constraint if exists aria_task_outputs_output_kind_check;
alter table public.aria_task_outputs add constraint aria_task_outputs_output_kind_check
  check (output_kind = any (array['dashboard','comparison','ranked_list','scorecard',
                                  'document','pdf','slides','spreadsheet','chart','mini_app','image','menu','other']::text[]));

alter table public.aria_task_outputs drop constraint if exists aria_task_outputs_status_check;
alter table public.aria_task_outputs add constraint aria_task_outputs_status_check
  check (status = any (array['ready','generating','failed','partial','unable','needs_input']::text[]));

alter table public.aria_task_outputs add column if not exists status_note        text;
alter table public.aria_task_outputs add column if not exists kind_detail        text;   -- e.g. 'docx','pptx','xlsx'
alter table public.aria_task_outputs add column if not exists current_version_id uuid;

do $$ begin
  if not exists (select 1 from pg_constraint where conname='aria_task_outputs_honest_status_note'
                 and conrelid='public.aria_task_outputs'::regclass) then
    -- partial / unable / needs_input must say what is missing. NOT VALID: the 49 existing rows are all
    -- 'ready' and pass anyway; NOT VALID just avoids a scan.
    alter table public.aria_task_outputs add constraint aria_task_outputs_honest_status_note
      check (status not in ('partial','unable','needs_input') or char_length(btrim(coalesce(status_note,''))) > 0) not valid;
  end if;
end $$;

create table if not exists public.aria_artifact_versions (
  id                 uuid primary key default gen_random_uuid(),
  business_id        uuid not null references public.businesses(id) on delete cascade,
  artifact_id        uuid not null references public.aria_task_outputs(id) on delete cascade,
  version_no         integer not null check (version_no >= 1),
  parent_version_id  uuid references public.aria_artifact_versions(id) on delete set null,
  status             text not null check (status in ('generating','ready','partial','unable','needs_input','failed')),
  status_note        text,
  source_kind        text not null check (source_kind in ('html','react','pptxgenjs','python','typst','markdown','svg','legacy_template')),
  source_text        text check (source_text is null or octet_length(source_text) <= 1048576),
  source_storage_path text,
  render_bucket      text check (render_bucket is null or render_bucket = 'aria-artifacts'),
  render_path        text,
  render_mime        text,
  render_bytes       bigint check (render_bytes is null or render_bytes > 0),
  render_sha256      text check (render_sha256 is null or render_sha256 ~ '^[0-9a-f]{64}$'),
  evidence_turn_id   uuid,                   -- aria_evidence_ledger.turn_id this version's numbers came from
  edit_instruction   text check (edit_instruction is null or char_length(edit_instruction) <= 4000),
  created_by         text not null check (created_by in ('aria','owner')),
  created_by_user    uuid references auth.users(id) on delete set null,
  created_at         timestamptz not null default now(),
  constraint aria_artifact_versions_no_unique unique (artifact_id, version_no),
  constraint aria_artifact_versions_note check (status not in ('partial','unable','needs_input') or char_length(btrim(coalesce(status_note,''))) > 0),
  constraint aria_artifact_versions_has_source check (source_text is not null or source_storage_path is not null or status in ('generating','failed','unable','needs_input')),
  constraint aria_artifact_versions_render_pair check ((render_path is null) = (render_bucket is null)),
  constraint aria_artifact_versions_paths_tenant check (
    (render_path is null or split_part(render_path, '/', 1) = business_id::text) and
    (source_storage_path is null or split_part(source_storage_path, '/', 1) = business_id::text))
);
create index if not exists aria_artifact_versions_artifact_idx on public.aria_artifact_versions (artifact_id, version_no desc);
create index if not exists aria_artifact_versions_business_idx on public.aria_artifact_versions (business_id, created_at desc);
create index if not exists aria_artifact_versions_evidence_idx on public.aria_artifact_versions (evidence_turn_id) where evidence_turn_id is not null;

do $$ begin
  if not exists (select 1 from pg_constraint where conname='aria_task_outputs_current_version_fkey'
                 and conrelid='public.aria_task_outputs'::regclass) then
    alter table public.aria_task_outputs add constraint aria_task_outputs_current_version_fkey
      foreign key (current_version_id) references public.aria_artifact_versions(id) on delete set null;
  end if;
end $$;

alter table public.aria_artifact_versions enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='aria_artifact_versions'
                 and policyname='aria_artifact_versions_owner_select') then
    create policy aria_artifact_versions_owner_select on public.aria_artifact_versions
      for select to authenticated
      using (business_id in (select businesses.id from public.businesses where businesses.user_id = auth.uid()));
  end if;
end $$;

commit;

-- RULE 10 verification:
--   select pg_get_constraintdef(oid) from pg_constraint where conname in
--     ('aria_task_outputs_output_kind_check','aria_task_outputs_status_check');          -- new lists
--   select id, public from storage.buckets where id='aria-artifacts';                      -- public=false
--   select relrowsecurity from pg_class where oid='public.aria_artifact_versions'::regclass;  -- true
