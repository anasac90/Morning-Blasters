// Sync monthly Excel sheets into Supabase.
// Usage (from the project folder):
//   node --env-file=scripts/.env scripts/sync.mjs "C:\path\November_2026.xlsm" [more files]
//   add --dry to only print what would be written.
// Needs Node 20.6+ and:  cd scripts && npm install
import ExcelJS from "exceljs";
import { createClient } from "@supabase/supabase-js";

const args = process.argv.slice(2);
const dry = args.includes("--dry");
const files = args.filter((a) => !a.startsWith("--"));
const { SUPABASE_URL, SUPABASE_ANON_KEY, SYNC_EMAIL, SYNC_PASSWORD } = process.env;
if (!files.length) { console.log("Give at least one Excel file."); process.exit(1); }
if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SYNC_EMAIL || !SYNC_PASSWORD) { console.log("Missing values in scripts/.env"); process.exit(1); }

const MOM_FILL = "FF00B050", HEADER_ROW = 12, SCORE_ROW = 13, FIRST_PLAYER_ROW = 15, FIRST_DAY_COL = 12, BLOCK = 6;

// Plain value of a cell (handles formulas, rich text, dates)
function val(cell) {
  const v = cell.value;
  if (v && typeof v === "object" && !(v instanceof Date)) {
    if ("result" in v) return v.result;
    if ("richText" in v) return v.richText.map((t) => t.text).join("");
  }
  return v;
}

async function readDays(path) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path);
  const ws = wb.worksheets[0];
  const days = [], balances = {}, fundDaily = [];
  let lastCol = null;
  for (let c = FIRST_DAY_COL; c <= ws.columnCount; c += BLOCK) {
    const d = val(ws.getCell(HEADER_ROW, c));
    if (!(d instanceof Date)) continue;
    const blue = Number(val(ws.getCell(SCORE_ROW, c + 2))) || 0;
    const red = Number(val(ws.getCell(SCORE_ROW, c + 4))) || 0;
    const players = [];
    for (let r = FIRST_PLAYER_ROW; val(ws.getCell(r, 5)); r++) {
      const name = String(val(ws.getCell(r, 5))).trim();
      const time = val(ws.getCell(r, c + 2));
      const st = ws.getCell(r, c + 3);
      const result = val(st);
      if (time && time !== "NA" && ["WON", "LOS", "TIE", "NR"].includes(result)) {
        const argb = st.fill?.type === "pattern" ? st.fill.fgColor?.argb : null;
        players.push({ name, time: String(time), result, mom: argb === MOM_FILL });
      }
    }
    if (players.length) {
      const iso = d.toISOString().slice(0, 10);
      days.push({ date: iso, blue, red, players });
      fundDaily.push({
        date: iso,
        expenses: Number(val(ws.getCell(5, c))) || 0,
        other_income: Number(val(ws.getCell(6, c))) || 0,
        advance: Number(val(ws.getCell(8, c))) || 0,
        pending: Number(val(ws.getCell(9, c))) || 0,
        actual_balance: Number(val(ws.getCell(10, c))) || 0,
      });
      lastCol = c;
    }
  }
  // Fund: running balance of every player on the last played day (negative = pending, positive = paid extra)
  if (lastCol) {
    for (let r = FIRST_PLAYER_ROW; val(ws.getCell(r, 5)); r++) {
      const name = String(val(ws.getCell(r, 5))).trim();
      const raw = val(ws.getCell(r, lastCol + 5));
      const b = raw == null || raw === "" ? 0 : Number(raw);
      if (!Number.isNaN(b)) balances[name] = b;
    }
  }
  return { days, balances, fundDaily, asOf: days.length ? days[days.length - 1].date : null };
}

const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const fail = (what, error) => { console.error(`✖ ${what}: ${error.message}`); process.exit(1); };

if (!dry) {
  const { error } = await sb.auth.signInWithPassword({ email: SYNC_EMAIL, password: SYNC_PASSWORD });
  if (error) fail("Login", error);
  const { data: ok } = await sb.rpc("is_admin");
  if (!ok) fail("Login", new Error("this account is not an admin"));
}

