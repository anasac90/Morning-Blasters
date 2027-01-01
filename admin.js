import { live, sb, getFund } from "./api.js?12";
import { drawLineup, drawFundImage, shareCanvas } from "./share.js?v=13";
import { FEES, GROUND_FEE, feeFor } from "./stats.js?v=13";
import { fetchRecordedMatchDates, getChargedDatesByPlayer, computeUnpaid } from "./fund-unpaid.js?v=13";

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
    <button data-t="match">Daily match</button><button data-t="fund">Fund</button><button data-t="gallery">Gallery</button><button data-t="sponsors">Sponsors</button>
<button data-t="players">Players</button><button data-t="import">Import history</button><button id="out">Log out</button></nav><div id="pane"></div>`;
  $("#out").onclick = logout;
  document.querySelectorAll("[data-t]").forEach((b) => (b.onclick = () => { tab = b.dataset.t; pane(); }));
  pane();
}
function pane() {
  document.querySelectorAll("[data-t]").forEach((b) => b.classList.toggle("on", b.dataset.t === tab));
  ({ match: matchPane, gallery: galleryPane, sponsors: sponsorsPane, players: playersPane, fund: fundPane, import: importPane })[tab]();
}

/* ---------- Players ---------- */
const POSITIONS = ["GK", "LWB", "CB", "RWB", "LF", "RF"];
const posOpts = (cur) => `<option value="">–</option>` + POSITIONS.map((p) => `<option ${cur === p ? "selected" : ""}>${p}</option>`).join("");

function playersPane() {
  const sortedPlayers = [...players].sort(
    (a, b) => Number(Boolean(b.active)) - Number(Boolean(a.active)) || a.name.localeCompare(b.name)
  );
  $("#pane").innerHTML = `<div class="card"><div class="rowf"><input type="text" id="np" placeholder="New player name"><button class="btn" id="add">Add player</button></div></div>
    <div class="card scroll"><table><tr><th></th><th>Name</th><th>Nickname (shown on lineup)</th><th>Position</th><th>Photo</th><th></th></tr>${sortedPlayers.map((p) => `<tr><td>${p.photo_url ? `<img class="av" src="${esc(p.photo_url)}">` : `<span class="av">${esc(p.name[0])}</span>`}</td>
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

  const upd = async (id, patch) => {
    const { error } = await c.from("players").update(patch).eq("id", id);
    if (error) return alert(error.message);
    const p = pById(id);
    if (p) Object.assign(p, patch);
  };

  document.querySelectorAll("[data-active]").forEach((cb) => {
    cb.onchange = async () => {
      const id = cb.dataset.active;
      const active = cb.checked;
      await upd(id, { active });
      playersPane();
    };
  });

  document.querySelectorAll("[data-nick]").forEach((i) => (i.onchange = async () => {
    const nickname = i.value.trim();
    await upd(i.dataset.nick, { nickname: nickname || null });
  }));

  document.querySelectorAll("[data-pos]").forEach((s) => (s.onchange = async () => {
    await upd(s.dataset.pos, { position: s.value || null });
  }));

  document.querySelectorAll("[data-photo]").forEach((i) => (i.onchange = async () => {
    const f = i.files[0]; if (!f) return;
    const blob = await cropPhoto(f);
    if (!blob) { i.value = ""; return; }
    const path = `${i.dataset.photo}.jpg`;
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
let sel = [];   // rows of THIS match: {uid,id,team,time,pos,sub,mom}. A player may appear once per team.
let uid = 0;
const blank = (p, team) => ({ uid: ++uid, id: p.id, team, time: "FT", pos: p?.position || "", sub: false, mom: false });
const nm = (p) => p.nickname || p.name;
const pById = (id) => players.find((x) => x.id === id);
const inTeam = (id, team) => sel.some((r) => r.id === id && r.team === team);
const say = (t) => ($("#msg").textContent = t);
const byName = (a, b) => a.name.localeCompare(b.name);

const parsePen = (val) => {
  if (val === "" || val == null) return null;
  const num = Number(val);
  return Number.isFinite(num) && num >= 0 ? Math.floor(num) : null;
};

function syncPenVisibility() {
  const wrap = $("#pen-wrap");
  if (!wrap) return;
  const isTie = (+$("#bs").value || 0) === (+$("#rs").value || 0);
  wrap.style.display = isTie ? "inline-flex" : "none";
  if (!isTie) {
    $("#bp").value = "";
    $("#rp").value = "";
  }
}

function matchPane() {
  $("#pane").innerHTML = `<div class="card"><div class="rowf">
      <input type="date" id="dt" value="${today()}"><button class="btn alt" id="ld">Load this date</button>
      <label class="blue">Blue <input type="number" id="bs" min="0" value="0" style="width:70px"></label>
      <label class="red">Red <input type="number" id="rs" min="0" value="0" style="width:70px"></label>
      <span id="pen-wrap" class="muted" style="display:none;align-items:center;gap:6px">
        <span>Pens:</span>
        <label class="blue">B <input type="number" id="bp" min="0" placeholder="0" style="width:62px"></label>
        <label class="red">R <input type="number" id="rp" min="0" placeholder="0" style="width:62px"></label>
      </span></div>
      <div id="addbox"><div class="rowf"><b>Add player:</b>
        <select id="addt"><option value="blue">to Blue</option><option value="red">to Red</option></select>
        <input type="text" id="addp" placeholder="Search or pick a player…" autocomplete="off" style="min-width:220px">
        <button class="btn alt" id="addb">Add</button></div>
        <div id="res" class="card" style="display:none;max-height:260px;overflow:auto;padding:6px"></div></div>
      <div class="scroll"><table id="pt"></table></div>
      <div id="sum" style="margin:10px 0"></div>
      <p class="muted">Time: FT = 45+ min · HT = 15+ min · Short = played less than 15 min (e.g. injury) – shown in the lineup but not counted as played and not charged. Goalkeepers play free. A player can be added to both teams (e.g. switching sides after an injury); he pays at most the FT fee. Positions you set are remembered for next time. When FT scores are tied, enter penalty shootout scores if decided on pens.</p>
      <div class="rowf"><button class="btn" id="save">Save match</button><button class="btn alt" id="prev">Preview lineup</button><button class="btn alt" id="shr">Share lineup (WhatsApp)</button></div><div id="msg" class="muted"></div>
      <div id="cv"></div></div>`;
  sel = []; drawTable(); syncPenVisibility();
  $("#bs").oninput = syncPenVisibility;
  $("#rs").oninput = syncPenVisibility;
  $("#ld").onclick = loadDay; $("#dt").onchange = loadDay; $("#save").onclick = save;
  loadDay();
  $("#addp").onfocus = renderRes; $("#addp").oninput = renderRes; $("#addt").onchange = renderRes;
  $("#addb").onclick = addFromInput;
  $("#addp").onkeydown = (e) => { if (e.key === "Enter") addFromInput(); if (e.key === "Escape") $("#res").style.display = "none"; };
  $("#res").onclick = (e) => {
    const it = e.target.closest(".pick"); if (!it || it.classList.contains("off")) return;
    if (it.dataset.new) return createAndAdd($("#addp").value.trim());
    addRow(pById(it.dataset.pid), $("#addt").value);
  };
  document.onclick = (e) => { const r = $("#res"); if (r && !e.composedPath().some((el) => el.id === "addbox")) r.style.display = "none"; };
  $("#prev").onclick = preview;
  $("#shr").onclick = async () => { const d = dayObj(); if (d) shareCanvas(await drawLineup(d), `lineup-${d.date}.jpg`); };
}

function cropPhoto(file) {
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
    img.onload = () => {
      URL.revokeObjectURL(url);

      const dlg = document.createElement("dialog");
      dlg.style.cssText = "border:0;border-radius:16px;padding:16px;max-width:360px;width:94%;background:#1a232c;color:#e8eef3;text-align:center;";
      dlg.innerHTML = `
        <h3 style="margin:0 0 6px;font-size:1.05rem">Crop Player Photo</h3>
        <p style="margin:0 0 12px;font-size:.8rem;color:#9aa7b2">Drag to center face inside the circle · Slide to zoom</p>
        <canvas id="crop-cv" width="300" height="300" style="width:100%;max-width:300px;aspect-ratio:1;border-radius:12px;touch-action:none;cursor:grab;background:#0d131a"></canvas>
        <div style="display:flex;align-items:center;gap:10px;margin:12px 4px">
          <span style="font-size:.82rem;color:#9aa7b2">Zoom</span>
          <input id="crop-zoom" type="range" min="1" max="3.5" step="0.02" value="1" style="flex:1;accent-color:#1f8a3b">
        </div>
        <div style="display:flex;justify-content:center;gap:8px;margin-top:8px">
          <button id="crop-ok" class="btn" type="button">Crop &amp; Upload</button>
          <button id="crop-no" class="btn alt" type="button">Cancel</button>
        </div>`;
      document.body.appendChild(dlg);
      dlg.showModal();

      const cv = dlg.querySelector("#crop-cv");
      const ctx = cv.getContext("2d");
      const zoomEl = dlg.querySelector("#crop-zoom");
      const S = 300, R = 130;
      const baseScale = Math.max((R * 2) / img.width, (R * 2) / img.height);

      let zoom = 1, ox = 0, oy = 0, dragging = false, sx = 0, sy = 0;

      const clamp = () => {
        const sc = baseScale * zoom;
        const maxX = Math.max(0, (img.width * sc - R * 2) / 2);
        const maxY = Math.max(0, (img.height * sc - R * 2) / 2);
        ox = Math.max(-maxX, Math.min(maxX, ox));
        oy = Math.max(-maxY, Math.min(maxY, oy));
      };

      const draw = () => {
        clamp();
        const sc = baseScale * zoom;
        const w = img.width * sc, h = img.height * sc;
        ctx.clearRect(0, 0, S, S);
        ctx.drawImage(img, (S - w) / 2 + ox, (S - h) / 2 + oy, w, h);

        ctx.save();
        ctx.fillStyle = "rgba(0, 0, 0, 0.58)";
        ctx.beginPath();
        ctx.rect(0, 0, S, S);
        ctx.arc(S / 2, S / 2, R, 0, Math.PI * 2, true);
        ctx.fill();

        ctx.beginPath();
        ctx.arc(S / 2, S / 2, R, 0, Math.PI * 2);
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.restore();
      };

      zoomEl.oninput = () => { zoom = +zoomEl.value; draw(); };

      cv.onpointerdown = (e) => {
        dragging = true; sx = e.clientX; sy = e.clientY;
        cv.setPointerCapture(e.pointerId);
        cv.style.cursor = "grabbing";
      };
      cv.onpointermove = (e) => {
        if (!dragging) return;
        const ratio = S / cv.getBoundingClientRect().width;
        ox += (e.clientX - sx) * ratio;
        oy += (e.clientY - sy) * ratio;
        sx = e.clientX; sy = e.clientY;
        draw();
      };
      cv.onpointerup = cv.onpointercancel = () => { dragging = false; cv.style.cursor = "grab"; };

      const close = (res) => { dlg.close(); dlg.remove(); resolve(res); };
      dlg.querySelector("#crop-no").onclick = () => close(null);
      dlg.oncancel = (e) => { e.preventDefault(); close(null); };

      dlg.querySelector("#crop-ok").onclick = () => {
        const OUT = 400;
        const out = document.createElement("canvas");
        out.width = OUT; out.height = OUT;
        const octx = out.getContext("2d");
        const sc = baseScale * zoom;
        const factor = OUT / (R * 2);
        const w = img.width * sc * factor;
        const h = img.height * sc * factor;
        octx.fillStyle = "#111";
        octx.fillRect(0, 0, OUT, OUT);
        octx.drawImage(img, (OUT - w) / 2 + ox * factor, (OUT - h) / 2 + oy * factor, w, h);
        out.toBlob((blob) => close(blob), "image/jpeg", 0.88);
      };

      draw();
    };
    img.src = url;
  });
}

function renderRes() {
  const raw = $("#addp").value.trim(), q = raw.toLowerCase(), team = $("#addt").value, other = team === "blue" ? "red" : "blue";
  const list = [...players].sort(byName).filter((p) => !q || p.name.toLowerCase().includes(q) || (p.nickname || "").toLowerCase().includes(q));
  $("#res").innerHTML = list.map((p) => {
    const here = inTeam(p.id, team), there = inTeam(p.id, other);
    const note = here ? `✓ already in ${team}` : there ? `in ${other} – add to ${team} too` : p.active ? "" : "inactive";
    return `<div class="pick ${here ? "off" : ""}" data-pid="${p.id}"><span>${esc(nm(p))}${p.nickname && p.nickname !== p.name ? ` <span class="muted">${esc(p.name)}</span>` : ""}</span><span class="muted">${note}</span></div>`;
  }).join("") + (raw && !list.some((p) => p.name.toLowerCase() === q) ? `<div class="pick" data-new="1">+ Create new player “${esc(raw)}”</div>` : "");
  $("#res").style.display = "block";
}

function addRow(p, team) {
  if (!p) return;
  if (inTeam(p.id, team)) return say(`${nm(p)} is already in ${team}.`);
  sel.push(blank(p, team)); say(""); $("#addp").value = ""; drawTable(); renderRes(); $("#addp").focus();
}
async function createAndAdd(name) {
  if (!name) return;
  const { data, error } = await c.from("players").insert({ name, nickname: name }).select().single();
  if (error) return say(error.message);
  await loadPlayers(); if (!pById(data.id)) players.push(data);
  addRow(pById(data.id), $("#addt").value);
}
async function addFromInput() {
  const raw = $("#addp").value.trim(); if (!raw) return renderRes();
  const q = raw.toLowerCase(), team = $("#addt").value;
  const m = players.filter((p) => p.name.toLowerCase().includes(q) || (p.nickname || "").toLowerCase().includes(q));
  const exact = m.find((p) => p.name.toLowerCase() === q || (p.nickname || "").toLowerCase() === q);
  const free = m.filter((p) => !inTeam(p.id, team));
  if (exact) return addRow(exact, team);
  if (free.length === 1) return addRow(free[0], team);
  if (m.length > 1) return say(`More than one player matches "${raw}" – pick one from the list.`);
  if (m.length === 0 && confirm(`No player called "${raw}". Create a new player?`)) return createAndAdd(raw);
}

function matchFee(time, pos) {
  if (!time || time === "PART") return 0;
  if (/GK\s*\+\s*HT/i.test(time)) return FEES.HT ?? 30;
  if (/\(GK\)/i.test(time) || pos === "GK") return 0;
  if (/^HT/i.test(time)) return FEES.HT ?? 30;
  return FEES[time] ?? 0;
}

function drawTable() {
  const rows = sel.filter((r) => pById(r.id)).sort((a, b) => a.team.localeCompare(b.team) || nm(pById(a.id)).localeCompare(nm(pById(b.id))));
  $("#pt").innerHTML = rows.length
    ? `<tr><th>Player</th><th>Team</th><th>Time</th><th>Role</th><th>Position</th><th>MOM</th><th>Fee</th><th></th></tr>` + rows.map((s) => {
      const p = pById(s.id), fee = matchFee(s.time, s.pos);
      const isGkHt = /GK\s*\+\s*HT/i.test(s.time);
      return `<tr data-u="${s.uid}"><td class="${s.team}">${esc(nm(p))}</td>
        <td><select data-k="team"><option value="blue" ${s.team === "blue" ? "selected" : ""}>Blue</option><option value="red" ${s.team === "red" ? "selected" : ""}>Red</option></select></td>
        <td><select data-k="time">
            <option value="FT" ${s.time === "FT" ? "selected" : ""}>FT</option>
            <option value="HT" ${s.time === "HT" ? "selected" : ""}>HT</option>
            <option value="FT (GK)" ${s.time === "FT (GK)" ? "selected" : ""}>FT (GK)</option>
            <option value="HT (GK)" ${s.time === "HT (GK)" ? "selected" : ""}>HT (GK)</option>
            <option value="GK + HT" ${isGkHt ? "selected" : ""}>GK + HT</option>
            <option value="PART" ${s.time === "PART" ? "selected" : ""}>Short</option>
        </select></td>
        <td><select data-k="sub"><option value="0">Starting</option><option value="1" ${s.sub ? "selected" : ""}>SUB</option></select></td>
        <td><select data-k="pos">${posOpts(s.pos)}</select></td>
        <td><input type="checkbox" data-k="mom" ${s.mom ? "checked" : ""}></td>
        <td>${s.time === "PART" ? "₹0" : fee === 0 ? "free" : "₹" + fee}</td>
        <td><a class="link" data-rm="${s.uid}" title="Remove from match">✕</a></td></tr>`;
    }).join("")
    : `<tr><td class="muted">No players in this match yet – add players above.</td></tr>`;
  const row = (el) => sel.find((r) => r.uid === +el.closest("tr").dataset.u);
  document.querySelectorAll("#pt [data-k]").forEach((el) => (el.onchange = () => {
    const s = row(el), k = el.dataset.k;
    if (k === "team" && inTeam(s.id, el.value)) { say(`${nm(pById(s.id))} is already in ${el.value}.`); return drawTable(); }
    s[k] = el.type === "checkbox" ? el.checked : k === "sub" ? el.value === "1" : el.value;
    if (k !== "mom" && k !== "sub") drawTable(); else summary();
  }));
  document.querySelectorAll("#pt [data-rm]").forEach((a) => (a.onclick = () => { sel = sel.filter((r) => r.uid !== +a.dataset.rm); drawTable(); }));
  summary();
}

function summary() {
  const n = (f) => sel.filter(f).length;
  const isGkHt = (s) => /GK\s*\+\s*HT/i.test(s.time);
  const isHtGk = (s) => !isGkHt(s) && /\(GK\)/i.test(s.time) && /^HT/i.test(s.time);
  const gk = n((s) => (s.pos === "GK" || isHtGk(s)) && !isGkHt(s) && s.time !== "PART");
  const ft = n((s) => s.time === "FT" && s.pos !== "GK");
  const ht = n((s) => (s.time === "HT" && s.pos !== "GK") || isGkHt(s));
  const part = n((s) => s.time === "PART");
  const perPlayer = {};
  sel.forEach((s) => (perPlayer[s.id] = (perPlayer[s.id] ?? 0) + matchFee(s.time, s.pos)));
  const got = Object.values(perPlayer).reduce((t, f) => t + Math.min(f, FEES.FT), 0), diff = got - GROUND_FEE;
  $("#sum").innerHTML = `<b>${Object.keys(perPlayer).length}</b> players (${ft} FT × ₹${FEES.FT}, ${ht} HT/GK+HT × ₹${FEES.HT}, ${gk} GK free${part ? `, ${part} short play` : ""}) = <b>₹${got}</b> collected · ground fee ₹${GROUND_FEE} · ` +
    (diff >= 0 ? `<b style="color:var(--green)">surplus ₹${diff}</b>` : `<b class="red">shortfall ₹${-diff}</b>`);
}

async function loadDay() {
  const date = $("#dt").value;
  const { data } = await c.from("matches").select("id,blue_score,red_score,blue_pen,red_pen,match_players(player_id,team,time,mom,position,is_sub)").eq("date", date).maybeSingle();
  sel = [];
  if (!data) {
    $("#bs").value = 0; $("#rs").value = 0;
    if ($("#bp")) $("#bp").value = "";
    if ($("#rp")) $("#rp").value = "";
    syncPenVisibility();
    say("No match on this date yet – add the players.");
    return drawTable();
  }
  $("#bs").value = data.blue_score;
  $("#rs").value = data.red_score;
  if ($("#bp")) $("#bp").value = data.blue_pen ?? "";
  if ($("#rp")) $("#rp").value = data.red_pen ?? "";
  syncPenVisibility();
  sel = data.match_players.map((r) => ({
    uid: ++uid,
    id: r.player_id,
    team: r.team,
    time: r.time,
    pos: r.position || pById(r.player_id)?.position || "",
    sub: r.is_sub,
    mom: r.mom,
  }));
  drawTable();
}
function check(rows) {
  for (const team of ["blue", "red"]) {
    const st = rows.filter((s) => s.team === team && !s.sub);
    if (st.length > 6) return `${team}: more than 6 starting players – set some as SUB.`;
    const seen = new Set();
    for (const s of st) { if (s.pos) { if (seen.has(s.pos)) return `${team}: position ${s.pos} used twice.`; seen.add(s.pos); } }
  }
  return null;
}

async function save() {
  const date = $("#dt").value, rows = sel;
  if (!date || !rows.length) return say("Pick a date and add at least one player.");
  const problem = check(rows); if (problem) return say("⚠ " + problem);

  const blueScore = +$("#bs").value;
  const redScore = +$("#rs").value;
  const isTie = blueScore === redScore;
  const bluePen = isTie ? parsePen($("#bp")?.value) : null;
  const redPen = isTie ? parsePen($("#rp")?.value) : null;

  const { data: latestMatch } = await c.from("matches").select("date").order("date", { ascending: false }).limit(1).maybeSingle();
  const isLatest = !latestMatch?.date || date >= latestMatch.date;

  const { data: m, error } = await c
    .from("matches")
    .upsert({ date, blue_score: blueScore, red_score: redScore, blue_pen: bluePen, red_pen: redPen }, { onConflict: "date" })
    .select()
    .single();
  if (error) return say(error.message);
  const del = await c.from("match_players").delete().eq("match_id", m.id); if (del.error) return say(del.error.message);
  const ins = await c.from("match_players").insert(rows.map((s) => ({
    match_id: m.id,
    player_id: s.id,
    team: s.team,
    time: s.time,
    position: s.pos || null,
    is_sub: s.sub,
    is_gk: (s.pos === "GK" || /\(GK\)/i.test(s.time)) && !/GK\s*\+\s*HT/i.test(s.time),
    mom: s.mom,
  })));
  if (ins.error) return say(ins.error.message.includes("time_check") ? "Run supabase/migration-3.sql in Supabase first (needed for 'Short' play)." : ins.error.message.includes("duplicate key") ? "Run supabase/migration-4.sql in Supabase first (needed to put one player in both teams)." : ins.error.message);

  if (isLatest) {
    const posUpdates = rows.filter((s) => s.pos && s.pos !== pById(s.id)?.position);
    await Promise.all(posUpdates.map((s) => c.from("players").update({ position: s.pos }).eq("id", s.id)));
    await loadPlayers();
  }
  say(`Saved ${rows.length} players ✔`);
}

function dayObj() {
  const rows = sel; if (!rows.length) { say("Add players first."); return null; }
  const blue = +$("#bs").value, red = +$("#rs").value;
  const isTie = blue === red;
  const bluePen = isTie ? parsePen($("#bp")?.value) : null;
  const redPen = isTie ? parsePen($("#rp")?.value) : null;
  const hasShootout = isTie && bluePen != null && redPen != null && bluePen !== redPen;
  const blueWon = blue !== red ? blue > red : hasShootout && bluePen > redPen;
  const isDraw = isTie && !hasShootout;

  return {
    date: $("#dt").value,
    blue,
    red,
    bluePen,
    redPen,
    hasShootout,
    players: rows.map((s) => {
      const p = pById(s.id);
      return {
        name: p.name,
        nick: nm(p),
        photo: p.photo_url,
        team: s.team,
        time: s.time,
        position: s.pos,
        sub: s.sub,
        gk: s.pos === "GK" || /\(GK\)/i.test(s.time),
        mom: s.mom,
        result: isDraw ? "TIE" : (s.team === "blue") === blueWon ? "WON" : "LOS",
      };
    }),
  };
}

async function preview() {
  const d = dayObj(); if (!d) return;
  const cv = await drawLineup(d), note = document.createElement("p"); note.className = "muted";
  note.textContent = `Lineup image: ${cv.width} × ${cv.height} px · ratio ${(cv.height / cv.width).toFixed(3)} (3:4 = 1.333)`;
  $("#cv").replaceChildren(cv, note);
}

const getRecordedMatchDates = () => fetchRecordedMatchDates(c);

const warnSort = (a, b) =>
  (b.warning_level ?? 0) - (a.warning_level ?? 0) || a.balance - b.balance;

async function drawAdminFundImage(kind, { cur, prevBalance, ft, ht, free, collection, surplus, inHand, pendingList, extraList, asOf }) {
  const rs = (v) => (v < 0 ? "-₹" : "₹") + Math.abs(v).toLocaleString("en-IN");
  const absRs = (v) => "₹" + Math.abs(v).toLocaleString("en-IN");
  const dayFmt = (d) => new Date(d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

  const W = 900, pad = 36;
  const rrect = (ctx, x, y, w, h, r) => {
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h);
  };

  const loadImg = (url) => new Promise((res) => {
    if (!url) return res(null);
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => res(img);
    img.onerror = () => res(null);
    img.src = url;
  });

  if (kind === "overall") {
    if (!cur) return null;
    const rows = [
      ["Previous Committee Balance", rs(prevBalance), "#e8eef3"],
      [`Daily Collection (${ft} FT×₹${FEES.FT} + ${ht} HT×₹${FEES.HT}${free ? ` · ${free} Free` : ""})`, `+${absRs(collection)}`, "#34d399"],
      ["Ground Fee", `-${absRs(GROUND_FEE)}`, "#f87171"],
      ["Daily Balance", `${surplus >= 0 ? "+" : ""}${rs(surplus)}`, surplus < 0 ? "#f87171" : "#34d399"],
    ];
    if (cur.income) rows.push(["Other Income", `+${absRs(cur.income)}`, "#34d399"]);
    if (cur.expenses) rows.push(["Other Expenses", `-${absRs(cur.expenses)}`, "#f87171"]);

    const H = 480 + rows.length * 48 + 110;
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const ctx = cv.getContext("2d");

    ctx.fillStyle = "#0f1720"; ctx.fillRect(0, 0, W, H);
    const ban = ctx.createLinearGradient(0, 0, W, 0);
    ban.addColorStop(0, "#125826"); ban.addColorStop(0.5, "#1f8a3b"); ban.addColorStop(1, "#125826");
    ctx.fillStyle = ban; ctx.fillRect(0, 0, W, 114);
    ctx.fillStyle = "#f2b705"; ctx.fillRect(0, 114, W, 5);

    ctx.textAlign = "center"; ctx.fillStyle = "#fff";
    ctx.font = "800 34px system-ui, sans-serif"; ctx.fillText("MORNING BLASTERS", W / 2, 46);
    ctx.fillStyle = "rgba(255,255,255,0.9)"; ctx.font = "600 21px system-ui, sans-serif";
    ctx.fillText(`COMMITTEE FUND DETAILS · ${dayFmt(cur.date).toUpperCase()}`, W / 2, 90);

    const bw = (W - pad * 2 - 20) / 2;
    const drawBox = (x, y, w, h, label, valText, color, border) => {
      rrect(ctx, x, y, w, h, 16);
      ctx.fillStyle = "#1a2430"; ctx.fill();
      ctx.strokeStyle = border || "rgba(255,255,255,0.1)"; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.textAlign = "left"; ctx.fillStyle = "#9aa7b2"; ctx.font = "600 18px system-ui, sans-serif";
      ctx.fillText(label, x + 22, y + 36);
      ctx.fillStyle = color; ctx.font = "800 34px system-ui, sans-serif";
      ctx.fillText(valText, x + 22, y + 82);
    };

    drawBox(pad, 144, bw, 106, "💵 Cash in Hand", rs(inHand), inHand < 0 ? "#f87171" : "#34d399");
    drawBox(pad + bw + 20, 144, bw, 106, "⏳ Pending from Players", absRs(cur.pending), "#f87171");
    drawBox(pad, 268, W - pad * 2, 106, "🏦 Actual Committee Balance (Cash + Pending)", rs(cur.actual), cur.actual < 0 ? "#f87171" : "#34d399", "rgba(16,185,129,0.5)");

    let y = 396;
    const cardH = 52 + rows.length * 48 + 56;
    rrect(ctx, pad, y, W - pad * 2, cardH, 16);
    ctx.fillStyle = "#1a2430"; ctx.fill();
    ctx.fillStyle = "#fff"; ctx.textAlign = "left"; ctx.font = "700 20px system-ui, sans-serif";
    ctx.fillText("DAILY CALCULATION", pad + 22, y + 34);
    y += 56;
    for (const [lbl, valTxt, col] of rows) {
      ctx.fillStyle = "rgba(255,255,255,0.06)"; ctx.fillRect(pad + 18, y - 14, W - pad * 2 - 36, 1);
      ctx.textAlign = "left"; ctx.fillStyle = "#cbd5e1"; ctx.font = "500 19px system-ui, sans-serif";
      ctx.fillText(lbl, pad + 22, y + 18);
      ctx.textAlign = "right"; ctx.fillStyle = col; ctx.font = "700 20px system-ui, sans-serif";
      ctx.fillText(valTxt, W - pad - 22, y + 18);
      y += 48;
    }
    ctx.fillStyle = "rgba(255,255,255,0.16)"; ctx.fillRect(pad + 18, y - 10, W - pad * 2 - 36, 1.5);
    ctx.textAlign = "left"; ctx.fillStyle = "#fff"; ctx.font = "800 21px system-ui, sans-serif";
    ctx.fillText("Current Committee Balance", pad + 22, y + 26);
    ctx.textAlign = "right"; ctx.fillStyle = cur.actual < 0 ? "#f87171" : "#34d399"; ctx.font = "800 24px system-ui, sans-serif";
    ctx.fillText(rs(cur.actual), W - pad - 22, y + 26);

    ctx.textAlign = "center"; ctx.fillStyle = "#9aa7b2"; ctx.font = "600 17px system-ui, sans-serif";
    ctx.fillText(`💰 Players' Extra Money: ${absRs(cur.advance)}   ·   ACM Sports Academy`, W / 2, H - 28);
    return cv;
  }

  const isPend = kind === "pending";
  const list = (isPend ? pendingList : extraList)
    .slice()
    .sort((a, b) => (isPend ? warnSort(a, b) : b.balance - a.balance));
  const total = Math.abs(list.reduce((t, x) => t + x.balance, 0));

  const imgEntries = await Promise.all(list.map(async (x) => [x.name, await loadImg(x.photo_url)]));
  const imgMap = Object.fromEntries(imgEntries);

  const accent = isPend ? "#ef4444" : "#22c55e";
  const rowH = 66;
  const H = 192 + Math.max(list.length, 1) * rowH + 110;

  const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const ctx = cv.getContext("2d");
  ctx.fillStyle = "#0f1720"; ctx.fillRect(0, 0, W, H);

  const badgeStr = isPend ? "⏳ PENDING FUND LIST" : "💰 EXTRA PAID LIST";
  const badgeColor = isPend ? "#dc2626" : "#16a34a";
  const ban = ctx.createLinearGradient(0, 0, W, 0);
  if (isPend) {
    ban.addColorStop(0, "#5c1010"); ban.addColorStop(0.5, "#991b1b"); ban.addColorStop(1, "#5c1010");
  } else {
    ban.addColorStop(0, "#0d4a22"); ban.addColorStop(0.5, "#15803d"); ban.addColorStop(1, "#0d4a22");
  }
  ctx.fillStyle = ban; ctx.fillRect(0, 0, W, 136);
  ctx.fillStyle = accent; ctx.fillRect(0, 136, W, 5);

  ctx.textAlign = "center"; ctx.fillStyle = "#fff";
  ctx.font = "800 34px system-ui, sans-serif"; ctx.fillText("MORNING BLASTERS", W / 2, 46);

  ctx.font = "900 24px system-ui, sans-serif";
  const tw = ctx.measureText(badgeStr).width + 44;
  rrect(ctx, (W - tw) / 2, 60, tw, 40, 999);
  ctx.fillStyle = badgeColor; ctx.fill();
  ctx.fillStyle = "#ffffff"; ctx.fillText(badgeStr, W / 2, 88);

  const subTxt = `${asOf ? `AS OF ${dayFmt(asOf).toUpperCase()} · ` : ""}ACM SPORTS ACADEMY`;
  ctx.fillStyle = "rgba(255,255,255,0.85)"; ctx.font = "600 16px system-ui, sans-serif";
  ctx.fillText(subTxt, W / 2, 124);

  rrect(ctx, pad, 166, W - pad * 2, Math.max(list.length, 1) * rowH + 20, 16);
  ctx.fillStyle = "#1a2430"; ctx.fill();

  const warnStyles = {
    1: { bg: "rgba(234, 179, 8, 0.18)", pill: "#ca8a04", label: "WARNING-1" },
    2: { bg: "rgba(249, 115, 22, 0.22)", pill: "#ea580c", label: "WARNING-2" },
    3: { bg: "rgba(239, 68, 68, 0.26)", pill: "#dc2626", label: "WARNING-3" },
  };

  let y = 176;
  if (!list.length) {
    ctx.textAlign = "center"; ctx.fillStyle = "#9aa7b2"; ctx.font = "600 22px system-ui, sans-serif";
    ctx.fillText("Nobody", W / 2, y + 38);
  } else {
    list.forEach((x, i) => {
      if (i > 0) {
        ctx.fillStyle = "rgba(255,255,255,0.07)";
        ctx.fillRect(pad + 20, y, W - pad * 2 - 40, 1);
      }

      const wl = isPend && x.overdue ? (x.warning_level ?? 0) : 0;
      if (wl && warnStyles[wl]) {
        rrect(ctx, pad + 10, y + 3, W - pad * 2 - 20, rowH - 6, 10);
        ctx.fillStyle = warnStyles[wl].bg;
        ctx.fill();
      }

      ctx.textAlign = "left"; ctx.fillStyle = "#9aa7b2"; ctx.font = "700 20px system-ui, sans-serif";
      ctx.fillText(`${i + 1}.`, pad + 24, y + 40);

      const ax = pad + 92, ay = y + rowH / 2, ar = 30;
      const img = imgMap[x.name];
      ctx.save();
      ctx.beginPath(); ctx.arc(ax, ay, ar, 0, Math.PI * 2); ctx.clip();
      if (img) {
        const s = Math.min(img.width, img.height);
        ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, ax - ar, ay - ar, ar * 2, ar * 2);
      } else {
        ctx.fillStyle = "#334155"; ctx.fillRect(ax - ar, ay - ar, ar * 2, ar * 2);
        ctx.fillStyle = "#e8eef3"; ctx.font = "700 16px system-ui, sans-serif";
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        const ini = x.name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();
        ctx.fillText(ini, ax, ay + 1);
        ctx.textBaseline = "alphabetic";
      }
      ctx.restore();

      ctx.beginPath(); ctx.arc(ax, ay, ar, 0, Math.PI * 2);
      ctx.strokeStyle = wl && warnStyles[wl] ? warnStyles[wl].pill : accent;
      ctx.lineWidth = 2; ctx.stroke();

      ctx.textAlign = "left"; ctx.fillStyle = "#e8eef3"; ctx.font = "600 22px system-ui, sans-serif";
      ctx.fillText(x.name, pad + 130, y + 40);

      if (wl && warnStyles[wl]) {
        const nameW = ctx.measureText(x.name).width;
        const bx = pad + 142 + nameW;
        const badgeTxt = warnStyles[wl].label;
        ctx.font = "800 13px system-ui, sans-serif";
        const bw = ctx.measureText(badgeTxt).width + 18;
        rrect(ctx, bx, y + 20, bw, 24, 999);
        ctx.fillStyle = warnStyles[wl].pill; ctx.fill();
        ctx.textAlign = "center"; ctx.fillStyle = "#ffffff";
        ctx.fillText(badgeTxt, bx + bw / 2, y + 36);
      }

      ctx.textAlign = "right"; ctx.fillStyle = accent; ctx.font = "800 23px system-ui, sans-serif";
      ctx.fillText(absRs(x.balance), W - pad - 24, y + 40);

      y += rowH;
    });
  }

  const ty = H - 84;
  rrect(ctx, pad, ty, W - pad * 2, 56, 14);
  ctx.fillStyle = isPend ? "rgba(239,68,68,0.18)" : "rgba(34,197,94,0.18)";
  ctx.fill();
  ctx.textAlign = "left"; ctx.fillStyle = "#fff"; ctx.font = "800 22px system-ui, sans-serif";
  ctx.fillText(`TOTAL (${list.length} PLAYERS)`, pad + 24, ty + 36);
  ctx.textAlign = "right"; ctx.fillStyle = accent; ctx.font = "800 26px system-ui, sans-serif";
  ctx.fillText(absRs(total), W - pad - 24, ty + 36);

  return cv;
}

