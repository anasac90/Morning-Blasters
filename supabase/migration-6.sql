-- Run in Supabase -> SQL Editor (safe to run again - run it again if you ran an earlier version). Run it BEFORE using the new sync.mjs / patched admin.js.
-- Adds what the Fund warnings need. Columns/tables that already exist are left alone.

alter table fund add column if not exists warning_level smallint not null default 0;     -- 0 = none, 1..3 = Warning-1..3
alter table fund add column if not exists last_paid_date date;                            -- last date any payment was recorded
alter table fund add column if not exists last_arrears_paid_date date;                    -- last date a PENDING player paid toward what he owed
alter table fund add column if not exists owing_since date;                               -- date his CURRENT debt started (7 match-day counter starts here)
create table if not exists fund_payments (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references players(id) on delete cascade,
  amount numeric not null,
  previous_balance numeric,
  new_balance numeric,
  paid_date date not null default current_date,
  note text,
  created_at timestamptz default now()
);
alter table fund_payments enable row level security;
drop policy if exists "read fund_payments" on fund_payments;
drop policy if exists "admin fund_payments" on fund_payments;
create policy "read fund_payments" on fund_payments for select using (true);
create policy "admin fund_payments" on fund_payments for all using (is_admin()) with check (is_admin());
grant select on fund_payments to anon, authenticated;
grant insert, update, delete on fund_payments to authenticated;
