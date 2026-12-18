drop policy if exists users_own_active_business on public.user_active_business;
drop policy if exists user_active_business_own on public.user_active_business;

create policy uab_read on public.user_active_business
  for select using (user_id = auth.uid());

create policy uab_delete on public.user_active_business
  for delete using (user_id = auth.uid());

create policy uab_insert on public.user_active_business
  for insert with check (
    user_id = auth.uid() and (
      exists (select 1 from public.businesses b
              where b.id = business_id and b.user_id = auth.uid())
      or exists (select 1 from public.pos_users p
              where p.business_id = user_active_business.business_id
                and (p.user_id = auth.uid() or p.auth_user_id = auth.uid()))));

create policy uab_update on public.user_active_business
  for update using (user_id = auth.uid())
  with check (
    user_id = auth.uid() and (
      exists (select 1 from public.businesses b
              where b.id = business_id and b.user_id = auth.uid())
      or exists (select 1 from public.pos_users p
              where p.business_id = user_active_business.business_id
                and (p.user_id = auth.uid() or p.auth_user_id = auth.uid()))));
