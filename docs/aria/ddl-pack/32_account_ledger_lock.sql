-- MS-BOOK (M103), APPLIED 1 Jan 2027 as 20270101101658_account_ledger_lock. In plain words: nobody can change or take away a line on a customer account, only add one.
-- Trade accounts use pos_customer_transactions, which is already in the database, so accounts work before and after this.
-- Aria's own code only ever adds lines. But the table's present rule (own_customer_tx, FOR ALL) also lets the owner's own login
-- change or delete one straight through the database address. After this, that login can read lines and nothing more.
-- The server (service_role) keeps INSERT. UPDATE stays possible for moving a line to a merged customer, and for nothing else.
-- DELETE is left to the database itself, so closing a business still removes its data.

-- Look first: expect the single policy own_customer_tx, and a small number of rows.
--   select policyname, cmd from pg_policies where tablename = 'pos_customer_transactions';
--   select count(*) from public.pos_customer_transactions;

begin;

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

commit;

-- Check: one SELECT policy; the trigger; and this must fail:
--   update public.pos_customer_transactions set amount_cents = 1 where id = (select id from public.pos_customer_transactions limit 1);