async function fundPane() {
  try { await fundPaneInner(); }
  catch (e) { $("#pane").innerHTML = `<div class="card">Fund tab failed: ${esc(e.message)}</div>`; }
}

let admFundDate = "";

/* ---------- Fund ---------- */
async function fundPaneInner() {
  $("#pane").innerHTML = `<div class="card muted">Loading fund details…</div>`;

  const [
    { data: fundRows, error },
    { data: recentPayments, error: payErr },
    { data: allPayRows },
    chargedByPlayer,
    fData,
    recordedDates,
  ] = await Promise.all([
    c.from("fund").select("player_id,balance,as_of,warning_level,last_paid_date,last_arrears_paid_date,owing_since"),
    c.from("fund_payments")
      .select("id,player_id,amount,previous_balance,new_balance,paid_date,note,created_at,players(name)")
      .order("paid_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(25),
    c.from("fund_payments")
      .select("player_id,paid_date,previous_balance,new_balance,created_at")
      .order("paid_date", { ascending: false })
      .order("created_at", { ascending: false }),
    getChargedDatesByPlayer(c, matchFee),
    getFund().catch(() => null),
    getRecordedMatchDates(),
  ]);

  if (error) return ($("#pane").innerHTML = `<div class="card">${esc(error.message)}</div>`);
  if (payErr) return ($("#pane").innerHTML = `<div class="card">${esc(payErr.message)}</div>`);

  const safeFundRows = fundRows ?? [];
  const rowMap = Object.fromEntries(safeFundRows.map((r) => [r.player_id, r]));
  const bal = Object.fromEntries(safeFundRows.map((r) => [r.player_id, Number(r.balance)]));
  const warnMap = Object.fromEntries(safeFundRows.map((r) => [r.player_id, Number(r.warning_level ?? 0)]));

  const toIsoDay = (val) => {
    if (!val) return "";
    const s = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    const m = s.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
    return m ? `${m[3]}-${m[2]}-${m[1]}` : s.slice(0, 10);
  };

  const normRecordedDates = [...new Set((recordedDates ?? []).map(toIsoDay).filter(Boolean))].sort();

  const latestPayByPlayer = {};
  for (const p of allPayRows ?? []) {
    const pid = p.player_id;
    const pDay = toIsoDay(p.paid_date);
    if (!pid || !pDay) continue;
    if (!(Number(p.previous_balance) < 0 && Number(p.new_balance) > Number(p.previous_balance))) continue;
    const prev = latestPayByPlayer[pid];
    if (!prev || pDay > prev._day || (pDay === prev._day && String(p.created_at || "") > String(prev.created_at || ""))) {
      latestPayByPlayer[pid] = { ...p, _day: pDay };
    }
  }

  const rs = (v) => (v < 0 ? "−₹" : "₹") + Math.abs(v).toLocaleString("en-IN");
  const absRs = (v) => "₹" + Math.abs(v).toLocaleString("en-IN");
  const dayFmt = (d) => new Date(d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

  const daily = fData?.daily ?? [];
  if (!admFundDate || !daily.some((d) => d.date === admFundDate)) {
    admFundDate = daily[0]?.date ?? "";
  }
  const curIdx = daily.findIndex((d) => d.date === admFundDate);
  const cur = curIdx >= 0 ? daily[curIdx] : daily[0];
  let overallHtml = "";
  if (cur) {
    const { ft, ht, free } = cur.counts ?? { ft: 0, ht: 0, free: 0 };
    const collection = ft * FEES.FT + ht * FEES.HT;
    const surplus = collection - GROUND_FEE;
    const prevRow = daily[curIdx + 1];
    const prevBalance = prevRow ? prevRow.actual : cur.actual - surplus - cur.income + cur.expenses;
    const inHand = cur.actual - cur.pending;

    overallHtml = `
      <section class="card fund-overall">
        <div class="fund-sec-head">
          <h3>🏦 Committee Fund Details (${dayFmt(cur.date)})</h3>
          <button class="btn-wa" data-adm-share="overall">📤 Share Image</button>
        </div>
        <div class="fund-date-row">
          <label class="muted" for="adm-fdate">Date:</label>
          <select id="adm-fdate">
            ${daily.map((d) => `<option value="${d.date}" ${d.date === cur.date ? "selected" : ""}>${dayFmt(d.date)}</option>`).join("")}
          </select>
        </div>
        <div class="fund-grid">
          <div class="fund-box">
            <span>💵 Cash in Hand</span>
            <b class="${inHand < 0 ? "red" : "green"}">${rs(inHand)}</b>
            <small class="muted">Committee cash available</small>
          </div>
          <div class="fund-box">
            <span>⏳ Pending Fund</span>
            <b class="red">${absRs(cur.pending)}</b>
            <small class="muted">To collect from players</small>
          </div>
          <div class="fund-box main">
            <span>🏦 Actual Committee Balance (Cash + Pending)</span>
            <b class="${cur.actual < 0 ? "red" : "green"}">${rs(cur.actual)}</b>
          </div>
        </div>
        <div class="fund-calc">
          <div class="fund-calc-title">DAILY CALCULATION</div>
          <div class="fc-row"><span>Previous Committee Balance</span><b>${rs(prevBalance)}</b></div>
          <div class="fc-row">
            <span>Daily Collection <small class="muted">(${ft} FT×₹${FEES.FT} + ${ht} HT×₹${FEES.HT}${free ? ` · ${free} Free` : ""})</small></span>
            <b class="green">+${absRs(collection)}</b>
          </div>
          <div class="fc-row"><span>Ground Fee</span><b class="red">−${absRs(GROUND_FEE)}</b></div>
          <div class="fc-row fc-sub"><span>Daily Balance</span><b class="${surplus < 0 ? "red" : "green"}">${surplus >= 0 ? "+" : ""}${rs(surplus)}</b></div>
          ${cur.income ? `<div class="fc-row"><span>Other Income</span><b class="green">+${absRs(cur.income)}</b></div>` : ""}
          ${cur.expenses ? `<div class="fc-row"><span>Other Expenses</span><b class="red">−${absRs(cur.expenses)}</b></div>` : ""}
          <div class="fc-row fc-total"><span>Current Committee Balance</span><b class="${cur.actual < 0 ? "red" : "green"}">${rs(cur.actual)}</b></div>
        </div>
        <div class="fund-adv-note">
          <span>💰 Players' Extra Money:</span>
          <b class="green">${absRs(cur.advance)}</b>
          <small class="muted">(not included in committee balance)</small>
        </div>
      </section>`;
  }

  const pendingList = players
    .filter((p) => (bal[p.id] ?? 0) < 0)
    .map((p) => {
      const lp = latestPayByPlayer[p.id];
      const u = computeUnpaid({
        lastPay: lp ? { day: lp._day, new_balance: lp.new_balance } : null,
        lastPaidDate: toIsoDay(rowMap[p.id]?.last_arrears_paid_date),
        owingSince: toIsoDay(rowMap[p.id]?.owing_since),
        chargedDates: chargedByPlayer[p.id] ?? [],
        recordedDates: normRecordedDates,
      });
      const overdue = u.unpaidDays > 7;
      return {
        ...p, balance: bal[p.id], warning_level: overdue ? (warnMap[p.id] ?? 0) : 0,
        unpaidDays: u.unpaidDays, unpaidWhy: u.reason, overdue
      };
    })
    .sort(warnSort);

  const extraList = players
    .filter((p) => (bal[p.id] ?? 0) > 0)
    .map((p) => ({ ...p, balance: bal[p.id] }))
    .sort((a, b) => b.balance - a.balance);

  const pendSum = Math.abs(pendingList.reduce((t, x) => t + x.balance, 0));
  const extraSum = extraList.reduce((t, x) => t + x.balance, 0);

  const warnOpts = (curW) => [
    `<option value="0" ${curW === 0 ? "selected" : ""}>No Warning</option>`,
    `<option value="1" ${curW === 1 ? "selected" : ""}>⚠️ Warning-1</option>`,
    `<option value="2" ${curW === 2 ? "selected" : ""}>🟠 Warning-2</option>`,
    `<option value="3" ${curW === 3 ? "selected" : ""}>🔴 Warning-3</option>`,
  ].join("");

  const pendRowsHtml = pendingList.length
    ? pendingList.map((p) => {
      return `<div class="row ${p.overdue && p.warning_level ? `warn-lv-${p.warning_level}` : ""}">
        ${p.photo_url ? `<img class="av" src="${esc(p.photo_url)}">` : `<span class="av">${esc(p.name[0])}</span>`}
        <div style="flex:1;min-width:0">
          <div style="font-weight:600">${esc(p.name)}</div>
          <div style="font-size:.76rem" class="${p.overdue ? "red" : "muted"}" title="${esc(p.unpaidWhy)}">
            ${p.unpaidDays} match day${p.unpaidDays === 1 ? "" : "s"} unpaid${p.overdue ? " · &gt;7 days overdue" : ""}
          </div>
          <div class="muted" style="font-size:.7rem">${esc(p.unpaidWhy)}</div>
        </div>
        ${p.overdue
          ? `<select data-warn="${p.id}" aria-label="Warning level for ${esc(p.name)}">${warnOpts(p.warning_level)}</select>`
          : `<span class="muted" style="font-size:.75rem">&le; 7 days</span>`
        }
        <span class="val red" style="min-width:64px;text-align:right">${absRs(p.balance)}</span>
      </div>`;
    }).join("")
    : `<p class="muted">Nobody</p>`;

  const extraRowsHtml = extraList.length
    ? extraList.map((p) => `<div class="row">
        ${p.photo_url ? `<img class="av" src="${esc(p.photo_url)}">` : `<span class="av">${esc(p.name[0])}</span>`}
        <span style="flex:1;font-weight:600">${esc(p.name)}</span>
        <span class="val green">${absRs(p.balance)}</span>
      </div>`).join("")
    : `<p class="muted">Nobody</p>`;

  const payRowsHtml = (recentPayments ?? []).length
    ? recentPayments.map((r) => `<div class="row">
        <div style="flex:1;min-width:0">
          <div style="font-weight:600">${esc(r.players?.name ?? "Player")}</div>
          <div class="muted" style="font-size:.76rem">${esc(r.paid_date)}${r.note ? ` · ${esc(r.note)}` : ""}</div>
        </div>
        <span class="val green">+${absRs(r.amount)}</span>
      </div>`).join("")
    : `<p class="muted">No payment transactions recorded yet.</p>`;

  $("#pane").innerHTML = `${overallHtml}
    <div class="card lead">
      <div class="fund-sec-head">
        <h3>⏳ Fund Pending List (${pendingList.length} · <span class="red">${absRs(pendSum)}</span>)</h3>
        <button class="btn-wa" data-adm-share="pending">📤 Share Image</button>
      </div>
      ${pendRowsHtml}
    </div>
    <div class="card lead">
      <div class="fund-sec-head">
        <h3>💰 Extra Paid List (${extraList.length} · <span class="green">${absRs(extraSum)}</span>)</h3>
        <button class="btn-wa" data-adm-share="extra">📤 Share Image</button>
      </div>
      ${extraRowsHtml}
    </div>
    
    <div class="card">
      <h3 style="margin-top:0">✏️ Edit Player Balances</h3>
      <p class="muted">Balance: negative = pending to pay, positive = paid extra. Any payment toward a pending balance (balance goes up) restarts the match-day counter and clears the warning.</p>
      <div class="rowf"><input type="text" id="ff" placeholder="Search player…"></div>
      <div class="scroll"><table id="ft"></table></div>
    </div>`;

  const admDateSel = $("#adm-fdate");
  if (admDateSel) {
    admDateSel.onchange = () => {
      admFundDate = admDateSel.value;
      fundPane();
    };
  }

  const sharePayload = {
    cur,
    prevBalance: cur ? (daily[curIdx + 1] ? daily[curIdx + 1].actual : cur.actual - (cur.counts?.ft ?? 0) * FEES.FT - (cur.counts?.ht ?? 0) * FEES.HT + GROUND_FEE - cur.income + cur.expenses) : 0,
    ft: cur?.counts?.ft ?? 0,
    ht: cur?.counts?.ht ?? 0,
    free: cur?.counts?.free ?? 0,
    collection: cur ? ((cur.counts?.ft ?? 0) * FEES.FT + (cur.counts?.ht ?? 0) * FEES.HT) : 0,
    surplus: cur ? (((cur.counts?.ft ?? 0) * FEES.FT + (cur.counts?.ht ?? 0) * FEES.HT) - GROUND_FEE) : 0,
    inHand: cur ? (cur.actual - cur.pending) : 0,
    pendingList,
    extraList,
    asOf: fData?.asOf ?? cur?.date ?? today(),
    ftFee: FEES.FT,
    htFee: FEES.HT,
    groundFee: GROUND_FEE,
  };


  document.querySelectorAll("[data-adm-share]").forEach((btn) => {
    btn.onclick = async () => {
      const kind = btn.dataset.admShare;
      const prevTxt = btn.textContent;
      btn.disabled = true;
      btn.textContent = "Generating…";
      try {
        const cv = await drawFundImage(kind, sharePayload);
        if (cv) await shareCanvas(cv, `admin-fund-${kind}-${today()}.jpg`);
      } finally {
        btn.disabled = false;
        btn.textContent = prevTxt;
      }
    };
  });


  document.querySelectorAll("[data-warn]").forEach((selEl) => {
    selEl.onchange = async () => {
      const pid = selEl.dataset.warn;
      const lvl = Number(selEl.value);
      const { error: wErr } = await c
        .from("fund")
        .update({ warning_level: lvl, updated_at: new Date().toISOString() })
        .eq("player_id", pid);
      if (wErr) return alert(wErr.message);
      fundPane();
    };
  });

  const drawEditTable = () => {
    const f = $("#ff").value.toLowerCase();
    $("#ft").innerHTML = `<tr><th>Player</th><th>Balance (₹)</th></tr>` + [...players]
      .sort((a, b) => (bal[a.id] ?? 0) - (bal[b.id] ?? 0))
      .filter((p) => p.name.toLowerCase().includes(f) && (f || bal[p.id]))
      .map((p) => `<tr><td>${esc(p.name)}</td><td><input type="number" data-f="${p.id}" value="${bal[p.id] ?? 0}" style="width:110px"></td></tr>`)
      .join("");

    document.querySelectorAll("[data-f]").forEach((i) => (i.onchange = async () => {
      const newBal = Number(i.value) || 0;
      const pid = i.dataset.f;
      const oldBal = Number(bal[pid] ?? 0);
      const paidAmt = newBal > oldBal ? Number((newBal - oldBal).toFixed(2)) : 0;
      const paidDate = today();
      const cleared = newBal >= 0;
      const arrearsPaid = paidAmt > 0 && oldBal < 0;

      const fundPatch = {
        player_id: pid,
        balance: newBal,
        as_of: paidDate,
        updated_at: new Date().toISOString(),
        ...(paidAmt > 0 ? { last_paid_date: paidDate } : {}),
        ...(arrearsPaid ? { last_arrears_paid_date: paidDate } : {}),
        ...(cleared || arrearsPaid ? { warning_level: 0 } : {}),
        ...(cleared ? { owing_since: null, last_arrears_paid_date: null } : {}),
      };

      const { error: uErr } = await c
        .from("fund")
        .upsert(fundPatch, { onConflict: "player_id" });
      if (uErr) return alert(uErr.message);

      if (paidAmt > 0) {
        const { error: pErr } = await c.from("fund_payments").insert({
          player_id: pid,
          amount: paidAmt,
          previous_balance: oldBal,
          new_balance: newBal,
          paid_date: paidDate,
          note: cleared ? "Balance cleared / settled" : "Partial payment",
        });
        if (pErr) return alert(pErr.message);
      }

      fundPane();
    }));
  };
  $("#ff").oninput = drawEditTable;
  drawEditTable();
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

// Gallery upload section
function compressImage(file, maxW = 1280, quality = 0.8) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, maxW / Math.max(img.width, img.height));
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      const cv = document.createElement("canvas");
      cv.width = w;
      cv.height = h;
      cv.getContext("2d").drawImage(img, 0, 0, w, h);
      cv.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("Compression failed"))),
        "image/jpeg",
        quality
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Invalid image file"));
    };
    img.src = url;
  });
}

