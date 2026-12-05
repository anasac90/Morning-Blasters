// Builds the match_players rows for a sync WITHOUT throwing away what the admin already saved.
//
// Excel only knows "WON / LOS / TIE" per player. On a draw (equal scores, everyone TIE) it cannot tell who was
// on which team, so teams on draw days must come from the database (Admin -> Daily match), never from Excel.
//
// Rules for a day that is in the Excel file:
//  - player already in the database for that match
//        draw day    -> keep the saved team (Excel has no team information)
//        non-draw    -> team comes from Excel's WON/LOS + score, as before
//        always keep the saved position and role (starting / SUB); MOM = saved OR Excel
//        time (FT / HT / GK ...) comes from Excel (it drives the fees)
//  - player saved on BOTH teams (a player who switched sides) -> all his saved rows are kept exactly as saved
//  - player not in the database yet -> new row (team from the score; on a draw the team is unknown -> reported)
//  - saved "Short" (PART) rows for players that are not in Excel are kept

const parseTime = (raw) => {
  const t = String(raw ?? "");
  const gkHt = /GK\s*\+\s*HT/i.test(t);
  const htGk = !gkHt && /HT/i.test(t) && /GK/i.test(t);
  const fullGk = !gkHt && !htGk && /GK/i.test(t);
  const time = gkHt ? "GK + HT" : htGk ? "HT (GK)" : fullGk ? "FT (GK)" : /^HT/i.test(t) ? "HT" : "FT";
  return { time, isGk: fullGk || htGk };
};

/**
 * @param days        [{ date, blue, red, players:[{ name, time, result, mom }] }]   (from the Excel file)
 * @param mid         { [date]: match_id }
 * @param id          { [playerName]: player_id }
 * @param defaultPos  { [playerName]: default position | null }
 * @param existing    rows currently in match_players for these matches
 * @returns { rows, unknownTeamDays: { [date]: [names] } }
 */
export function buildMatchRows({ days, mid, id, defaultPos = {}, existing = [] }) {
  const byMatchPlayer = new Map();
  for (const e of existing) {
    const k = `${e.match_id}|${e.player_id}`;
    (byMatchPlayer.get(k) ?? byMatchPlayer.set(k, []).get(k)).push(e);
  }
  const seen = new Set(), rows = [], unknownTeamDays = {};
  const keyOf = (r) => `${r.match_id}|${r.player_id}|${r.team}`;
  const push = (r) => { seen.add(keyOf(r)); rows.push(r); };

  for (const d of days) {
    const match_id = mid[d.date], draw = d.blue === d.red;
    d.players.forEach((p, i) => {
      const player_id = id[p.name], saved = byMatchPlayer.get(`${match_id}|${player_id}`) ?? [];
      if (saved.length > 1) {                                   // on both teams: keep exactly what the admin saved
        for (const e of saved) push({ match_id, player_id, team: e.team, time: e.time, is_gk: e.is_gk, mom: e.mom || p.mom, position: e.position || null, is_sub: e.is_sub ?? false });
        return;
      }
      const e = saved[0], { time, isGk } = parseTime(p.time);
      let team;
      if (!draw) team = (p.result === "WON") === (d.blue > d.red) ? "blue" : "red";
      else if (e) team = e.team;                                  // draw: Excel can't tell -> keep the saved team
      else { team = i % 2 === 0 ? "blue" : "red"; (unknownTeamDays[d.date] ??= []).push(p.name); }
      const position = e?.position || (isGk ? "GK" : defaultPos[p.name] || null);
      push({ match_id, player_id, team, time, is_gk: isGk || position === "GK", mom: p.mom || (e?.mom ?? false), position, is_sub: e?.is_sub ?? false });
    });
  }
  // keep manually added Short (PART) entries that Excel doesn't list
  for (const e of existing) {
    if (e.time !== "PART" || seen.has(keyOf(e))) continue;
    push({ match_id: e.match_id, player_id: e.player_id, team: e.team, time: "PART", is_gk: false, mom: false, position: e.position || null, is_sub: e.is_sub ?? false });
  }
  return { rows, unknownTeamDays };
}
