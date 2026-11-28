import { live, sb } from "./api.js";
import { drawLineup, shareCanvas } from "./share.js";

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
let sel = {}; // playerId -> {team,time,pos,sub,mom}
const blank = (p) => ({ team: "", time: "FT", pos: p?.position || "", sub: false, mom: false });
function matchPane() {
  $("#pane").innerHTML = `<div class="card"><div class="rowf">
      <input type="date" id="dt" value="${today()}"><button class="btn alt" id="ld">Load this date</button>
      <label class="blue">Blue <input type="number" id="bs" min="0" value="0" style="width:70px"></label>
      <label class="red">Red <input type="number" id="rs" min="0" value="0" style="width:70px"></label></div>
      <div class="rowf"><input type="text" id="flt" placeholder="Search player…"></div>
      <div class="scroll"><table id="pt"></table></div>
      <p class="muted">Positions: GK, LWB, CB, RWB (back), LF, RF (front). Starting = on the pitch, SUB = bench. Positions you set are remembered for next time.</p>
      <div class="rowf"><button class="btn" id="save">Save match</button><button class="btn alt" id="prev">Preview lineup</button><button class="btn alt" id="shr">Share lineup (WhatsApp)</button></div><div id="msg" class="muted"></div>
      <div id="cv"></div></div>`;
  sel = {}; drawTable();
  $("#flt").oninput = drawTable; $("#ld").onclick = loadDay; $("#save").onclick = save;
  $("#prev").onclick = preview;
  $("#shr").onclick = async () => { const d = dayObj(); if (d) shareCanvas(await drawLineup(d), `lineup-${d.date}.png`); };
}
function drawTable() {
  const f = $("#flt").value.toLowerCase();
  $("#pt").innerHTML = `<tr><th>Player</th><th>Team</th><th>Time</th><th>Role</th><th>Position</th><th>MOM</th></tr>` + players.filter((p) => (p.active || sel[p.id]) && (p.name + (p.nickname ?? "")).toLowerCase().includes(f)).map((p) => {
    const s = sel[p.id] ?? blank(p);
    return `<tr data-id="${p.id}"><td>${esc(p.nickname || p.name)}</td>
      <td><select data-k="team"><option value="">–</option><option value="blue" ${s.team === "blue" ? "selected" : ""}>Blue</option><option value="red" ${s.team === "red" ? "selected" : ""}>Red</option></select></td>
      <td><select data-k="time"><option ${s.time === "FT" ? "selected" : ""}>FT</option><option ${s.time === "HT" ? "selected" : ""}>HT</option></select></td>
      <td><select data-k="sub"><option value="0">Starting</option><option value="1" ${s.sub ? "selected" : ""}>SUB</option></select></td>
      <td><select data-k="pos">${posOpts(s.pos)}</select></td>
      <td><input type="checkbox" data-k="mom" ${s.mom ? "checked" : ""}></td></tr>`;
  }).join("");
  document.querySelectorAll("#pt [data-k]").forEach((el) => (el.onchange = () => {
    const id = el.closest("tr").dataset.id, p = players.find((x) => x.id === id);
    const s = sel[id] ?? (sel[id] = blank(p)), k = el.dataset.k;
    s[k] = el.type === "checkbox" ? el.checked : k === "sub" ? el.value === "1" : el.value;
    if (!s.team) delete sel[id];
    if (k === "team") drawTable();
  }));
}
async function loadDay() {
  const date = $("#dt").value;
  const { data } = await c.from("matches").select("id,blue_score,red_score,match_players(player_id,team,time,mom,position,is_sub)").eq("date", date).maybeSingle();
  sel = {}; if (!data) { $("#bs").value = 0; $("#rs").value = 0; $("#msg").textContent = "No match on this date yet – fill it in."; return drawTable(); }
  $("#bs").value = data.blue_score; $("#rs").value = data.red_score;
  data.match_players.forEach((r) => (sel[r.player_id] = { team: r.team, time: r.time, pos: r.position || "", sub: r.is_sub, mom: r.mom }));
  $("#msg").textContent = "Loaded."; drawTable();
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
  const date = $("#dt").value, rows = Object.entries(sel).filter(([, s]) => s.team);
  if (!date || !rows.length) return ($("#msg").textContent = "Pick a date and at least one player.");
  const problem = check(rows); if (problem) return ($("#msg").textContent = "⚠ " + problem);
  const { data: m, error } = await c.from("matches").upsert({ date, blue_score: +$("#bs").value, red_score: +$("#rs").value }, { onConflict: "date" }).select().single();
  if (error) return ($("#msg").textContent = error.message);
  const del = await c.from("match_players").delete().eq("match_id", m.id); if (del.error) return ($("#msg").textContent = del.error.message);
  const ins = await c.from("match_players").insert(rows.map(([player_id, s]) => ({ match_id: m.id, player_id, team: s.team, time: s.time, position: s.pos || null, is_sub: s.sub, is_gk: s.pos === "GK", mom: s.mom })));
  if (ins.error) return ($("#msg").textContent = ins.error.message);
  // remember each starter's position for next time
  await Promise.all(rows.filter(([, s]) => s.pos && !s.sub).map(([id, s]) => c.from("players").update({ position: s.pos }).eq("id", id)));
  await loadPlayers();
  $("#msg").textContent = `Saved ${rows.length} players ✔`;
}
function dayObj() {
  const rows = Object.entries(sel).filter(([, s]) => s.team); if (!rows.length) { $("#msg").textContent = "Select players first."; return null; }
  const byId = Object.fromEntries(players.map((p) => [p.id, p]));
  return { date: $("#dt").value, blue: +$("#bs").value, red: +$("#rs").value,
    players: rows.map(([id, s]) => ({ name: byId[id].name, nick: byId[id].nickname || byId[id].name, photo: byId[id].photo_url, team: s.team, time: s.time, position: s.pos, sub: s.sub, gk: s.pos === "GK", mom: s.mom })) };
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
