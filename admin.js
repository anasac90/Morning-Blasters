import { live, sb } from "./api.js";
import { drawLineup, shareCanvas } from "./share.js";
import { FEES, GROUND_FEE, feeFor } from "./stats.js";

const app = document.getElementById("app");
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const $ = (s) => document.querySelector(s);
const today = () => new Date().toISOString().slice(0, 10);

if (!live) { app.innerHTML = `<div class="card">Supabase isn't configured yet. Fill in <code>config.js</code> (see README), then reload.</div>`; throw new Error("no config"); }

const c = await sb();
let players = [], tab = "match";

async function start() {
  const { data: { session } } = await c.auth.getSession();
  if (!session) return loginView();
  const { data: ok } = await c.rpc("is_admin");
  if (!ok) { app.innerHTML = `<div class="card">Logged in as ${esc(session.user.email)}, but this account is not an admin. <button class="btn alt" id="out">Log out</button></div>`; $("#out").onclick = logout; return; }
  await loadPlayers(); shell();
}
const logout = async () => { await c.auth.signOut(); location.reload(); };

function loginView() {
  app.innerHTML = `<div class="card"><h3>Admin login</h3><div class="rowf"><input type="email" id="em" placeholder="Email"><input type="password" id="pw" placeholder="Password"><button class="btn" id="go">Log in</button></div><div id="msg" class="muted"></div></div>`;
  $("#go").onclick = async () => {
    const { error } = await c.auth.signInWithPassword({ email: $("#em").value.trim(), password: $("#pw").value });
    if (error) $("#msg").textContent = error.message; else start();
  };
}

async function loadPlayers() {
  const { data, error } = await c.from("players").select("*").order("name");
  if (error) alert(error.message); players = data ?? [];
}

function shell() {
  app.innerHTML = `<nav id="tabs" style="position:static;margin-bottom:12px;border-radius:12px;overflow:hidden">
    <button data-t="match">Daily match</button><button data-t="players">Players</button><button data-t="fund">Fund</button><button data-t="import">Import history</button><button id="out">Log out</button></nav><div id="pane"></div>`;
  $("#out").onclick = logout;
  document.querySelectorAll("[data-t]").forEach((b) => (b.onclick = () => { tab = b.dataset.t; pane(); }));
  pane();
}
function pane() {
  document.querySelectorAll("[data-t]").forEach((b) => b.classList.toggle("on", b.dataset.t === tab));
  ({ match: matchPane, players: playersPane, fund: fundPane, import: importPane })[tab]();
}

/* ---------- Players ---------- */
const POSITIONS = ["GK", "LWB", "CB", "RWB", "LF", "RF"];
const posOpts = (cur) => `<option value="">–</option>` + POSITIONS.map((p) => `<option ${cur === p ? "selected" : ""}>${p}</option>`).join("");

