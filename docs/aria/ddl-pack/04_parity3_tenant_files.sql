-- DDL-PACK-PARITY · 04 · PARITY-3 (E1–E5, E7) — tenant file map + private bucket
-- PROPOSED. NOT APPLIED.
-- WHY A TABLE: Anthropic Files API file ids are not scoped to end users; Anthropic says never accept a
--   file_id from a user. Aria keeps its own business_id → file map (parity report, rule for E-rows).
-- REUSE CHECK (live, 20 Dec 2026): imported_files exists but is a different job — it stores parsed
--   CSV rows (columns/rows jsonb, upload_type products|sales|inventory|supplier_costs), not files.
--   It is linked here (imported_file_id), not replaced. staff_documents / visa_documents are HR/visa
--   stores with their own rules; not touched.
--   Storage buckets live: private = receipt-ocr, aria-exports, reports, reel-scenes; public = media,
--   product-images, reusable-images, reel-uploads, pos-images, display. No bucket for chat files.
-- PERSONAL DATA: uploaded files can hold anything (invoices with names, rosters). Original filename is
--   kept because owners recognise files by it. Bytes live only in the private bucket.
-- RETENTION: kept until the owner deletes, or per aria_privacy_settings.files_retention_days (added in 11).
--   Files attached in an incognito thread get purge_after like the thread (code sets it).
-- WRITES: server routes with supabaseAdmin; uploads go through a signed upload URL the server issues.
--   No storage.objects policy is added: nothing in the browser reads this bucket directly.
-- ROLLBACK: drop table public.aria_tenant_files;  delete from storage.buckets where id='aria-files' (only if empty).

begin;

insert into storage.buckets (id, name, public, file_size_limit)
values ('aria-files', 'aria-files', false, 52428800)          -- 50 MB per file
on conflict (id) do nothing;

create table if not exists public.aria_tenant_files (
  id                 uuid primary key default gen_random_uuid(),
  business_id        uuid not null references public.businesses(id) on delete cascade,
  uploaded_by        uuid references auth.users(id) on delete set null,
  conversation_id    uuid references public.aria_conversations(id) on delete set null,
  imported_file_id   uuid references public.imported_files(id) on delete set null,
  storage_bucket     text not null default 'aria-files' check (storage_bucket = 'aria-files'),
  storage_path       text not null check (storage_path ~ '^[0-9a-f-]{36}/'),   -- must start with "<business_id>/"
  original_name      text not null check (char_length(original_name) between 1 and 255),
  mime_type          text not null check (char_length(mime_type) <= 127),
  size_bytes         bigint not null check (size_bytes > 0 and size_bytes <= 52428800),
  sha256             text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  purpose            text not null default 'chat_attachment'
                       check (purpose in ('chat_attachment','goal_file','stock_receipt_photo','spreadsheet','document','other')),
  anthropic_file_id  text unique,                   -- set only by the server after its own upload; never from a client
  status             text not null default 'ready' check (status in ('uploading','ready','failed','deleted')),
  purge_after        timestamptz,
  created_at         timestamptz not null default now(),
  deleted_at         timestamptz,
  constraint aria_tenant_files_path_is_tenant check (split_part(storage_path, '/', 1) = business_id::text),
  constraint aria_tenant_files_deleted_status check ((status = 'deleted') = (deleted_at is not null)),
  constraint aria_tenant_files_path_unique unique (storage_bucket, storage_path)
);

create index if not exists aria_tenant_files_business_created_idx
  on public.aria_tenant_files (business_id, created_at desc) where deleted_at is null;
create index if not exists aria_tenant_files_conversation_idx
  on public.aria_tenant_files (conversation_id) where conversation_id is not null;
create index if not exists aria_tenant_files_dedupe_idx
  on public.aria_tenant_files (business_id, sha256);
create index if not exists aria_tenant_files_purge_idx
  on public.aria_tenant_files (purge_after) where purge_after is not null;

alter table public.aria_tenant_files enable row level security;

do $$ begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='aria_tenant_files'
                 and policyname='aria_tenant_files_owner_select') then
    create policy aria_tenant_files_owner_select on public.aria_tenant_files
      for select to authenticated
      using (business_id in (select businesses.id from public.businesses where businesses.user_id = auth.uid()));
  end if;
end $$;

commit;

-- RULE 10 verification:
--   select id, public from storage.buckets where id = 'aria-files';                         -- 1 row, public=false
--   select relrowsecurity from pg_class where oid='public.aria_tenant_files'::regclass;    -- true
