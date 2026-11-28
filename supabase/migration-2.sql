-- Run ONCE in Supabase SQL Editor (for your existing project)

-- nickname (defaults to the original name) + default position
alter table players add column if not exists nickname text;
alter table players add column if not exists position text check (position in ('GK','LWB','CB','RWB','LF','RF'));
update players set nickname = name where nickname is null;

create or replace function set_nickname() returns trigger language plpgsql as $$
begin if new.nickname is null or new.nickname = '' then new.nickname := new.name; end if; return new; end $$;
drop trigger if exists trg_set_nickname on players;
create trigger trg_set_nickname before insert on players for each row execute function set_nickname();

-- position + starting/sub per match
alter table match_players add column if not exists position text check (position in ('GK','LWB','CB','RWB','LF','RF'));
alter table match_players add column if not exists is_sub boolean not null default false;

-- fund balances (negative = pending to pay, positive = paid extra)
create table if not exists fund (
  player_id uuid primary key references players(id) on delete cascade,
  balance numeric not null default 0,
  as_of date,
  updated_at timestamptz default now()
);
alter table fund enable row level security;
drop policy if exists "read fund" on fund;
drop policy if exists "admin fund" on fund;
create policy "read fund" on fund for select using (true);
create policy "admin fund" on fund for all using (is_admin()) with check (is_admin());
grant select on fund to anon, authenticated;
grant insert, update, delete on fund to authenticated;
