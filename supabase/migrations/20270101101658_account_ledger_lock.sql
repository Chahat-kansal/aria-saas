drop policy if exists "own_customer_tx" on public.pos_customer_transactions;
drop policy if exists "own_customer_tx_read" on public.pos_customer_transactions;
create policy "own_customer_tx_read" on public.pos_customer_transactions
  for select to authenticated
  using (business_id in (select id from public.businesses where user_id = (select auth.uid())));
revoke insert, update, delete, truncate on public.pos_customer_transactions from anon, authenticated;

create or replace function public.account_line_stays() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (new.id, new.business_id, new.transaction_type, new.amount_cents, new.description, new.sale_id, new.created_at, new.created_by)
     is distinct from
     (old.id, old.business_id, old.transaction_type, old.amount_cents, old.description, old.sale_id, old.created_at, old.created_by) then
    raise exception 'A line on a customer account is never changed. Add another line to put it right.';
  end if;
  return new;
end $$;
drop trigger if exists account_line_stays on public.pos_customer_transactions;
create trigger account_line_stays before update on public.pos_customer_transactions
  for each row execute function public.account_line_stays();

-- One account's lines, and a register's payments, are read by these.
create index if not exists idx_pos_customer_transactions_account
  on public.pos_customer_transactions (business_id, customer_id, created_at);
