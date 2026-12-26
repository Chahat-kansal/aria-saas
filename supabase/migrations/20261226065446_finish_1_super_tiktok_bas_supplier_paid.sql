-- FINISH-1 (26 Dec 2026): blocks from ddl-pack 16 (1, 2, 3), 23 (1, 2, 4) and 29. No row is changed or deleted.
alter table public.social_connections drop constraint if exists social_connections_platform_check;
alter table public.social_connections add constraint social_connections_platform_check
  check (platform = any (array['instagram','facebook','google_business','tiktok']));

-- One super row per person per quarter: the (business, person, quarter) key stays, the (business, quarter) key goes.
alter table public.super_obligations drop constraint if exists super_obligations_business_id_period_start_key;

alter table public.pos_migrations drop constraint if exists pos_migrations_source_check;
alter table public.pos_migrations add constraint pos_migrations_source_check
  check (source = any (array['shopfront','square','lightspeed','custom_csv']));

alter table public.bas_drafts drop constraint if exists bas_drafts_status_check;
alter table public.bas_drafts add constraint bas_drafts_status_check
  check (status = any (array['draft','reviewed','submitted','lodged','amended']));
alter table public.bas_drafts add column if not exists reviewed_at timestamptz;

alter table public.supplier_negotiation_briefs add column if not exists outcome_notes text;
alter table public.supplier_negotiation_briefs add column if not exists actual_saving_achieved numeric check (actual_saving_achieved >= 0);

alter table public.pos_suppliers add column if not exists is_active boolean not null default true;

alter table public.payroll_runs
  add column if not exists paid_on date,
  add column if not exists paid_marked_by uuid,
  add column if not exists paid_marked_at timestamptz;
comment on column public.payroll_runs.paid_on is 'The day the money left the bank, as said by whoever runs pay. Null = not marked as paid. Approval is approved_at.';
