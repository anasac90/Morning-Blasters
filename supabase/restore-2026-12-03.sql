-- Restores the lineup of 3 Dec 2026 (0-0 draw) exactly as in the lineup image that was shared.
-- Teams / positions / subs / MOM come from that image; FT / HT / GK times come from your December Excel sheet.
-- Run ONCE in Supabase -> SQL Editor, BEFORE the next Excel sync.  It is all-or-nothing: if any player cannot be matched, NOTHING is changed
-- and the error message tells you which name to fix.
-- (If it complains about match_players_time_check, your database does not yet allow 'FT (GK)' - that means the
--  sync could not have written it either; tell me and I will send the one-line constraint fix.)

do $$
declare
  m uuid;
  r record;
  ids uuid[];
  n int := 0;
begin
  select id into m from matches where date = date '2026-12-03';
  if m is null then raise exception 'No match found for 2026-12-03'; end if;

  update matches set blue_score = 0, red_score = 0 where id = m;
  delete from match_players where match_id = m;

  for r in
    select * from (values
      -- name (full name or nickname),  team,  time,      position, is_sub, mom
      ('Shoukath PK Kkpadi',   'red',  'FT (GK)', 'GK',  false, false),
      ('Naseef Mangadan',      'red',  'FT',      'CB',  false, false),
      ('Shanoof Cherur',       'red',  'FT',      'RWB', false, false),
      ('Anas A C',             'red',  'FT',      'LWB', false, false),
      ('Rashif Memattupara',   'red',  'FT',      'RF',  false, true),
      ('Nizar TSRA',           'red',  'FT',      'LF',  false, false),
      ('Firoz',                'red',  'PART',    null,  true,  false),
      ('Ameen Chengani',       'red',  'PART',    null,  true,  false),   -- Ameen played for both teams

      ('Nisar PM',             'blue', 'FT (GK)', 'GK',  false, false),
      ('Salman Pottammalmad',  'blue', 'FT',      'CB',  false, false),
      ('Ameen Chengani',       'blue', 'FT',      'LWB', false, false),
      ('Hussain Cherur',       'blue', 'FT',      'RWB', false, false),
      ('Yasin Cherur',         'blue', 'FT',      'LF',  false, true),
      ('Shahabas Chengani',    'blue', 'HT',      'RF',  false, false),
      ('Abid KMP',             'blue', 'PART',    null,  true,  false),
      ('Razik TK Mollappadi',  'blue', 'HT',      null,  true,  false),
      ('Abid Kkpadi',          'blue', 'HT',      null,  true,  false)
    ) as t(nm, team, tm, pos, is_sub, mom)
  loop
    select array_agg(id) into ids from players
      where lower(name) = lower(r.nm) or lower(coalesce(nickname, '')) = lower(r.nm);
    if ids is null then                                   -- no exact match: try "starts with" (e.g. Firoz)
      select array_agg(id) into ids from players
        where name ilike r.nm || '%' or coalesce(nickname, '') ilike r.nm || '%';
    end if;
    if ids is null or array_length(ids, 1) <> 1 then
      raise exception 'Cannot match "%" to exactly one player (found %). Put his full name in this script and run again.',
        r.nm, coalesce(array_length(ids, 1), 0);
    end if;

    insert into match_players (match_id, player_id, team, time, position, is_sub, is_gk, mom)
    values (m, ids[1], r.team, r.tm, r.pos, r.is_sub, coalesce(r.pos = 'GK', false), r.mom);
    n := n + 1;
  end loop;

  raise notice 'Restored % lineup rows for 2026-12-03', n;
end $$;

-- Check afterwards (optional): shows the saved lineup
-- select mp.team, p.name, mp.time, mp.position, mp.is_sub, mp.mom
-- from match_players mp join players p on p.id = mp.player_id
-- join matches m on m.id = mp.match_id where m.date = '2026-12-03' order by mp.team, mp.is_sub, p.name;
