-- AUTH-HARDEN-1 P4 — PARKED DDL. NOT APPLIED. Founder approves, then Claude-in-chat applies via
-- Supabase MCP (RULE 10a), then commits this file byte-identical into supabase/migrations/.
--
-- WHY: the devices page needs each of the owner's live sign-in sessions (device + IP + last active)
-- and a per-session "sign out". Supabase stores sessions in auth.sessions (docs: "The session is
-- stored in the auth.sessions table", supabase.com/docs/guides/auth/sessions, read 19 Dec 2026), but
-- the auth schema is not exposed through PostgREST and supabase-js has no list-sessions call. Measured
-- 19 Dec 2026: no public function references auth.sessions (pg_proc prosrc search = 0 rows).
--
-- Live shape (information_schema, 19 Dec 2026): auth.sessions(id uuid, user_id uuid, created_at
-- timestamptz, updated_at timestamptz, factor_id uuid, aal auth.aal_level, not_after timestamptz,
-- refreshed_at timestamp, user_agent text, ip inet, tag text, oauth_client_id uuid,
-- refresh_token_hmac_key text, refresh_token_counter bigint, scopes text).
-- FKs INTO it: auth.refresh_tokens.session_id and auth.mfa_amr_claims.session_id, both ON DELETE
-- CASCADE — so deleting a session row also deletes its refresh tokens: that session can never refresh
-- again. Its current access token stays valid until it expires (docs: "Access Tokens of revoked
-- sessions remain valid until their expiry time").
--
-- SAFETY: both functions are SECURITY DEFINER with a pinned search_path, take the user id as a
-- parameter, and are executable by service_role ONLY. The app calls them from server routes that have
-- already resolved the user id from the verified session — a browser can never call them, and can
-- never pass someone else's id. The list function returns NO token material (refresh_token_hmac_key
-- and refresh_token_counter are not selected).

create or replace function public.aria_list_user_sessions(p_user_id uuid)
returns table (
  id uuid,
  created_at timestamptz,
  updated_at timestamptz,
  refreshed_at timestamp,
  not_after timestamptz,
  aal text,
  user_agent text,
  ip text
)
language sql
security definer
set search_path = ''
stable
as $$
  select s.id, s.created_at, s.updated_at, s.refreshed_at, s.not_after, s.aal::text, s.user_agent, host(s.ip)
  from auth.sessions s
  where s.user_id = p_user_id
    and (s.not_after is null or s.not_after > now())
  order by coalesce(s.refreshed_at::timestamptz, s.updated_at, s.created_at) desc
  limit 50;
$$;

create or replace function public.aria_revoke_user_session(p_user_id uuid, p_session_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  delete from auth.sessions s where s.id = p_session_id and s.user_id = p_user_id;
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function public.aria_list_user_sessions(uuid) from public, anon, authenticated;
revoke all on function public.aria_revoke_user_session(uuid, uuid) from public, anon, authenticated;
grant execute on function public.aria_list_user_sessions(uuid) to service_role;
grant execute on function public.aria_revoke_user_session(uuid, uuid) to service_role;

-- RULE 10 verification after apply (must return 2 rows, and 0 rows for the second query):
--   select proname from pg_proc where proname in ('aria_list_user_sessions','aria_revoke_user_session');
--   select grantee from information_schema.routine_privileges
--    where routine_name in ('aria_list_user_sessions','aria_revoke_user_session')
--      and grantee in ('anon','authenticated','PUBLIC');
