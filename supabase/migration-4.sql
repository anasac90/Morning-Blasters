-- Run ONCE in Supabase SQL Editor: lets one player appear on BOTH teams in the same match
-- (e.g. a player who switches sides after an injury).
alter table match_players drop constraint if exists match_players_match_id_player_id_key;
alter table match_players drop constraint if exists match_players_match_player_team_key;
alter table match_players add constraint match_players_match_player_team_key unique (match_id, player_id, team);
