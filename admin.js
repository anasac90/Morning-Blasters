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
    <button data-t="match">Daily match</button><button data-t="players">Players</button><button data-t="import">Import history</button><button id="out">Log out</button></nav><div id="pane"></div>`;
  $("#out").onclick = logout;
  document.querySelectorAll("[data-t]").forEach((b) => (b.onclick = () => { tab = b.dataset.t; pane(); }));
  pane();
}
function pane() {
  document.querySelectorAll("[data-t]").forEach((b) => b.classList.toggle("on", b.dataset.t === tab));
  ({ match: matchPane, players: playersPane, import: importPane })[tab]();
}

/* ---------- Players ---------- */
function playersPane() {
  $("#pane").innerHTML = `<div class="card"><div class="rowf"><input type="text" id="np" placeholder="New player name"><button class="btn" id="add">Add player</button></div></div>
    <div class="card scroll"><table>${players.map((p) => `<tr><td>${p.photo_url ? `<img class="av" src="${esc(p.photo_url)}">` : `<span class="av">${esc(p.name[0])}</span>`}</td>
    <td><input type="text" value="${esc(p.name)}" data-rename="${p.id}"></td>
    <td><label class="link">Photo <input type="file" accept="image/*" hidden data-photo="${p.id}"></label></td>
    <td><label><input type="checkbox" data-active="${p.id}" ${p.active ? "checked" : ""}> active</label></td></tr>`).join("")}</table></div>`;
  $("#add").onclick = async () => {
    const name = $("#np").value.trim(); if (!name) return;
    const { error } = await c.from("players").insert({ name }); if (error) return alert(error.message);
    await loadPlayers(); playersPane();
  };
  document.querySelectorAll("[data-rename]").forEach((i) => (i.onchange = async () => {
    const { error } = await c.from("players").update({ name: i.value.trim() }).eq("id", i.dataset.rename); if (error) alert(error.message);
  }));
  document.querySelectorAll("[data-active]").forEach((i) => (i.onchange = () => c.from("players").update({ active: i.checked }).eq("id", i.dataset.active)));
  document.querySelectorAll("[data-photo]").forEach((i) => (i.onchange = async () => {
    const f = i.files[0]; if (!f) return;
    const blob = await resize(f, 500), path = `${i.dataset.photo}.jpg`;
    const up = await c.storage.from("avatars").upload(path, blob, { upsert: true, contentType: "image/jpeg" });
    if (up.error) return alert(up.error.message);
    const url = c.storage.from("avatars").getPublicUrl(path).data.publicUrl + "?v=" + Date.now();
    await c.from("players").update({ photo_url: url }).eq("id", i.dataset.photo);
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
let sel = {}; // playerId -> {team,time,gk,mom}
function matchPane() {
  $("#pane").innerHTML = `<div class="card"><div class="rowf">
      <input type="date" id="dt" value="${today()}"><button class="btn alt" id="ld">Load this date</button>
      <label class="blue">Blue <input type="number" id="bs" min="0" value="0" style="width:70px"></label>
      <label class="red">Red <input type="number" id="rs" min="0" value="0" style="width:70px"></label></div>
      <div class="rowf"><input type="text" id="flt" placeholder="Search player…"></div>
      <div class="scroll"><table id="pt"></table></div>
      <div class="rowf"><button class="btn" id="save">Save match</button><button class="btn alt" id="prev">Preview lineup</button><button class="btn alt" id="shr">Share lineup (WhatsApp)</button></div><div id="msg" class="muted"></div>
      <div id="cv"></div></div>`;
  sel = {}; drawTable();
  $("#flt").oninput = drawTable; $("#ld").onclick = loadDay;
  $("#save").onclick = save;
  $("#prev").onclick = preview; $("#shr").onclick = async () => { const d = dayObj(); if (d) shareCanvas(drawLineup(d), `lineup-${d.date}.png`); };
}
function drawTable() {
  const f = $("#flt").value.toLowerCase();
  $("#pt").innerHTML = `<tr><th>Player</th><th>Team</th><th>Time</th><th>GK</th><th>MOM</th></tr>` + players.filter((p) => (p.active || sel[p.id]) && p.name.toLowerCase().includes(f)).map((p) => {
    const s = sel[p.id] ?? { team: "", time: "FT", gk: false, mom: false };
    return `<tr data-id="${p.id}"><td>${esc(p.name)}</td>
      <td><select data-k="team"><option value="">–</option><option value="blue" ${s.team === "blue" ? "selected" : ""}>Blue</option><option value="red" ${s.team === "red" ? "selected" : ""}>Red</option></select></td>
      <td><select data-k="time"><option ${s.time === "FT" ? "selected" : ""}>FT</option><option ${s.time === "HT" ? "selected" : ""}>HT</option></select></td>
      <td><input type="checkbox" data-k="gk" ${s.gk ? "checked" : ""}></td><td><input type="checkbox" data-k="mom" ${s.mom ? "checked" : ""}></td></tr>`;
  }).join("");
  document.querySelectorAll("#pt [data-k]").forEach((el) => (el.onchange = () => {
    const id = el.closest("tr").dataset.id; const s = sel[id] ?? (sel[id] = { team: "", time: "FT", gk: false, mom: false });
    s[el.dataset.k] = el.type === "checkbox" ? el.checked : el.value;
    if (!s.team) delete sel[id];
  }));
}
async function loadDay() {
  const date = $("#dt").value;
  const { data } = await c.from("matches").select("id,blue_score,red_score,match_players(player_id,team,time,is_gk,mom)").eq("date", date).maybeSingle();
  sel = {}; if (!data) { $("#bs").value = 0; $("#rs").value = 0; $("#msg").textContent = "No match on this date yet – fill it in."; return drawTable(); }
  $("#bs").value = data.blue_score; $("#rs").value = data.red_score;
  data.match_players.forEach((r) => (sel[r.player_id] = { team: r.team, time: r.time, gk: r.is_gk, mom: r.mom }));
  $("#msg").textContent = "Loaded."; drawTable();
}
async function save() {
  const date = $("#dt").value, rows = Object.entries(sel).filter(([, s]) => s.team);
  if (!date || !rows.length) return ($("#msg").textContent = "Pick a date and at least one player.");
  const { data: m, error } = await c.from("matches").upsert({ date, blue_score: +$("#bs").value, red_score: +$("#rs").value }, { onConflict: "date" }).select().single();
  if (error) return ($("#msg").textContent = error.message);
  const del = await c.from("match_players").delete().eq("match_id", m.id); if (del.error) return ($("#msg").textContent = del.error.message);
  const ins = await c.from("match_players").insert(rows.map(([player_id, s]) => ({ match_id: m.id, player_id, team: s.team, time: s.time, is_gk: s.gk, mom: s.mom })));
  $("#msg").textContent = ins.error ? ins.error.message : `Saved ${rows.length} players ✔`;
}
function dayObj() {
  const rows = Object.entries(sel).filter(([, s]) => s.team); if (!rows.length) { $("#msg").textContent = "Select players first."; return null; }
  const byId = Object.fromEntries(players.map((p) => [p.id, p]));
  return { date: $("#dt").value, blue: +$("#bs").value, red: +$("#rs").value,
    players: rows.map(([id, s]) => ({ name: byId[id].name, team: s.team, time: s.time, gk: s.gk, mom: s.mom })) };
}
function preview() { const d = dayObj(); if (!d) return; $("#cv").replaceChildren(drawLineup(d)); }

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