function playersPane() {
  $("#pane").innerHTML = `<div class="card"><div class="rowf"><input type="text" id="np" placeholder="New player name"><button class="btn" id="add">Add player</button></div></div>
    <div class="card scroll"><table><tr><th></th><th>Name</th><th>Nickname (shown on lineup)</th><th>Position</th><th>Photo</th><th></th></tr>${players.map((p) => `<tr><td>${p.photo_url ? `<img class="av" src="${esc(p.photo_url)}">` : `<span class="av">${esc(p.name[0])}</span>`}</td>
    <td><input type="text" value="${esc(p.name)}" data-rename="${p.id}"></td>
    <td><input type="text" value="${esc(p.nickname || p.name)}" data-nick="${p.id}"></td>
    <td><select data-pos="${p.id}">${posOpts(p.position)}</select></td>
    <td><label class="link">Upload <input type="file" accept="image/*" hidden data-photo="${p.id}"></label>${p.photo_url ? ` · <a class="link" data-delphoto="${p.id}">Delete</a>` : ""}</td>
    <td><label><input type="checkbox" data-active="${p.id}" ${p.active ? "checked" : ""}> active</label></td></tr>`).join("")}</table></div>`;
  $("#add").onclick = async () => {
    const name = $("#np").value.trim(); if (!name) return;
    const { error } = await c.from("players").insert({ name, nickname: name }); if (error) return alert(error.message);
    await loadPlayers(); playersPane();
  };
  const upd = async (id, patch) => { const { error } = await c.from("players").update(patch).eq("id", id); if (error) alert(error.message); };
  document.querySelectorAll("[data-rename]").forEach((i) => (i.onchange = () => upd(i.dataset.rename, { name: i.value.trim() })));
  document.querySelectorAll("[data-nick]").forEach((i) => (i.onchange = () => {
    const p = players.find((x) => x.id === i.dataset.nick); const v = i.value.trim() || p.name;
    i.value = v; upd(p.id, { nickname: v });
  }));
  document.querySelectorAll("[data-pos]").forEach((i) => (i.onchange = () => upd(i.dataset.pos, { position: i.value || null })));
  document.querySelectorAll("[data-active]").forEach((i) => (i.onchange = () => upd(i.dataset.active, { active: i.checked })));
  document.querySelectorAll("[data-photo]").forEach((i) => (i.onchange = async () => {
    const f = i.files[0]; if (!f) return;
    const blob = await resize(f, 500), path = `${i.dataset.photo}.jpg`;
    const up = await c.storage.from("avatars").upload(path, blob, { upsert: true, contentType: "image/jpeg" });
    if (up.error) return alert(up.error.message);
    const url = c.storage.from("avatars").getPublicUrl(path).data.publicUrl + "?v=" + Date.now();
    await upd(i.dataset.photo, { photo_url: url });
    await loadPlayers(); playersPane();
  }));
  document.querySelectorAll("[data-delphoto]").forEach((a) => (a.onclick = async () => {
    if (!confirm("Delete this profile photo?")) return;
    const rm = await c.storage.from("avatars").remove([`${a.dataset.delphoto}.jpg`]);
    if (rm.error) return alert(rm.error.message);
    await upd(a.dataset.delphoto, { photo_url: null });
    await loadPlayers(); playersPane();
  }));
}
function resize(file, max) {
  return new Promise((res) => {
    const img = new Image(); img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height)), cv = document.createElement("canvas");
      cv.width = img.width * s; cv.height = img.height * s; cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
      cv.toBlob(res, "image/jpeg", 0.85);
    }; img.src = URL.createObjectURL(file);
  });
}

/* ---------- Daily match ---------- */
let sel = {}; // playerId -> {team,time,pos,sub,mom}  (only players who are in THIS match)
const blank = (p, team) => ({ team, time: "FT", pos: p?.position || "", sub: false, mom: false });
const nm = (p) => p.nickname || p.name;
const pById = (id) => players.find((x) => x.id === id);
const say = (t) => ($("#msg").textContent = t);

function matchPane() {
  $("#pane").innerHTML = `<div class="card"><div class="rowf">
      <input type="date" id="dt" value="${today()}"><button class="btn alt" id="ld">Load this date</button>
      <label class="blue">Blue <input type="number" id="bs" min="0" value="0" style="width:70px"></label>
      <label class="red">Red <input type="number" id="rs" min="0" value="0" style="width:70px"></label></div>
      <div class="rowf"><b>Add player:</b>
        <input type="text" id="addp" list="plist" placeholder="Type a name…" autocomplete="off"><datalist id="plist"></datalist>
        <select id="addt"><option value="blue">to Blue</option><option value="red">to Red</option></select>
        <button class="btn" id="addb">Add</button></div>
      <div class="scroll"><table id="pt"></table></div>
      <div id="sum" style="margin:10px 0"></div>
      <p class="muted">Time: FT = 45+ min · HT = 15+ min · Short = played less than 15 min (e.g. injury) – shown in the lineup but not counted as played and not charged. Goalkeepers play free. Positions you set are remembered for next time.</p>
      <div class="rowf"><button class="btn" id="save">Save match</button><button class="btn alt" id="prev">Preview lineup</button><button class="btn alt" id="shr">Share lineup (WhatsApp)</button></div><div id="msg" class="muted"></div>
      <div id="cv"></div></div>`;
  sel = {}; drawTable();
  $("#ld").onclick = loadDay; $("#save").onclick = save; $("#addb").onclick = addPlayer;
  $("#addp").onkeydown = (e) => e.key === "Enter" && addPlayer();
  $("#prev").onclick = preview;
  $("#shr").onclick = async () => { const d = dayObj(); if (d) shareCanvas(await drawLineup(d), `lineup-${d.date}.png`); };
}

