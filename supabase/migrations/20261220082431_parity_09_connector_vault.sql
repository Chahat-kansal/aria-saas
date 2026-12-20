-- DDL-PACK-PARITY · 09 · PARITY-11 (I1, I2, I6) — connector credentials in Supabase Vault
-- PROPOSED. NOT APPLIED.
--
-- LIVE FACTS (20 Dec 2026):
--   * supabase_vault 0.3.1 IS installed (schema vault). vault.create_secret / update_secret are SECURITY
--     DEFINER and executable by service_role only (not anon/authenticated). vault.secrets holds 0 rows.
--   * pgsodium is NOT installed (and Supabase is deprecating direct pgsodium use) → Vault, not pgsodium.
--   * The connector table ALREADY EXISTS: pos_oauth_integrations (UNIQUE business_id+integration_key,
--     status CHECK, access_token_encrypted / refresh_token_encrypted text). Those columns hold app-side
--     AES-256-GCM ciphertext (src/lib/encryption.ts, per-business key derived from ARIA_MASTER_ENCRYPTION_KEY).
--     It is EXTENDED with Vault secret ids; the *_encrypted columns stay (RULE 0) and are read as fallback
--     until each connection is re-saved.
--   * businesses.xero_access_token / xero_refresh_token / slack_access_token are PLAIN text columns.
--     0 rows have a value today. Not touched here (RULE 0); new code must never write them. See report.
--   * pos_oauth_integrations policy pos_oauth_integrations_owner is FOR ALL TO authenticated — the owner's
--     browser can read ciphertext and auth_state_token and could write status. Tightening it is an
--     authorisation change: drafted below as a COMMENTED, separate decision, not applied by this file.
-- SECRETS NEVER IN A PLAIN COLUMN: the table stores only vault.secrets ids. Plaintext exists only inside
--   vault.decrypted_secrets, read by the wrappers below, executable by service_role only.
-- PERSONAL DATA: none beyond the account name already stored (external_account_name).
-- RETENTION: secret deleted when the connection is revoked/disconnected (aria_connector_secret_drop).
-- ROLLBACK: drop the three functions; alter table pos_oauth_integrations drop column access_token_secret_id,
--   drop column refresh_token_secret_id, drop column extra_secret_id, drop column vault_saved_at;
--   delete from vault.secrets where name like 'conn:%' (secrets only exist once code writes them).

begin;

alter table public.pos_oauth_integrations add column if not exists access_token_secret_id  uuid;
alter table public.pos_oauth_integrations add column if not exists refresh_token_secret_id uuid;
alter table public.pos_oauth_integrations add column if not exists extra_secret_id         uuid;  -- API key / webhook secret
alter table public.pos_oauth_integrations add column if not exists vault_saved_at          timestamptz;

