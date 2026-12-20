-- DDL-PACK-PARITY · 12 · BRAIN-12 (decision D8) — read-only, business-scoped SQL for long-tail questions
-- PROPOSED. NOT APPLIED. Independent of 01–11. Highest-risk item in the pack: read the design notes.
--
-- LIVE FACTS (20 Dec 2026, PostgreSQL 17.6):
--   * No aria_* role and no aria_tenant schema exist. 5 views exist in public (none tenant-scoped).
--   * PUBLIC (every role, including a new one) has: USAGE on schemas public / pg_catalog / information_schema;
--     SELECT on NO table in public (0 grants); EXECUTE on 25 public functions, all SECURITY INVOKER, and on
--     0 SECURITY DEFINER functions in any non-system schema. → a new role sees no tenant data by default.
--   * PUBLIC has a SELECT grant on extensions.pg_stat_statements(_info), but PUBLIC has NO USAGE on schema
--     `extensions` (only postgres/anon/authenticated/service_role/dashboard_user do), so a new role cannot
--     reach it. Verified locally: "permission denied for schema extensions". Nothing to change for D8.
--     (An earlier draft revoked that grant; retracted — the schema ACL already blocks it.)
--
-- WHY A SEPARATE LOGIN ROLE (not SET ROLE inside an RPC): Postgres checks SET ROLE / set_config('role', …)
--   against the SESSION user. Through PostgREST the session user is `authenticator`, which can become
--   service_role — so model-written SQL run inside an RPC could call set_config('role','service_role',true)
--   and escape. A dedicated LOGIN role is its own session user and a member of nothing: there is nowhere
--   to escalate to. The server opens a separate pooled connection as aria_tenant_reader for these queries.
-- WHY NOT A GUC FOR THE TENANT: any role can call set_config('aria.business_id', <other>, true) inside its
--   own SELECT. Instead the tenant is bound to (backend pid, transaction start) by a single-use token that
--   the server mints with the service role and the model never sees:
--     server (service role):     token := aria_tenant_mint(business_id)              -- 60 s, single use
--     server (tenant connection): BEGIN; SELECT aria_tenant.bind(token); SET TRANSACTION READ ONLY;
--                                 <model SQL, wrapped with a LIMIT>; COMMIT;
--   Views filter on aria_tenant.current_business(), which reads the binding for pg_backend_pid() + now().
--   The model SQL cannot change its pid or now(), cannot write the binding table, and has no token.
-- PERSONAL DATA: views expose business data the owner already sees. Left OUT on purpose: customer names and
--   phones on sales/items, supplier contact details, pay rates, notes, gift-card codes, receipt tokens,
--   staff bank details, and ALL allergen/dietary/ingredient fields (RULE 6 allergen hard rule).
--   No customers/loyalty view in v1.
-- SECRETS: the role is created WITHOUT a password. The founder sets it in the Supabase dashboard and stores
--   the connection string as a Vercel env var; it never goes in git.
-- ROLLBACK: drop schema aria_tenant cascade; drop function public.aria_tenant_mint(uuid);
--   drop table public.aria_tenant_bindings, public.aria_tenant_tokens; drop role aria_tenant_reader;

begin;

-- 1. The role. LOGIN, no password yet, cannot bypass RLS, member of nothing.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'aria_tenant_reader') then
    create role aria_tenant_reader login noinherit nosuperuser nocreatedb nocreaterole nobypassrls noreplication
      connection limit 20;
  end if;
end $$;
alter role aria_tenant_reader set statement_timeout = '5s';
alter role aria_tenant_reader set idle_in_transaction_session_timeout = '10s';
alter role aria_tenant_reader set search_path = aria_tenant;
alter role aria_tenant_reader set work_mem = '16MB';

