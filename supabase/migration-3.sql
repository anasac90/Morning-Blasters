-- Run ONCE in Supabase SQL Editor: allows "PART" = played too briefly for HT/FT (e.g. injury)
alter table match_players drop constraint if exists match_players_time_check;
alter table match_players add constraint match_players_time_check check (time in ('FT','HT','PART'));
