import { getMonths, getMonth, getFund } from "./api.js?v=6";
import { computeMonth, byRating, byPlayed } from "./stats.js?v=6";
import { drawLineup, drawPlayerCard, shareCanvas, splitTeams } from "./share.js?v=6";

const $ = (s) => document.querySelector(s);
const view = $("#view");
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const n = (v) => (Number.isInteger(v) ? v : v.toFixed(1));
const monthName = (m) => new Date(m + "-01").toLocaleString("en", { month: "long", year: "numeric" });
const monthOnly = (m) => new Date(m + "-01").toLocaleString("en", { month: "long" });
const dayName = (d) => new Date(d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
const MEDALS = ["🥇", "🥈", "🥉"];

let data = null, tab = "ratings", photos = {}, month = "";

const avatar = (name) => photos[name]
  ? `<img class="av" src="${esc(photos[name])}" alt="" loading="lazy">`
  : `<span class="av">${esc(name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase())}</span>`;
const plink = (name) => `<a class="pl" data-player="${esc(name)}">${esc(name)}</a>`;

async function load(m) {
  month = m; data = await getMonth(m); photos = {};
  data.days.forEach((d) => d.players.forEach((p) => p.photo && (photos[p.name] = p.photo)));
  render();
}

function ratings() {
  const { totalDays, minPlay, players } = computeMonth(data);
  const rated = players.filter((p) => p.eligible).sort(byRating);
  const unrated = players.filter((p) => !p.eligible).sort(byPlayed);

  const rows = rated.map((p, i) => `<tr><td>${i + 1}</td><td>${plink(p.name)}</td><td>${n(p.played)}</td><td>${n(p.won)}</td><td>${n(p.lost)}</td><td>${n(p.mom)}</td>
    <td>${p.performance.toFixed(2)}</td><td>${p.attendance.toFixed(2)}</td><td>${p.momScore.toFixed(2)}</td><td>−${p.failure.toFixed(2)}</td><td class="rating">${p.rating.toFixed(2)}</td></tr>`).join("");

  const podium = rated.slice(0, 3).map((p, i) => `<div class="card p${i + 1}">${MEDALS[i]}<br>${avatar(p.name)}<br>${plink(p.name)}<b class="rating">${p.rating.toFixed(2)}</b></div>`).join("");

  const unratedHtml = unrated.length
    ? `<details class="card"><summary>Other players (${unrated.length}) – below minimum attendance</summary>
        <div class="scroll" style="margin-top:10px"><table><thead><tr><th>#</th><th>Player</th><th>Played</th><th>Won</th><th>Lost</th><th>MOM</th></tr></thead>
        <tbody>${unrated.map((p, i) => `<tr><td>${i + 1}</td><td>${plink(p.name)}</td><td>${n(p.played)}</td><td>${n(p.won)}</td><td>${n(p.lost)}</td><td>${n(p.mom)}</td></tr>`).join("")}</tbody></table></div></details>`
    : "";

  return `<div class="podium">${podium}</div>
    <div class="card">
      <h3 class="rating-title">${esc(monthOnly(month))} Month's Rating</h3>
      <p class="muted rating-sub">Total Played: ${totalDays} Days, Minimum Attendance Required for rating: ${n(minPlay)} Days</p>
      <div class="table-wrap"><table class="rating-table">
        <thead><tr><th>#</th><th>Player</th><th>Played</th><th>Won</th><th>Lost</th><th>MOM</th><th>Perf /5</th><th>Att /3.5</th><th>MOM /1.5</th><th>Loss</th><th>Total /10</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
    </div>${unratedHtml}`;
}

function leaders() {
  const { players, minPlay } = computeMonth(data);
  const cats = [
    ["⭐ Most Rated", players.filter((p) => p.eligible).sort(byRating), (p) => p.rating.toFixed(2)],
    ["🏃 Most Played (gift winners)", [...players].sort(byPlayed), (p) => n(p.played) + " days"],
    ["🏆 Most Man of the Match", players.filter((p) => p.mom > 0).sort((a, b) => b.mom - a.mom || b.played - a.played), (p) => n(p.mom)],
    ["✅ Most Wins", [...players].sort((a, b) => b.won - a.won || b.played - a.played), (p) => n(p.won)],
    [`📈 Best Win Rate (min ${minPlay.toFixed(1)} days)`, players.filter((p) => p.eligible).sort((a, b) => b.won / b.played - a.won / a.played || b.played - a.played), (p) => Math.round((p.won / p.played) * 100) + "%"],
  ];
  return cats.map(([title, list, val]) => `<div class="card lead"><h3>${title}</h3>${list.slice(0, 3).map((p, i) =>
    `<div class="row">${MEDALS[i]} ${avatar(p.name)} ${plink(p.name)}<span class="val">${val(p)}</span></div>`).join("") || "<p class='muted'>No data yet</p>"}</div>`).join("");
}

function matches() {
  return [...data.days].reverse().map((d) => {
    const { blue, red } = splitTeams(d);
    const list = (arr) => arr.map((p) => `<li>${plink(p.name)}${p.time === "HT" || p.time?.startsWith("HT") ? " <span class='muted'>(HT)</span>" : ""}${p.time === "PART" ? " <span class='muted'>(short)</span>" : ""}${p.gk || /GK/.test(p.time ?? "") ? " 🧤" : ""}${p.mom ? " <span class='mom'>★ MOM</span>" : ""}</li>`).join("");
    return `<details class="card"><summary>${dayName(d.date)} &nbsp; <span class="score"><span class="blue">${d.blue}</span> : <span class="red">${d.red}</span></span></summary>
      <div class="teams"><div><h4 class="blue">Blue</h4><ul>${list(blue)}</ul></div><div><h4 class="red">Red</h4><ul>${list(red)}</ul></div></div>
      <button class="btn alt" data-lineup="${d.date}">Share lineup image</button></details>`;
  }).join("");
}

async function gallery() {
  let list = [];
  try { list = (await (await fetch("data/photos.json")).json()).filter((p) => !p.driveId.startsWith("PASTE")); } catch { }
  if (!list.length) return `<div class="card muted">No photos yet.</div>`;
  return `<div class="photos">${list.map((p) => `<figure style="margin:0"><a href="https://drive.google.com/file/d/${esc(p.driveId)}/view" target="_blank" rel="noopener">
    <img loading="lazy" src="https://drive.google.com/thumbnail?id=${esc(p.driveId)}&sz=w600" alt="${esc(p.caption)}"></a><figcaption class="muted">${esc(p.caption)}</figcaption></figure>`).join("")}</div>`;
}

async function fund() {
  let f; try { f = await getFund(); } catch (e) { return `<div class="card muted">Could not load fund details: ${esc(e.message)}</div>`; }
  if (!f || !f.items.length) return `<div class="card muted">No fund details yet.</div>`;
  const pending = f.items.filter((x) => x.balance < 0).sort((x, y) => x.balance - y.balance);
  const extra = f.items.filter((x) => x.balance > 0).sort((x, y) => y.balance - x.balance);
  f.items.forEach((x) => x.photo && !photos[x.name] && (photos[x.name] = x.photo));
  const sum = (l) => Math.abs(l.reduce((t, x) => t + x.balance, 0));
  const rs = (v) => "₹" + Math.abs(v).toLocaleString("en-IN");
  const rows = (l, cls) => l.map((x) => `<div class="row">${avatar(x.name)} ${plink(x.name)}<span class="val ${cls}">${rs(x.balance)}</span></div>`).join("") || "<p class='muted'>Nobody</p>";
  return `<div class="podium" style="grid-template-columns:1fr 1fr"><div class="card"><div class="muted">Pending to pay</div><b class="red">${rs(sum(pending))}</b><span class="muted">${pending.length} players</span></div>
    <div class="card"><div class="muted">Paid extra / advance</div><b style="color:var(--green)">${rs(sum(extra))}</b><span class="muted">${extra.length} players</span></div></div>
    <div class="card lead"><h3>⏳ Pending to pay</h3>${rows(pending, "red")}</div>
    <div class="card lead"><h3>💰 Paid extra</h3>${rows(extra, "")}</div>
    ${f.asOf ? `<p class="muted" style="text-align:center">Balances as of ${dayName(f.asOf)}</p>` : ""}`;
}

function openPlayer(name) {
  const { players } = computeMonth(data);
  const p = players.find((x) => x.name === name); if (!p) return;
  const rank = p.eligible ? players.filter((x) => x.eligible).sort(byRating).findIndex((x) => x === p) + 1 : null;
  const d = $("#pl");
  d.innerHTML = `${avatar(p.name)}<h2>${esc(p.name)}</h2><p class="muted">${monthName(month)}</p>
    <div class="rating" style="font-size:2.2rem">${p.rating != null ? p.rating.toFixed(2) : "—"}</div><div class="muted">${rank ? "Rank #" + rank : "Not rated (below minimum days)"}</div>
    <div class="grid"><div><b>${n(p.played)}</b>Played</div><div><b>${n(p.won)}</b>Won</div><div><b>${n(p.lost)}</b>Lost</div><div><b>${n(p.mom)}</b>MOM</div></div>
    <button class="btn" id="shp">Share as image</button><button class="btn alt" id="cl">Close</button>`;
  d.showModal();
  $("#cl").onclick = () => d.close();
  $("#shp").onclick = async () => shareCanvas(await drawPlayerCard(p, { photo: photos[name], label: monthName(month), rank }), `${name.replace(/\s+/g, "-")}-${month}.png`);
}

async function render() {
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
  view.innerHTML = await ({ ratings, leaders, matches, gallery, fund }[tab])();
}

view.addEventListener("click", async (e) => {
  const pl = e.target.closest("[data-player]"); if (pl) return openPlayer(pl.dataset.player);
  const lu = e.target.closest("[data-lineup]");
  if (lu) { const day = data.days.find((d) => d.date === lu.dataset.lineup); shareCanvas(await drawLineup(day), `lineup-${day.date}.jpg`); }
});
document.querySelectorAll("#tabs button").forEach((b) => (b.onclick = () => { tab = b.dataset.tab; render(); }));
$("#month").onchange = (e) => load(e.target.value);
const months = await getMonths();
$("#month").innerHTML = months.map((m) => `<option value="${m}">${monthName(m)}</option>`).join("");
load(months[0]);