async function galleryPane() {
  $("#pane").innerHTML = `<div class="card muted">Loading gallery…</div>`;
  const { data: items, error } = await c
    .from("gallery_photos")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    $("#pane").innerHTML = `<div class="card muted">${esc(error.message)}</div>`;
    return;
  }

  const albums = [...new Set(items.map((it) => (it.album || "General").trim()).filter(Boolean))].sort();
  if (!albums.includes("General")) albums.unshift("General");

  const albumOptions = (selected) =>
    albums
      .map((a) => `<option value="${esc(a)}" ${a === selected ? "selected" : ""}>${esc(a)}</option>`)
      .join("");

  $("#pane").innerHTML = `
    <div class="card">
      <h3 style="margin-top:0">📸 Upload Match / Team Photos</h3>
      <div class="rowf" style="flex-wrap:wrap;gap:10px;align-items:center">
        <input type="file" id="gal-file" accept="image/*" multiple>
        <select id="gal-album-sel" style="min-width:170px">
          ${albumOptions(albums[0])}
          <option value="__new__">➕ Create new album…</option>
        </select>
        <input type="text" id="gal-album-new" placeholder="New album name" style="display:none;min-width:170px">
        <input type="text" id="gal-cap" placeholder="Caption (optional)" style="flex:1;min-width:180px">
        <label style="display:flex;align-items:center;gap:6px">
          <input type="checkbox" id="gal-feat" checked> Featured
        </label>
        <button class="btn" id="gal-up">Upload</button>
      </div>
      <div id="gal-status" class="muted" style="margin-top:8px;font-size:.85rem"></div>
    </div>
    <div class="card">
      <h3 style="margin-top:0">Uploaded Photos (${items.length})</h3>
      ${items.length ? `<div class="adm-gal-grid">${items.map((it) => `
        <div class="adm-gal-card" data-gid="${it.id}" data-gpath="${esc(it.storage_path)}">
          <img src="${esc(it.photo_url)}" alt="" loading="lazy">
          <select data-galbum="${it.id}">
            ${albumOptions((it.album || "General").trim() || "General")}
          </select>
          <input type="text" value="${esc(it.caption || "")}" placeholder="Caption…" data-gcap="${it.id}">
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:.82rem">
            <label><input type="checkbox" data-gfeat="${it.id}" ${it.featured ? "checked" : ""}> Featured</label>
            <a class="link" data-gdel="${it.id}">Delete</a>
          </div>
        </div>`).join("")}</div>` : `<p class="muted">No photos uploaded yet.</p>`}
    </div>`;

  const albumSel = $("#gal-album-sel");
  const albumNew = $("#gal-album-new");

  albumSel.onchange = () => {
    const isNew = albumSel.value === "__new__";
    albumNew.style.display = isNew ? "inline-block" : "none";
    if (isNew) albumNew.focus();
  };

  $("#gal-up").onclick = async () => {
    const files = [...($("#gal-file").files ?? [])];
    if (!files.length) return alert("Pick at least one photo first.");

    let album = albumSel.value;
    if (album === "__new__") {
      album = albumNew.value.trim();
      if (!album) return alert("Enter a name for the new album.");
    }

    const caption = $("#gal-cap").value.trim();
    const featured = $("#gal-feat").checked;
    const btn = $("#gal-up"), status = $("#gal-status");
    btn.disabled = true;

    try {
      for (let i = 0; i < files.length; i++) {
        status.textContent = `Compressing & uploading ${i + 1} of ${files.length}…`;
        const blob = await compressImage(files[i]);
        const path = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`;

        const { error: upErr } = await c.storage
          .from("gallery")
          .upload(path, blob, { contentType: "image/jpeg", upsert: false });
        if (upErr) throw upErr;

        const { data: pub } = c.storage.from("gallery").getPublicUrl(path);
        const { error: dbErr } = await c.from("gallery_photos").insert({
          photo_url: pub.publicUrl,
          storage_path: path,
          album,
          caption,
          featured,
        });
        if (dbErr) throw dbErr;
      }
      galleryPane();
    } catch (err) {
      alert(err.message);
      btn.disabled = false;
      status.textContent = "";
    }
  };

  document.querySelectorAll("[data-galbum]").forEach((sel) => {
    sel.onchange = async () => {
      const album = sel.value || "General";
      const { error: err } = await c.from("gallery_photos").update({ album }).eq("id", sel.dataset.galbum);
      if (err) alert(err.message);
    };
  });

  document.querySelectorAll("[data-gcap]").forEach((inp) => {
    inp.onchange = async () => {
      await c.from("gallery_photos").update({ caption: inp.value.trim() }).eq("id", inp.dataset.gcap);
    };
  });

  document.querySelectorAll("[data-gfeat]").forEach((cb) => {
    cb.onchange = async () => {
      await c.from("gallery_photos").update({ featured: cb.checked }).eq("id", cb.dataset.gfeat);
    };
  });

  document.querySelectorAll("[data-gdel]").forEach((a) => {
    a.onclick = async () => {
      if (!confirm("Delete this photo?")) return;
      const card = a.closest("[data-gid]");
      const id = card.dataset.gid, path = card.dataset.gpath;
      await c.storage.from("gallery").remove([path]);
      await c.from("gallery_photos").delete().eq("id", id);
      galleryPane();
    };
  });
}



function cropSponsorLogo(file) {
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
    img.onload = () => {
      URL.revokeObjectURL(url);

      const dlg = document.createElement("dialog");
      dlg.style.cssText = "border:0;border-radius:16px;padding:16px;max-width:400px;width:94%;background:#1a232c;color:#e8eef3;text-align:center;";
      dlg.innerHTML = `
        <h3 style="margin:0 0 6px;font-size:1.05rem">Crop Sponsor Logo</h3>
        <p style="margin:0 0 12px;font-size:.8rem;color:#9aa7b2">Drag to position · Slide to zoom into the logo</p>
        <canvas id="sp-crop-cv" width="360" height="220" style="width:100%;max-width:360px;border-radius:12px;touch-action:none;cursor:grab;background:#0d131a"></canvas>
        <div style="display:flex;align-items:center;gap:10px;margin:12px 4px">
          <span style="font-size:.82rem;color:#9aa7b2">Zoom</span>
          <input id="sp-crop-zoom" type="range" min="0.5" max="4" step="0.02" value="1" style="flex:1;accent-color:#1f8a3b">
        </div>
        <div style="display:flex;justify-content:center;gap:8px;margin-top:8px">
          <button id="sp-crop-ok" class="btn" type="button">Crop &amp; Upload</button>
          <button id="sp-crop-no" class="btn alt" type="button">Cancel</button>
        </div>`;
      document.body.appendChild(dlg);
      dlg.showModal();

      const cv = dlg.querySelector("#sp-crop-cv");
      const ctx = cv.getContext("2d");
      const zoomEl = dlg.querySelector("#sp-crop-zoom");

      const W = 360, H = 220;
      const CW = 300, CH = 120; // 2.5:1 crop box matching the sponsor ribbon pill
      const CX = (W - CW) / 2, CY = (H - CH) / 2;
      const baseScale = Math.min(CW / img.width, CH / img.height);

      let zoom = 1, ox = 0, oy = 0, dragging = false, sx = 0, sy = 0;

      const draw = () => {
        const sc = baseScale * zoom;
        const iw = img.width * sc, ih = img.height * sc;

        ctx.clearRect(0, 0, W, H);

        // White backing inside the crop box (matches the ribbon pill)
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(CX, CY, CW, CH);

        ctx.drawImage(img, W / 2 - iw / 2 + ox, H / 2 - ih / 2 + oy, iw, ih);

        // Dark mask outside the crop box
        ctx.save();
        ctx.fillStyle = "rgba(0, 0, 0, 0.62)";
        ctx.beginPath();
        ctx.rect(0, 0, W, H);
        ctx.rect(CX, CY, CW, CH);
        ctx.fill("evenodd");

        // Crop box border
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2;
        ctx.strokeRect(CX, CY, CW, CH);
        ctx.restore();
      };

      zoomEl.oninput = () => { zoom = +zoomEl.value; draw(); };

      cv.onpointerdown = (e) => {
        dragging = true; sx = e.clientX; sy = e.clientY;
        cv.setPointerCapture(e.pointerId);
        cv.style.cursor = "grabbing";
      };
      cv.onpointermove = (e) => {
        if (!dragging) return;
        const ratio = W / cv.getBoundingClientRect().width;
        ox += (e.clientX - sx) * ratio;
        oy += (e.clientY - sy) * ratio;
        sx = e.clientX; sy = e.clientY;
        draw();
      };
      cv.onpointerup = cv.onpointercancel = () => { dragging = false; cv.style.cursor = "grab"; };

      const close = (res) => { dlg.close(); dlg.remove(); resolve(res); };
      dlg.querySelector("#sp-crop-no").onclick = () => close(null);
      dlg.oncancel = (e) => { e.preventDefault(); close(null); };

      dlg.querySelector("#sp-crop-ok").onclick = () => {
        const OUT_W = 500, OUT_H = 200;
        const out = document.createElement("canvas");
        out.width = OUT_W; out.height = OUT_H;
        const octx = out.getContext("2d");

        const factor = OUT_W / CW;
        const sc = baseScale * zoom * factor;
        const iw = img.width * sc, ih = img.height * sc;

        // Keep transparent background if PNG, or fill white if you prefer solid cards
        octx.fillStyle = "#ffffff";
        octx.fillRect(0, 0, OUT_W, OUT_H);
        octx.drawImage(img, OUT_W / 2 - iw / 2 + ox * factor, OUT_H / 2 - ih / 2 + oy * factor, iw, ih);

        out.toBlob((blob) => close(blob), "image/webp", 0.9);
      };

      draw();
    };
    img.src = url;
  });
}


async function sponsorsPane() {
  $("#pane").innerHTML = `<div class="card muted">Loading sponsors…</div>`;
  const { data: items, error } = await c
    .from("sponsors")
    .select("*")
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });

  if (error) return ($("#pane").innerHTML = `<div class="card muted">${esc(error.message)}</div>`);

  $("#pane").innerHTML = `
    <div class="card">
      <h3 style="margin-top:0">🤝 Add Sponsor Logo</h3>
      <div class="rowf" style="flex-wrap:wrap;gap:10px">
        <input type="file" id="sp-file" accept="image/*">
        <input type="text" id="sp-name" placeholder="Sponsor name (optional)" style="flex:1;min-width:180px">
        <button class="btn" id="sp-up">Add Sponsor</button>
      </div>
      <div id="sp-status" class="muted" style="margin-top:8px;font-size:.85rem"></div>
    </div>
    <div class="card">
      <h3 style="margin-top:0">Active Sponsors (${items.length})</h3>
      ${items.length ? `<div class="adm-gal-grid">${items.map((it, idx) => `
        <div class="adm-gal-card" data-sid="${it.id}" data-spath="${esc(it.storage_path)}">
          <img src="${esc(it.logo_url)}" alt="${esc(it.name)}" style="object-fit:contain;background:#fff;padding:8px;height:100px">
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:.85rem;margin-top:6px">
            <span style="font-weight:600">${idx + 1}. ${esc(it.name || "Sponsor")}</span>
            <a class="link" data-sdel="${it.id}">Remove</a>
          </div>
          <div style="display:flex;gap:6px;margin-top:8px">
            <button type="button" class="btn alt" data-smove="-1" data-idx="${idx}" ${idx === 0 ? "disabled" : ""} style="flex:1;padding:4px 8px;font-size:.8rem">◀ Left</button>
            <button type="button" class="btn alt" data-smove="1" data-idx="${idx}" ${idx === items.length - 1 ? "disabled" : ""} style="flex:1;padding:4px 8px;font-size:.8rem">Right ▶</button>
          </div>
        </div>`).join("")}</div>` : `<p class="muted">No sponsors added yet.</p>`}
    </div>`;

  $("#sp-up").onclick = async () => {
    const file = $("#sp-file").files?.[0];
    if (!file) return alert("Pick a logo image first.");

    const blob = await cropSponsorLogo(file);
    if (!blob) return;

    const name = $("#sp-name").value.trim();
    const btn = $("#sp-up"), status = $("#sp-status");
    btn.disabled = true;
    status.textContent = "Uploading…";

    try {
      const path = `sponsors/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.webp`;
      const { error: upErr } = await c.storage
        .from("gallery")
        .upload(path, blob, { contentType: "image/webp", upsert: false });
      if (upErr) throw upErr;

      const { data: pub } = c.storage.from("gallery").getPublicUrl(path);
      const nextOrder = items.length ? Math.max(...items.map((x) => x.sort_order ?? 0)) + 1 : 0;
      const { error: dbErr } = await c.from("sponsors").insert({
        name,
        logo_url: pub.publicUrl,
        storage_path: path,
        sort_order: nextOrder,
      });
      if (dbErr) throw dbErr;

      sponsorsPane();
    } catch (err) {
      alert(err.message);
      btn.disabled = false;
      status.textContent = "";
    }
  };

  document.querySelectorAll("[data-smove]").forEach((btn) => {
    btn.onclick = async () => {
      const idx = Number(btn.dataset.idx);
      const dir = Number(btn.dataset.smove);
      const targetIdx = idx + dir;
      if (targetIdx < 0 || targetIdx >= items.length) return;

      btn.disabled = true;
      const reordered = [...items];
      [reordered[idx], reordered[targetIdx]] = [reordered[targetIdx], reordered[idx]];

      // Persist clean sequential sort_order for the two swapped rows
      const a = reordered[idx], b = reordered[targetIdx];
      const [r1, r2] = await Promise.all([
        c.from("sponsors").update({ sort_order: idx }).eq("id", a.id),
        c.from("sponsors").update({ sort_order: targetIdx }).eq("id", b.id),
      ]);
      if (r1.error || r2.error) {
        alert((r1.error || r2.error).message);
      }
      sponsorsPane();
    };
  });

  document.querySelectorAll("[data-sdel]").forEach((a) => {
    a.onclick = async () => {
      if (!confirm("Remove this sponsor logo?")) return;
      const card = a.closest("[data-sid]");
      await c.storage.from("gallery").remove([card.dataset.spath]);
      await c.from("sponsors").delete().eq("id", card.dataset.sid);
      sponsorsPane();
    };
  });
}



start();