-- Write or replace one secret for (business, connector, kind). Returns the vault id.
create or replace function public.aria_connector_secret_put(
  p_business_id uuid, p_integration_key text, p_kind text, p_secret text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.pos_oauth_integrations%rowtype;
  v_id  uuid;
  v_name text;
begin
  if p_kind not in ('access','refresh','extra') then raise exception 'bad kind' using errcode='22023'; end if;
  if p_secret is null or length(p_secret) = 0 or length(p_secret) > 16384 then raise exception 'bad secret' using errcode='22023'; end if;
  select * into v_row from public.pos_oauth_integrations
   where business_id = p_business_id and integration_key = p_integration_key for update;
  if not found then raise exception 'no connection row for this business' using errcode='P0002'; end if;

  v_name := 'conn:' || p_business_id::text || ':' || p_integration_key || ':' || p_kind;
  v_id := case p_kind when 'access' then v_row.access_token_secret_id
                      when 'refresh' then v_row.refresh_token_secret_id
                      else v_row.extra_secret_id end;
  if v_id is null then
    v_id := vault.create_secret(p_secret, v_name, 'Aria connector credential');
  else
    perform vault.update_secret(v_id, p_secret, v_name, 'Aria connector credential');
  end if;

  update public.pos_oauth_integrations
     set access_token_secret_id  = case when p_kind='access'  then v_id else access_token_secret_id end,
         refresh_token_secret_id = case when p_kind='refresh' then v_id else refresh_token_secret_id end,
         extra_secret_id         = case when p_kind='extra'   then v_id else extra_secret_id end,
         vault_saved_at = now(), updated_at = now()
   where id = v_row.id;
  return v_id;
end $$;

-- Read one secret. The business_id is part of the lookup, so a wrong business gets NULL, never another tenant's.
create or replace function public.aria_connector_secret_get(
  p_business_id uuid, p_integration_key text, p_kind text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select d.decrypted_secret
    from public.pos_oauth_integrations i
    join vault.decrypted_secrets d
      on d.id = case p_kind when 'access' then i.access_token_secret_id
                            when 'refresh' then i.refresh_token_secret_id
                            when 'extra' then i.extra_secret_id end
   where i.business_id = p_business_id and i.integration_key = p_integration_key
     and d.name = 'conn:' || p_business_id::text || ':' || p_integration_key || ':' || p_kind;
$$;

-- Disconnect: removes the secrets from Vault and clears the ids. Returns how many secrets were deleted.
create or replace function public.aria_connector_secret_drop(p_business_id uuid, p_integration_key text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare n integer;
begin
  delete from vault.secrets s
   where s.name in ('conn:' || p_business_id::text || ':' || p_integration_key || ':access',
                    'conn:' || p_business_id::text || ':' || p_integration_key || ':refresh',
                    'conn:' || p_business_id::text || ':' || p_integration_key || ':extra');
  get diagnostics n = row_count;
  update public.pos_oauth_integrations
     set access_token_secret_id = null, refresh_token_secret_id = null, extra_secret_id = null, updated_at = now()
   where business_id = p_business_id and integration_key = p_integration_key;
  return n;
end $$;

revoke all on function public.aria_connector_secret_put(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.aria_connector_secret_get(uuid, text, text)       from public, anon, authenticated;
revoke all on function public.aria_connector_secret_drop(uuid, text)            from public, anon, authenticated;
grant execute on function public.aria_connector_secret_put(uuid, text, text, text) to service_role;
grant execute on function public.aria_connector_secret_get(uuid, text, text)       to service_role;
grant execute on function public.aria_connector_secret_drop(uuid, text)            to service_role;

commit;

-- RULE 10 verification:
--   select column_name from information_schema.columns where table_name='pos_oauth_integrations'
--     and column_name like '%secret_id' ;                                                     -- 3
--   select routine_name, grantee from information_schema.routine_privileges
--    where routine_name like 'aria_connector_secret_%' and grantee in ('anon','authenticated','PUBLIC');  -- 0 rows
-- MUTATION CHECK (rolled back): put a secret for business A, then get with business B's id → NULL.

-- ── SEPARATE DECISION (authorisation change — NOT part of this migration; uncomment only on founder yes) ──
-- Make pos_oauth_integrations read-only to the browser and hide credential columns from it:
--   drop policy pos_oauth_integrations_owner on public.pos_oauth_integrations;
--   create policy pos_oauth_integrations_owner_select on public.pos_oauth_integrations
--     for select to authenticated
--     using (business_id in (select businesses.id from public.businesses where businesses.user_id = auth.uid()));
--   -- a column REVOKE is a no-op while the table-level grant exists, so: revoke the table, grant safe columns back
--   revoke select, insert, update, delete on public.pos_oauth_integrations from authenticated, anon;
--   grant select (id, business_id, integration_key, status, token_expires_at, scopes, external_account_id,
--                 external_account_name, config, last_sync_at, last_error, created_at, updated_at, vault_saved_at)
--     on public.pos_oauth_integrations to authenticated;
-- Before applying: sweep src/ for browser-side .from('pos_oauth_integrations') writes (consumer test, RULE 20).
