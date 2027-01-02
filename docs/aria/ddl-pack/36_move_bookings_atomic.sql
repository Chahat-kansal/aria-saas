-- 36 — BEAT-THEM-2. Moving bookings between tables, and taking the booking the room was made for, in ONE step: all of it or none of it.
-- APPLIED 3 Jan 2027, on the founder's yes: supabase/migrations/20270102153430_move_bookings_atomic.sql. Adds one function. Changes no table and no row.
-- The tables involved are locked first, so a guest booking in the same moment either comes before (and is seen here) or after.
create or replace function public.move_bookings_atomic(p_business_id uuid, p_moves jsonb, p_book jsonb default null)
returns jsonb
language plpgsql
set search_path to 'public', 'pg_temp'
as $$
declare
  m record;
  v_n int;
  v_buffer int;
  v_day date;
  v_new bookings;
begin
  perform 1 from pos_tables t
   where t.business_id = p_business_id
     and t.id in (select (x->>'from')::uuid from jsonb_array_elements(p_moves) x union select (x->>'to')::uuid from jsonb_array_elements(p_moves) x)
   order by t.id for update;

  for m in select (x->>'booking_id')::uuid as id, (x->>'from')::uuid as was, (x->>'to')::uuid as goes from jsonb_array_elements(p_moves) with ordinality as e(x, n) order by n loop
    update bookings set table_id = m.goes, updated_at = now()
     where id = m.id and business_id = p_business_id and table_id = m.was and status <> 'cancelled'
       and exists (select 1 from pos_tables t where t.id = m.goes and t.business_id = p_business_id and t.archived_at is null)
    returning booking_date into v_day;
    get diagnostics v_n = row_count;
    if v_n <> 1 then raise exception 'moved_since' using errcode = 'P0001'; end if;
  end loop;

  if v_day is not null then
    select buffer_minutes into v_buffer from booking_availability where business_id = p_business_id and day_of_week = extract(dow from v_day)::int;
    v_buffer := coalesce(v_buffer, 15);
    if exists (
      select 1 from bookings a join bookings b on b.business_id = a.business_id and b.table_id = a.table_id and b.booking_date = a.booking_date and b.id <> a.id
       where a.business_id = p_business_id and a.booking_date = v_day and a.status <> 'cancelled' and b.status <> 'cancelled'
         and a.id in (select (x->>'booking_id')::uuid from jsonb_array_elements(p_moves) x)
         and a.booking_time is not null and b.booking_time is not null
         and extract(epoch from a.booking_time) / 60 < extract(epoch from b.booking_time) / 60 + coalesce(b.duration_minutes, 60) + v_buffer
         and extract(epoch from b.booking_time) / 60 < extract(epoch from a.booking_time) / 60 + coalesce(a.duration_minutes, 60) + v_buffer
    ) then raise exception 'table_taken' using errcode = 'P0001'; end if;
  end if;

  if p_book is not null then
    v_new := public.confirm_booking_atomic(p_business_id, (p_book->>'p_service_id')::uuid, p_book->>'p_customer_name', p_book->>'p_customer_email', p_book->>'p_customer_phone',
      (p_book->>'p_booking_date')::date, (p_book->>'p_booking_time')::time, (p_book->>'p_duration_minutes')::int, (p_book->>'p_party_size')::int, p_book->>'p_notes', p_book->>'p_source', null, null);
    if v_new.id is null then raise exception 'table_taken' using errcode = 'P0001'; end if;
    return to_jsonb(v_new);
  end if;
  return jsonb_build_object('moved', jsonb_array_length(p_moves));
end;
$$;
revoke all on function public.move_bookings_atomic(uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.move_bookings_atomic(uuid, jsonb, jsonb) to service_role;