for (const file of files.filter((f) => !f.startsWith("--"))) {
  const { days, balances, fundDaily, asOf } = await readDays(file);
  const owing = Object.values(balances).filter((b) => b < 0), extra = Object.values(balances).filter((b) => b > 0);
  const entries = days.reduce((n, d) => n + d.players.length, 0);
  console.log(`${file}: ${days.length} days, ${entries} player entries`);
  if (dry) {
    days.slice(-3).forEach((d) => console.log("  ", d.date, `${d.blue}:${d.red}`, d.players.length, "players"));
    console.log(`   fund as of ${asOf}: ${owing.length} pending (₹${-owing.reduce((a, b) => a + b, 0)}), ${extra.length} paid extra (₹${extra.reduce((a, b) => a + b, 0)})`);
    continue;
  }

  const fundNames = Object.keys(balances);
  const names = [...new Set([...days.flatMap((d) => d.players.map((p) => p.name)), ...fundNames])];
  let r = await sb.from("players").upsert(names.map((name) => ({ name })), { onConflict: "name", ignoreDuplicates: true });
  if (r.error) fail("players", r.error);

  const { data: pl, error: e1 } = await sb.from("players").select("id,name,position").in("name", names);
  if (e1) fail("players", e1);
  const id = Object.fromEntries(pl.map((p) => [p.name, p.id]));
  const defaultPos = Object.fromEntries(pl.map((p) => [p.name, p.position]));



  r = await sb.from("matches").upsert(days.map((d) => ({ date: d.date, blue_score: d.blue, red_score: d.red })), { onConflict: "date" }).select("id,date");
  if (r.error) fail("matches", r.error);
  const mid = Object.fromEntries(r.data.map((x) => [x.date, x.id]));

  const matchIds = r.data.map((x) => x.id);

  // Preserve manually set Role (is_sub), Position, and Short (PART) rows before replacing
  const { data: existing, error: eOld } = await sb
    .from("match_players")
    .select("match_id,player_id,team,time,is_gk,mom,position,is_sub")
    .in("match_id", matchIds);
  if (eOld) fail("read existing match_players", eOld);

  const prevExact = new Map();
  const prevByPlayer = new Map();
  const partRows = [];
  for (const ex of existing ?? []) {
    if (ex.time === "PART") partRows.push(ex);
    const saved = { position: ex.position, is_sub: ex.is_sub };
    prevExact.set(`${ex.match_id}|${ex.player_id}|${ex.team}`, saved);
    if (!prevByPlayer.has(`${ex.match_id}|${ex.player_id}`)) {
      prevByPlayer.set(`${ex.match_id}|${ex.player_id}`, saved);
    }
  }

  const del = await sb.from("match_players").delete().in("match_id", matchIds);
  if (del.error) fail("clear old rows", del.error);

  const seen = new Set();
  const rows = days.flatMap((d) => d.players.map((p, i) => {
    const draw = d.blue === d.red, blue = draw ? i % 2 === 0 : (p.result === "WON") === (d.blue > d.red);
    const match_id = mid[d.date], player_id = id[p.name], team = blue ? "blue" : "red";
    const is_gk_ht = /GK\s*\+\s*HT/i.test(p.time);
    const is_ht_gk = !is_gk_ht && /HT/i.test(p.time) && /GK/i.test(p.time);
    const is_full_gk = !is_gk_ht && !is_ht_gk && /GK/i.test(p.time);
    const key = `${match_id}|${player_id}|${team}`;
    seen.add(key);
    const old = prevExact.get(key) ?? prevByPlayer.get(`${match_id}|${player_id}`);
    const position = old?.position || (is_full_gk || is_ht_gk ? "GK" : defaultPos[p.name] || "");
    const time = is_gk_ht
      ? "GK + HT"
      : is_ht_gk
        ? "HT (GK)"
        : is_full_gk
          ? "FT (GK)"
          : /^HT/i.test(p.time)
            ? "HT"
            : "FT";
    return {
      match_id,
      player_id,
      team,
      time,
      is_gk: is_full_gk || is_ht_gk || position === "GK",
      mom: p.mom,
      position,
      is_sub: old?.is_sub ?? false,
    };
  }));

  // Keep any manually added Short (PART) entries from Daily Match
  for (const ex of partRows) {
    const key = `${ex.match_id}|${ex.player_id}|${ex.team}`;
    if (!seen.has(key)) {
      seen.add(key);
      rows.push({
        match_id: ex.match_id,
        player_id: ex.player_id,
        team: ex.team,
        time: "PART",
        is_gk: false,
        mom: false,
        position: ex.position || null,
        is_sub: ex.is_sub ?? false,
      });
    }
  }

  const ins = await sb.from("match_players").insert(rows);
  if (ins.error) fail("entries", ins.error);
  console.log(`  ✔ synced ${days.length} days`);

  // Daily committee fund history (safe to upsert for any month)
  if (fundDaily.length) {
    const now = new Date().toISOString();
    const fd = await sb.from("fund_daily").upsert(fundDaily.map((x) => ({ ...x, updated_at: now })), { onConflict: "date" });
    if (fd.error) fail("fund_daily", fd.error);
    console.log(`  ✔ committee fund synced for ${fundDaily.length} days`);
  }

  // Fund snapshot – only if this file is not older than what is already stored
  const { data: latest } = await sb.from("fund").select("as_of").order("as_of", { ascending: false }).limit(1);
  if (latest?.[0]?.as_of && latest[0].as_of > asOf) {
    console.log(`  (fund skipped: database already has newer balances from ${latest[0].as_of})`);
    continue;
  }

  // Clear old/stale rows so removed or renamed players don't linger
  const delF = await sb.from("fund").delete().not("player_id", "is", null);
  if (delF.error) fail("clear old fund", delF.error);

  const fundRows = names
    .filter((n) => balances[n] && balances[n] !== 0)
    .map((n) => ({ player_id: id[n], balance: balances[n], as_of: asOf, updated_at: new Date().toISOString() }));

  if (fundRows.length) {
    const f = await sb.from("fund").insert(fundRows);
    if (f.error) fail("fund", f.error);
  }
  console.log(`  ✔ fund updated for ${fundRows.length} players (as of ${asOf})`);
}
