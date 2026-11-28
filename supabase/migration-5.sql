-- Run ONCE in Supabase SQL Editor: daily committee fund snapshots from Excel (Rows 5, 6, 8, 9, 10)
create table if not exists fund_daily (
  date date primary key,
  actual_balance numeric not null default 0,  -- Row 10
  pending numeric not null default 0,         -- Row 9
  advance numeric not null default 0,         -- Row 8
  other_income numeric not null default 0,    -- Row 6
  expenses numeric not null default 0,        -- Row 5
  updated_at timestamptz default now()
);

alter table fund_daily enable row level security;
drop policy if exists "read fund_daily" on fund_daily;
drop policy if exists "admin fund_daily" on fund_daily;
create policy "read fund_daily" on fund_daily for select using (true);
create policy "admin fund_daily" on fund_daily for all using (is_admin()) with check (is_admin());

grant select on fund_daily to anon, authenticated;
grant insert, update, delete on fund_daily to authenticated;