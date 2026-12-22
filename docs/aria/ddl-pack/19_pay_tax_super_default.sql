-- PAY-TAX-1 (23 Dec 2026) — NOT APPLIED. New rows default to 11.5% super; the rate has been 12% since 1 July 2025.
alter table public.staff_members      alter column superannuation_rate set default 12;
alter table public.payroll_line_items alter column superannuation_rate set default 12;
alter table public.super_obligations  alter column super_rate_pct set default 12, alter column super_rate set default 0.12;
