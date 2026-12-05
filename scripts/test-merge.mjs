import { buildMatchRows } from "./sync-merge.mjs";
let ok = true;
const t = (name, got, want) => { const pass = JSON.stringify(got) === JSON.stringify(want); ok &&= pass; console.log(pass ? "PASS" : "FAIL", name, pass ? "" : `\n   got  ${JSON.stringify(got)}\n   want ${JSON.stringify(want)}`); };

// ---- 3 Dec: 0-0, everyone TIE in Excel; the admin had saved the real lineup ----
const names = ["Abid Kkpadi","Ameen Chengani","Anas A C","Hussain Cherur","Naseef Mangadan","Nisar PM","Nizar TSRA","Rashif Memattupara","Razik TK Mollappadi","Salman Pottammalmad","Shahabas Chengani","Shanoof Cherur","Shoukath PK Kkpadi","Yasin Cherur"];
const xl = { "Abid Kkpadi":"HT","Nisar PM":"FT (GK)","Razik TK Mollappadi":"HT","Shahabas Chengani":"HT","Shoukath PK Kkpadi":"FT (GK)" };
const day = { date: "2026-12-03", blue: 0, red: 0, players: names.map((n) => ({ name: n, time: xl[n] ?? "FT", result: "TIE", mom: false })) };
const id = Object.fromEntries([...names, "Firoz X", "Abid KMP"].map((n, i) => [n, "p" + i]));
const mid = { "2026-12-03": "m1" };
const saved = (n, team, time, position, is_sub = false, mom = false) => ({ match_id: "m1", player_id: id[n], team, time, position, is_sub, is_gk: position === "GK", mom });
const existing = [
  saved("Shoukath PK Kkpadi","red","FT (GK)","GK"), saved("Naseef Mangadan","red","FT","CB"), saved("Shanoof Cherur","red","FT","RWB"),
  saved("Anas A C","red","FT","LWB"), saved("Rashif Memattupara","red","FT","RF",false,true), saved("Nizar TSRA","red","FT","LF"),
  saved("Ameen Chengani","red","PART",null,true),                           // Ameen also played for red ...
  saved("Firoz X","red","PART",null,true),
  saved("Nisar PM","blue","FT (GK)","GK"), saved("Salman Pottammalmad","blue","FT","CB"), saved("Ameen Chengani","blue","FT","LWB"), // ... and blue
  saved("Hussain Cherur","blue","FT","RWB"), saved("Yasin Cherur","blue","FT","LF",false,true), saved("Shahabas Chengani","blue","HT","RF"),
  saved("Abid KMP","blue","PART",null,true), saved("Razik TK Mollappadi","blue","HT",null,true), saved("Abid Kkpadi","blue","HT",null,true),
];
let { rows, unknownTeamDays } = buildMatchRows({ days: [day], mid, id, existing });
const team = (n) => rows.filter((r) => r.player_id === id[n]).map((r) => r.team + ":" + r.time).join(",");
t("draw day keeps every saved team", names.filter((n) => n !== "Ameen Chengani").map((n) => [n, existing.find((e) => e.player_id === id[n]).team]).every(([n, tm]) => team(n).startsWith(tm)), true);
t("Ameen keeps BOTH team rows exactly as saved", team("Ameen Chengani"), "red:PART,blue:FT");
t("Short-play players that Excel doesn't list are kept", [team("Firoz X"), team("Abid KMP")], ["red:PART", "blue:PART"]);
t("MOM kept from the admin even though Excel has none", rows.filter((r) => r.mom).map((r) => r.player_id).sort(), [id["Rashif Memattupara"], id["Yasin Cherur"]].sort());
t("positions and SUB role kept", rows.find((r) => r.player_id === id["Razik TK Mollappadi"]).is_sub && rows.find((r) => r.player_id === id["Nizar TSRA"]).position === "LF", true);
t("no team is reported as unknown", unknownTeamDays, {});
t("total rows = 14 Excel players + Ameen's 2nd row + 2 short-play rows", rows.length, 17);

// ---- the OLD behaviour, for comparison: alternate teams by Excel row order on a draw ----
const oldTeams = day.players.map((p, i) => (i % 2 === 0 ? "blue" : "red"));
t("old logic put Shoukath (really red) on", oldTeams[names.indexOf("Shoukath PK Kkpadi")], "blue");
t("old logic put Naseef (really red) on", oldTeams[names.indexOf("Naseef Mangadan")], "blue");

// ---- a draw day that only exists in Excel: teams unknown -> reported ----
({ rows, unknownTeamDays } = buildMatchRows({ days: [day], mid, id, existing: [] }));
t("new draw day: all 14 flagged as unknown-team", unknownTeamDays["2026-12-03"].length, 14);

// ---- non-draw day: team from the score, saved position/sub kept, new player added ----
const d2 = { date: "2026-12-01", blue: 9, red: 0, players: [{ name: "Anas A C", time: "FT", result: "LOS", mom: false }, { name: "Yasin Cherur", time: "HT", result: "WON", mom: true }, { name: "Nisar PM", time: "FT (GK)", result: "WON", mom: false }] };
({ rows } = buildMatchRows({ days: [d2], mid: { "2026-12-01": "m2" }, id, existing: [{ match_id: "m2", player_id: id["Anas A C"], team: "blue", time: "FT", position: "CB", is_sub: true, is_gk: false, mom: false }] }));
t("non-draw: Anas (LOS, blue won 9-0) -> red; saved position/SUB kept", [rows[0].team, rows[0].position, rows[0].is_sub], ["red", "CB", true]);
t("non-draw: new players get team from the score; GK flag from time", [rows[1].team, rows[2].team, rows[2].is_gk, rows[2].position, rows[1].time], ["blue", "blue", true, "GK", "HT"]);
// ---- a saved non-PART row for a player Excel no longer lists is dropped (same as before) ----
({ rows } = buildMatchRows({ days: [d2], mid: { "2026-12-01": "m2" }, id, existing: [{ match_id: "m2", player_id: id["Abid KMP"], team: "red", time: "FT", position: null, is_sub: false, is_gk: false, mom: false }] }));
t("saved non-short row missing from Excel is dropped", rows.some((r) => r.player_id === id["Abid KMP"]), false);
console.log(ok ? "\nALL PASSED" : "\nSOME FAILED");