async function addPlayer() {
  const q = $("#addp").value.trim(); if (!q) return;
  const lq = q.toLowerCase(), has = (x) => x.name.toLowerCase().includes(lq) || (x.nickname || "").toLowerCase().includes(lq);
  let p = players.find((x) => x.name.toLowerCase() === lq) || players.find((x) => (x.nickname || "").toLowerCase() === lq);
  if (!p) {
    const m = players.filter(has);
    if (m.length === 1) p = m[0];
    else if (m.length > 1) return say(`More than one player matches "${q}" – pick one from the list.`);
  }
  if (!p) {
    if (!confirm(`No player called "${q}". Create a new player?`)) return;
    const { data, error } = await c.from("players").insert({ name: q, nickname: q }).select().single();
    if (error) return say(error.message);
    await loadPlayers(); if (!pById(data.id)) players.push(data); p = pById(data.id);
  }
  if (sel[p.id]) return say(`${nm(p)} is already in this match.`);
  sel[p.id] = blank(p, $("#addt").value);
  $("#addp").value = ""; say(""); drawTable(); $("#addp").focus();
}

function drawTable() {
  const ids = Object.keys(sel).filter(pById).sort((a, b) => sel[a].team.localeCompare(sel[b].team) || nm(pById(a)).localeCompare(nm(pById(b))));
  $("#plist").innerHTML = [...players].sort((a, b) => a.name.localeCompare(b.name)).filter((p) => !sel[p.id])
    .map((p) => `<option value="${esc(p.name)}"${p.nickname && p.nickname !== p.name ? ` label="${esc(p.nickname)}"` : ""}></option>`).join("");
  $("#pt").innerHTML = ids.length
    ? `<tr><th>Player</th><th>Team</th><th>Time</th><th>Role</th><th>Position</th><th>MOM</th><th>Fee</th><th></th></tr>` + ids.map((id) => {
      const s = sel[id], p = pById(id), fee = feeFor(s.time, s.pos);
      return `<tr data-id="${id}"><td class="${s.team}">${esc(nm(p))}</td>
        <td><select data-k="team"><option value="blue" ${s.team === "blue" ? "selected" : ""}>Blue</option><option value="red" ${s.team === "red" ? "selected" : ""}>Red</option></select></td>
        <td><select data-k="time"><option value="FT" ${s.time === "FT" ? "selected" : ""}>FT (45+ min)</option><option value="HT" ${s.time === "HT" ? "selected" : ""}>HT (15+ min)</option><option value="PART" ${s.time === "PART" ? "selected" : ""}>Short (&lt;15 min)</option></select></td>
        <td><select data-k="sub"><option value="0">Starting</option><option value="1" ${s.sub ? "selected" : ""}>SUB</option></select></td>
        <td><select data-k="pos">${posOpts(s.pos)}</select></td>
        <td><input type="checkbox" data-k="mom" ${s.mom ? "checked" : ""}></td>
        <td>${s.pos === "GK" ? "free" : "₹" + fee}</td>
        <td><a class="link" data-rm="${id}" title="Remove from match">✕</a></td></tr>`;
    }).join("")
    : `<tr><td class="muted">No players in this match yet – add players above.</td></tr>`;
  document.querySelectorAll("#pt [data-k]").forEach((el) => (el.onchange = () => {
    const id = el.closest("tr").dataset.id, s = sel[id], k = el.dataset.k;
    s[k] = el.type === "checkbox" ? el.checked : k === "sub" ? el.value === "1" : el.value;
    if (k !== "mom" && k !== "sub") drawTable(); else summary();
  }));
  document.querySelectorAll("#pt [data-rm]").forEach((a) => (a.onclick = () => { delete sel[a.dataset.rm]; drawTable(); }));
  summary();
}

