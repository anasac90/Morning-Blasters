-- Run this once in Supabase: SQL Editor -> New query -> paste -> Run

create table players (
  id uuid primary key default gen_random_uuid(),
  name text unique not null,
  photo_url text,
  active boolean not null default true,
  created_at timestamptz default now()
);
create table matches (
  id uuid primary key default gen_random_uuid(),
  date date unique not null,
  blue_score int not null default 0,
  red_score int not null default 0
);
create table match_players (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references matches(id) on delete cascade,
  player_id uuid not null references players(id) on delete cascade,
  team text not null check (team in ('blue','red')),
  time text not null default 'FT' check (time in ('FT','HT','PART')),
  is_gk boolean not null default false,
  mom boolean not null default false,
  unique (match_id, player_id, team)
);
create table admins (user_id uuid primary key references auth.users(id) on delete cascade);

create function is_admin() returns boolean
language sql security definer stable set search_path = public
as $$ select exists (select 1 from admins where user_id = auth.uid()) $$;

alter table players enable row level security;
alter table matches enable row level security;
alter table match_players enable row level security;
alter table admins enable row level security;   -- no policies = nobody can read it directly

-- everyone can read, only admins can change
create policy "read players" on players for select using (true);
create policy "read matches" on matches for select using (true);
create policy "read match_players" on match_players for select using (true);
create policy "admin players" on players for all using (is_admin()) with check (is_admin());
create policy "admin matches" on matches for all using (is_admin()) with check (is_admin());
create policy "admin match_players" on match_players for all using (is_admin()) with check (is_admin());

-- profile photos
insert into storage.buckets (id, name, public) values ('avatars', 'avatars', true) on conflict do nothing;
create policy "avatars read" on storage.objects for select using (bucket_id = 'avatars');
create policy "avatars admin write" on storage.objects for all
  using (bucket_id = 'avatars' and is_admin()) with check (bucket_id = 'avatars' and is_admin());

-- AFTER creating your admin user (Authentication -> Users -> Add user), run:
-- insert into admins (user_id) select id from auth.users where email = 'YOUR_EMAIL';

-- table permissions (newer Supabase projects need these explicitly)
grant usage on schema public to anon, authenticated;
grant select on players, matches, match_players to anon, authenticated;
grant insert, update, delete on players, matches, match_players to authenticated;
grant execute on function is_admin() to anon, authenticated;

-- ===== v2: nicknames, positions, fund =====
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
