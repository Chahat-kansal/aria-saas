-- Staff rules: only the business owner's login may write to these three tables. Adds five rules, removes nothing.
create policy staff_messages_owner_writes_insert on public.staff_messages as restrictive for insert to authenticated
  with check (business_id in (select id from public.businesses where user_id = (select auth.uid())));
create policy staff_messages_owner_writes_update on public.staff_messages as restrictive for update to authenticated
  using (business_id in (select id from public.businesses where user_id = (select auth.uid())))
  with check (business_id in (select id from public.businesses where user_id = (select auth.uid())));
create policy training_enrolments_owner_writes_update on public.training_enrolments as restrictive for update to authenticated
  using (business_id in (select id from public.businesses where user_id = (select auth.uid())))
  with check (business_id in (select id from public.businesses where user_id = (select auth.uid())));
create policy training_lesson_progress_owner_writes_insert on public.training_lesson_progress as restrictive for insert to authenticated
  with check (business_id in (select id from public.businesses where user_id = (select auth.uid())));
create policy training_lesson_progress_owner_writes_update on public.training_lesson_progress as restrictive for update to authenticated
  using (business_id in (select id from public.businesses where user_id = (select auth.uid())))
  with check (business_id in (select id from public.businesses where user_id = (select auth.uid())));