function summary() {
  const rows = Object.values(sel), n = (f) => rows.filter(f).length;
  const gk = n((s) => s.pos === "GK"), ft = n((s) => s.time === "FT" && s.pos !== "GK"), ht = n((s) => s.time === "HT" && s.pos !== "GK"), part = n((s) => s.time === "PART");
  const got = rows.reduce((t, s) => t + feeFor(s.time, s.pos), 0), diff = got - GROUND_FEE;
  $("#sum").innerHTML = `<b>${rows.length}</b> players · ${ft} FT × ₹${FEES.FT} + ${ht} HT × ₹${FEES.HT} (GK free: ${gk}${part ? `, short play: ${part}` : ""}) = <b>₹${got}</b> collected · ground fee ₹${GROUND_FEE} · ` +
    (diff >= 0 ? `<b style="color:var(--green)">surplus ₹${diff}</b>` : `<b class="red">shortfall ₹${-diff}</b>`);
}

async function loadDay() {
  const date = $("#dt").value;
  const { data } = await c.from("matches").select("id,blue_score,red_score,match_players(player_id,team,time,mom,position,is_sub)").eq("date", date).maybeSingle();
  sel = {}; if (!data) { $("#bs").value = 0; $("#rs").value = 0; say("No match on this date yet – add the players."); return drawTable(); }
  $("#bs").value = data.blue_score; $("#rs").value = data.red_score;
  data.match_players.forEach((r) => (sel[r.player_id] = { team: r.team, time: r.time, pos: r.position || "", sub: r.is_sub, mom: r.mom }));
  say("Loaded."); drawTable();
}
function check(rows) {
  for (const team of ["blue", "red"]) {
    const st = rows.filter(([, s]) => s.team === team && !s.sub);
    if (st.length > 6) return `${team}: more than 6 starting players – set some as SUB.`;
    const seen = new Set();
    for (const [, s] of st) { if (s.pos) { if (seen.has(s.pos)) return `${team}: position ${s.pos} used twice.`; seen.add(s.pos); } }
  }
  return null;
}
async function save() {
  const date = $("#dt").value, rows = Object.entries(sel);
  if (!date || !rows.length) return say("Pick a date and add at least one player.");
  const problem = check(rows); if (problem) return say("⚠ " + problem);
  const { data: m, error } = await c.from("matches").upsert({ date, blue_score: +$("#bs").value, red_score: +$("#rs").value }, { onConflict: "date" }).select().single();
  if (error) return say(error.message);
  const del = await c.from("match_players").delete().eq("match_id", m.id); if (del.error) return say(del.error.message);
  const ins = await c.from("match_players").insert(rows.map(([player_id, s]) => ({ match_id: m.id, player_id, team: s.team, time: s.time, position: s.pos || null, is_sub: s.sub, is_gk: s.pos === "GK", mom: s.mom })));
  if (ins.error) return say(ins.error.message.includes("time_check") ? "Run supabase/migration-3.sql in Supabase first (needed for 'Short' play)." : ins.error.message);
  // remember each starter's position for next time
  await Promise.all(rows.filter(([, s]) => s.pos && !s.sub).map(([id, s]) => c.from("players").update({ position: s.pos }).eq("id", id)));
  await loadPlayers();
  say(`Saved ${rows.length} players ✔`);
}
function dayObj() {
  const rows = Object.entries(sel); if (!rows.length) { say("Add players first."); return null; }
  return { date: $("#dt").value, blue: +$("#bs").value, red: +$("#rs").value,
    players: rows.map(([id, s]) => { const p = pById(id); return { name: p.name, nick: nm(p), photo: p.photo_url, team: s.team, time: s.time, position: s.pos, sub: s.sub, gk: s.pos === "GK", mom: s.mom }; }) };
}
async function preview() { const d = dayObj(); if (!d) return; $("#cv").replaceChildren(await drawLineup(d)); }

