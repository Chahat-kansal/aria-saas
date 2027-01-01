-- M123 DRAFT — NOT RUN. Goes straight after 20_pos1_fractional_stock.sql; on its own it changes nothing anybody sees.
-- WHAT: the stock adjustment line keeps three decimals, not two: 18 g off a 1 kg bag is 0.018, which two decimals would save as 0.02.
-- Existing lines keep their value. Read live first: that no view or generated column names adjustment_qty (the ALTER refuses if one does).
begin;
set local lock_timeout = '5s';
alter table public.pos_stock_adjustments alter column adjustment_qty type numeric(12,3);
commit;
-- CHECK: numeric, 12, 3
-- select data_type, numeric_precision, numeric_scale from information_schema.columns where table_schema='public' and table_name='pos_stock_adjustments' and column_name='adjustment_qty';
-- THEN, and only when 20 and this are both applied: set ARIA_FRACTIONAL_STOCK=on in Vercel and redeploy. A sale then takes 18 g and 180 ml off the
-- beans and the milk. To go back: take the setting away; nothing else has to be undone.
-- NOT DONE BY THIS: a void or refund does not put ingredients back (the coffee was made). Whether it should is the owner's decision.