-- 2. Token + binding tables (in public, RLS on, NO policies, no grants → only definer functions touch them).
create table if not exists public.aria_tenant_tokens (
  token_sha256 text primary key check (token_sha256 ~ '^[0-9a-f]{64}$'),
  business_id  uuid not null references public.businesses(id) on delete cascade,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default (now() + interval '60 seconds'),
  used_at      timestamptz
);
create table if not exists public.aria_tenant_bindings (
  backend_pid  integer not null,
  xact_start   timestamptz not null,
  business_id  uuid not null references public.businesses(id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (backend_pid, xact_start)
);
alter table public.aria_tenant_tokens   enable row level security;
alter table public.aria_tenant_bindings enable row level security;
revoke all on public.aria_tenant_tokens, public.aria_tenant_bindings from anon, authenticated, aria_tenant_reader;

create or replace function public.aria_tenant_mint(p_business_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare v_token text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  if not exists (select 1 from public.businesses b where b.id = p_business_id) then
    raise exception 'unknown business' using errcode = 'P0002';
  end if;
  delete from public.aria_tenant_tokens where expires_at < now() - interval '1 hour';
  delete from public.aria_tenant_bindings where created_at < now() - interval '1 hour';
  insert into public.aria_tenant_tokens (token_sha256, business_id)
  values (encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), p_business_id);
  return v_token;
end $$;
revoke all on function public.aria_tenant_mint(uuid) from public, anon, authenticated;
grant execute on function public.aria_tenant_mint(uuid) to service_role;

-- 3. The schema the reader can see. Owned by postgres; views run with the owner's rights on the base tables.
create schema if not exists aria_tenant;
revoke all on schema aria_tenant from public;
grant usage on schema aria_tenant to aria_tenant_reader;

create or replace function aria_tenant.bind(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_business uuid;
begin
  update public.aria_tenant_tokens t
     set used_at = now()
   where t.token_sha256 = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
     and t.used_at is null and t.expires_at > now()
  returning t.business_id into v_business;
  if v_business is null then raise exception 'invalid or used tenant token' using errcode = '28000'; end if;
  insert into public.aria_tenant_bindings (backend_pid, xact_start, business_id)
  values (pg_backend_pid(), now(), v_business);           -- PK: one binding per transaction, cannot be re-bound
  return v_business;
end $$;

create or replace function aria_tenant.current_business()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select b.business_id from public.aria_tenant_bindings b
   where b.backend_pid = pg_backend_pid() and b.xact_start = now();
$$;

revoke all on function aria_tenant.bind(text)            from public;
revoke all on function aria_tenant.current_business()   from public;
grant execute on function aria_tenant.bind(text)          to aria_tenant_reader;
grant execute on function aria_tenant.current_business()  to aria_tenant_reader;

-- 4. Views. security_barrier so no user predicate runs before the tenant filter. No binding = 0 rows.
create or replace view aria_tenant.outlets with (security_barrier = true) as
  select id, name, is_active, timezone, created_at
    from public.pos_outlets where business_id = aria_tenant.current_business();

create or replace view aria_tenant.sales with (security_barrier = true) as
  select id, outlet_id, register_id, customer_id, sale_number, status, order_type, source, payment_method,
         subtotal, tax_amount, discount_amount, total_amount, tip_total, cover_count, points_earned,
         points_redeemed, is_training, original_sale_id, created_at, sale_completed_at
    from public.pos_sales where business_id = aria_tenant.current_business();

-- RULE 6: "real sales" = status 'completed' (refunds are separate negative rows; drafts are not revenue).
create or replace view aria_tenant.sales_completed with (security_barrier = true) as
  select * from aria_tenant.sales where status = 'completed';

create or replace view aria_tenant.sale_items with (security_barrier = true) as
  select id, sale_id, product_id, variant_id, product_name, product_sku, variant_name, quantity, unit_price,
         discount_percent, line_total, cost_price, margin_percent, returned_quantity, price_overridden, created_at
    from public.pos_sale_items where business_id = aria_tenant.current_business();

create or replace view aria_tenant.products with (security_barrier = true) as
  select id, name, sku, barcode, category_id, category, department, subdepartment, supplier_id, brand, price,
         cost, cost_price, tax_rate, is_active, track_stock, reorder_point, reorder_qty, performance_tier,
         created_at, updated_at, deleted_at
    from public.pos_products where business_id = aria_tenant.current_business();

create or replace view aria_tenant.categories with (security_barrier = true) as
  select id, name, is_active from public.pos_categories where business_id = aria_tenant.current_business();

create or replace view aria_tenant.inventory with (security_barrier = true) as
  select product_id, outlet_id, items_on_hand, items_reorder_level, items_reorder_amount, items_max_on_hand,
         item_cost, last_item_cost, last_received_at, last_counted_at, updated_at
    from public.pos_outlet_inventory where business_id = aria_tenant.current_business();

create or replace view aria_tenant.timesheets with (security_barrier = true) as
  select id, staff_member_id, staff_name, outlet_id, clock_in, clock_out, break_minutes, hours_worked,
         total_pay_cents, is_overtime, status, approved, created_at
    from public.pos_timesheets where business_id = aria_tenant.current_business();

create or replace view aria_tenant.expenses with (security_barrier = true) as
  select id, label, amount, category, expense_date, date, created_at
    from public.business_expenses where business_id = aria_tenant.current_business();

create or replace view aria_tenant.suppliers with (security_barrier = true) as
  select id, name, region, delivery_days, order_cutoff_days, created_at
    from public.pos_suppliers where business_id = aria_tenant.current_business();

create or replace view aria_tenant.purchase_orders with (security_barrier = true) as
  select id, supplier_id, order_number, status, subtotal, tax_amount, total, expected_date, created_at, received_at
    from public.pos_purchase_orders where business_id = aria_tenant.current_business();

grant select on all tables in schema aria_tenant to aria_tenant_reader;
revoke all on all tables in schema aria_tenant from public, anon, authenticated;

commit;

-- RULE 10 verification + the mutation checks that make this trustworthy (run as aria_tenant_reader after
-- the founder sets its password; each must behave exactly as stated):
--   select count(*) from aria_tenant.sales;                                  -- 0 (no binding → nothing)
--   begin; select aria_tenant.bind('<token for Sip>'); select count(*) from aria_tenant.sales; commit;   -- Sip's count only
--   begin; select aria_tenant.bind('<same token again>'); rollback;         -- 28000 invalid or used
--   select * from public.pos_sales limit 1;                                   -- 42501 permission denied
--   select * from public.aria_tenant_bindings;                                -- 42501
--   select set_config('role', 'service_role', true);                          -- 42501 permission denied to set role
--   select * from extensions.pg_stat_statements limit 1;                      -- 42501 (schema usage)
--   begin; select aria_tenant.bind('<token>'); set transaction read only;
--     select set_config('aria.anything', 'x', true), count(*) from aria_tenant.sales; commit;  -- still Sip only