/* ---------- Fund ---------- */
async function fundPane() {
  const { data, error } = await c.from("fund").select("player_id,balance,as_of");
  if (error) return ($("#pane").innerHTML = `<div class="card">${esc(error.message)}</div>`);
  const bal = Object.fromEntries(data.map((r) => [r.player_id, Number(r.balance)]));
  $("#pane").innerHTML = `<div class="card"><p class="muted">Balance: negative = pending to pay, positive = paid extra. Normally this is filled by the Excel sync; edit here only to correct something. Changes save automatically.</p>
    <div class="rowf"><input type="text" id="ff" placeholder="Search player…"></div><div class="scroll"><table id="ft"></table></div></div>`;
  const draw = () => {
    const f = $("#ff").value.toLowerCase();
    $("#ft").innerHTML = `<tr><th>Player</th><th>Balance (₹)</th></tr>` + [...players].sort((a, b) => (bal[a.id] ?? 0) - (bal[b.id] ?? 0)).filter((p) => p.name.toLowerCase().includes(f) && (f || bal[p.id])).map((p) =>
      `<tr><td>${esc(p.name)}</td><td><input type="number" data-f="${p.id}" value="${bal[p.id] ?? 0}" style="width:110px"></td></tr>`).join("");
    document.querySelectorAll("[data-f]").forEach((i) => (i.onchange = async () => {
      const v = Number(i.value) || 0; bal[i.dataset.f] = v;
      const { error } = await c.from("fund").upsert({ player_id: i.dataset.f, balance: v, as_of: today(), updated_at: new Date().toISOString() }, { onConflict: "player_id" });
      if (error) alert(error.message);
    }));
  };
  $("#ff").oninput = draw; draw();
}

/* ---------- Import old Excel data (data/*.json) ---------- */
function importPane() {
  $("#pane").innerHTML = `<div class="card"><p>Imports every month listed in <code>data/months.json</code> (the converted Excel files) into the database. Safe to run again – matches are updated, not duplicated.</p>
    <button class="btn" id="imp">Import history</button><div id="log" class="muted"></div></div>`;
  $("#imp").onclick = runImport;
}
async function runImport() {
  const log = (t) => ($("#log").textContent += t + "\n");
  $("#imp").disabled = true;
  const months = await (await fetch("data/months.json")).json();
  for (const m of months) {
    const mo = await (await fetch(`data/${m}.json`)).json();
    const names = [...new Set(mo.days.flatMap((d) => d.players.map((p) => p.name)))];
    let r = await c.from("players").upsert(names.map((name) => ({ name })), { onConflict: "name", ignoreDuplicates: true });
    if (r.error) { log(m + ": " + r.error.message); continue; }
    const { data: pl } = await c.from("players").select("id,name").in("name", names);
    const id = Object.fromEntries(pl.map((p) => [p.name, p.id]));
    r = await c.from("matches").upsert(mo.days.map((d) => ({ date: d.date, blue_score: d.blue, red_score: d.red })), { onConflict: "date" }).select("id,date");
    if (r.error) { log(m + ": " + r.error.message); continue; }
    const mid = Object.fromEntries(r.data.map((x) => [x.date, x.id]));
    await c.from("match_players").delete().in("match_id", r.data.map((x) => x.id));
    const rows = mo.days.flatMap((d) => d.players.map((p, i) => {
      const blueWon = d.blue > d.red, draw = d.blue === d.red;
      const blue = draw ? i % 2 === 0 : (p.result === "WON") === blueWon;
      return { match_id: mid[d.date], player_id: id[p.name], team: blue ? "blue" : "red", time: p.time.startsWith("HT") || p.time === "HT" ? "HT" : "FT", is_gk: /GK/.test(p.time), mom: p.mom };
    }));
    r = await c.from("match_players").insert(rows);
    log(r.error ? `${m}: ${r.error.message}` : `${m}: ${mo.days.length} days, ${rows.length} entries ✔`);
  }
  log("Done."); $("#imp").disabled = false;
}

start();
