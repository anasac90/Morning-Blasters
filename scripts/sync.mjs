// Sync monthly Excel sheets into Supabase.
// Usage (from the project folder):
//   node --env-file=scripts/.env scripts/sync.mjs "C:\path\November_2026.xlsm" [more files]
//   add --dry to only print what would be written.
// Needs Node 20.6+ and:  cd scripts && npm install
import ExcelJS from "exceljs";
import { createClient } from "@supabase/supabase-js";
import { buildMatchRows } from "./sync-merge.mjs";

const args = process.argv.slice(2);
const dry = args.includes("--dry");
const backfill = args.includes("--backfill");   // first run after adding the warning feature: record payment dates but keep existing warnings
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
  const days = [], balances = {}, fundDaily = [], arrearsPaid = {};
  const prevQ = new Map();   // running balance per player at the end of the previous day block
  let lastCol = null;
  for (let c = FIRST_DAY_COL; c <= ws.columnCount; c += BLOCK) {
    const d = val(ws.getCell(HEADER_ROW, c));
    if (!(d instanceof Date)) continue;
    const iso = d.toISOString().slice(0, 10);
    // Arrears payment = a PENDING player whose balance went UP on this day. Paying only the day's own fee leaves the
    // balance unchanged, so it does not count. (Balance before the first day of the sheet = "Pre Balance", column C.)
    for (let r = FIRST_PLAYER_ROW; val(ws.getCell(r, 5)); r++) {
      const name = String(val(ws.getCell(r, 5))).trim();
      const raw = val(ws.getCell(r, c + 5));
      const q = raw == null || raw === "" ? NaN : Number(raw);
      if (Number.isNaN(q)) continue;
      const before = prevQ.has(name) ? prevQ.get(name) : Number(val(ws.getCell(r, 3))) || 0;
      if (before < 0 && q - before > 0.009) arrearsPaid[name] = iso;
      prevQ.set(name, q);
    }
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
  return { days, balances, fundDaily, arrearsPaid, asOf: days.length ? days[days.length - 1].date : null };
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
  const { days, balances, fundDaily, arrearsPaid, asOf } = await readDays(file);
  const owing = Object.values(balances).filter((b) => b < 0), extra = Object.values(balances).filter((b) => b > 0);
  const entries = days.reduce((n, d) => n + d.players.length, 0);
  console.log(`${file}: ${days.length} days, ${entries} player entries`);
  if (dry) {
    days.slice(-3).forEach((d) => console.log("  ", d.date, `${d.blue}:${d.red}`, d.players.length, "players"));
    days.filter((d) => d.blue === d.red).forEach((d) => console.log(`   ${d.date} is a draw: Excel has no team information, so the teams saved in the database are kept`));
    console.log(`   ${Object.keys(arrearsPaid).length} player(s) paid toward a pending balance in this file (their match-day counter restarts)`);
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

  // What the admin already saved (teams, positions, SUB role, MOM, short-play rows, players on both teams)
  const { data: existing, error: eOld } = await sb
    .from("match_players")
    .select("match_id,player_id,team,time,is_gk,mom,position,is_sub")
    .in("match_id", matchIds);
  if (eOld) fail("read existing match_players", eOld);

  // Excel cannot tell the teams on a draw (everyone is TIE, score is equal), so saved teams are kept - see sync-merge.mjs
  const { rows, unknownTeamDays } = buildMatchRows({ days, mid, id, defaultPos, existing: existing ?? [] });

  const del = await sb.from("match_players").delete().in("match_id", matchIds);
  if (del.error) fail("clear old rows", del.error);
  const ins = await sb.from("match_players").insert(rows);
  if (ins.error) {
    await sb.from("match_players").insert(existing ?? []);   // put the old rows back so a failed insert never leaves a day empty
    fail("entries", ins.error);
  }
  console.log(`  ✔ synced ${days.length} days`);
  for (const [date, who] of Object.entries(unknownTeamDays)) {
    console.log(`  ⚠ ${date}: draw with no saved lineup - Excel cannot tell the teams, so ${who.length} players got placeholder teams.`);
    console.log(`    Open Admin > Daily match for ${date} and set the real teams (stats are already correct for a draw).`);
  }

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
  } else {

  // Update balances in place so warning_level and last_paid_date set in the admin are NOT wiped.
  const fundRows = names
    .filter((n) => balances[n] && balances[n] !== 0)
    .map((n) => ({ player_id: id[n], balance: balances[n], as_of: asOf, updated_at: new Date().toISOString() }));
  if (fundRows.length) {
    const f = await sb.from("fund").upsert(fundRows, { onConflict: "player_id" });
    if (f.error) fail("fund", f.error);
  }
  // Remove rows of players whose balance is now zero so they don't linger
  const keep = new Set(fundRows.map((x) => x.player_id));
  const { data: allFund, error: eF } = await sb.from("fund").select("player_id");
  if (eF) fail("read fund", eF);
  const stale = (allFund ?? []).map((x) => x.player_id).filter((p) => !keep.has(p));
  for (let i = 0; i < stale.length; i += 40) {
    const delF = await sb.from("fund").delete().in("player_id", stale.slice(i, i + 40));
    if (delF.error) fail("clear old fund", delF.error);
  }
  console.log(`  ✔ fund updated for ${fundRows.length} players (as of ${asOf})`);
  }

  // Players who paid toward their pending balance: restart their match-day counter and clear their warning.
  // A payment only counts when it is NEWER than the last one we know about, so running the sync again changes nothing
  // (and never wipes a warning the admin gave after that payment).
  const payers = Object.entries(arrearsPaid).filter(([n]) => id[n]);
  if (payers.length) {
    const known = {};
    for (let i = 0; i < payers.length; i += 40) {
      const { data: fr, error: eP } = await sb.from("fund").select("player_id,last_arrears_paid_date").in("player_id", payers.slice(i, i + 40).map(([n]) => id[n]));
      if (eP) fail("read fund payment dates (run supabase/migration-6.sql first?)", eP);
      for (const x of fr ?? []) known[x.player_id] = x.last_arrears_paid_date;
    }
    let restarted = 0;
    for (const [n, day] of payers) {
      const pid = id[n];
      if (!(pid in known)) continue;                       // no fund row = balance is zero, nothing pending
      if (known[pid] && known[pid] >= day) continue;       // already recorded
      const patch = { last_arrears_paid_date: day, updated_at: new Date().toISOString(), ...(backfill ? {} : { warning_level: 0 }) };
      const u = await sb.from("fund").update(patch).eq("player_id", pid);
      if (u.error) fail("fund payment date", u.error);
      restarted++;
    }
    console.log(`  ✔ ${restarted} pending player(s) paid toward their balance${backfill ? " (dates recorded, warnings kept)" : ": match-day counter restarted and warning cleared"}`);
  }
}
