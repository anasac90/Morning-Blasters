import { computeMonth, byRating, byPlayed } from "./stats.js";

const $ = (s) => document.querySelector(s);
const view = $("#view");
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const n = (v) => (Number.isInteger(v) ? v : v.toFixed(1));
const monthName = (m) => new Date(m + "-01").toLocaleString("en", { month: "long", year: "numeric" });
const dayName = (d) => new Date(d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

let months = [], data = null, tab = "ratings";

async function load(m) {
  data = await (await fetch(`data/${m}.json`)).json();
  render();
}

function ratings() {
  const { totalDays, minPlay, players } = computeMonth(data);
  const rated = players.filter((p) => p.eligible).sort(byRating);
  const podium = rated.slice(0, 3).map((p, i) =>
    `<div class="card p${i + 1}">${["🥇", "🥈", "🥉"][i]}<br>${esc(p.name)}<b class="rating">${p.rating.toFixed(2)}</b></div>`).join("");
  const rows = rated.map((p, i) => `<tr><td>${i + 1}</td><td>${esc(p.name)}</td><td>${n(p.played)}</td><td>${n(p.won)}</td><td>${n(p.lost)}</td><td>${p.mom}</td>
    <td>${p.performance.toFixed(2)}</td><td>${p.attendance.toFixed(2)}</td><td>${p.momScore.toFixed(2)}</td><td>−${p.failure.toFixed(2)}</td><td class="rating">${p.rating.toFixed(2)}</td></tr>`).join("");
  return `<div class="podium">${podium}</div>
    <div class="card scroll"><p class="muted">${totalDays} days played · minimum ${minPlay.toFixed(1)} days to be rated</p>
    <table><tr><th>#</th><th>Player</th><th>Played</th><th>Won</th><th>Lost</th><th>MOM</th><th>Perf /5</th><th>Att /3.5</th><th>MOM /1.5</th><th>Loss</th><th>Total /10</th></tr>${rows}</table></div>`;
}

function played() {
  const { totalDays, players } = computeMonth(data);
  const top = [...players].sort(byPlayed);
  const podium = top.slice(0, 3).map((p, i) =>
    `<div class="card p${i + 1}">${["🥇", "🥈", "🥉"][i]}<br>${esc(p.name)}<b>${n(p.played)}</b><span class="muted">of ${totalDays} days</span></div>`).join("");
  const rows = top.map((p, i) => `<tr><td>${i + 1}</td><td>${esc(p.name)}</td><td>${n(p.played)}</td><td>${n(p.won)}</td><td>${n(p.lost)}</td></tr>`).join("");
  return `<div class="podium">${podium}</div><div class="card scroll"><table><tr><th>#</th><th>Player</th><th>Played</th><th>Won</th><th>Lost</th></tr>${rows}</table></div>`;
}

function matches() {
  return [...data.days].reverse().map((d) => {
    // Sheet only stores WON/LOST per player, so the winning side is the team with the higher score.
    const blueWon = d.blue > d.red, draw = d.blue === d.red;
    const winners = d.players.filter((p) => p.result === "WON");
    const losers = d.players.filter((p) => p.result !== "WON");
    const list = (arr) => arr.map((p) => `<li>${esc(p.name)}${p.time.startsWith("HT") ? " <span class='muted'>(HT)</span>" : ""}${p.mom ? " <span class='mom'>★ MOM</span>" : ""}</li>`).join("");
    const [blue, red] = draw ? [winners, losers] : blueWon ? [winners, losers] : [losers, winners];
    return `<details class="card"><summary>${dayName(d.date)} &nbsp; <span class="score"><span class="blue">${d.blue}</span> : <span class="red">${d.red}</span></span></summary>
      <div class="teams"><div><h4 class="blue">Blue</h4><ul>${list(blue)}</ul></div><div><h4 class="red">Red</h4><ul>${list(red)}</ul></div></div></details>`;
  }).join("");
}

async function gallery() {
  let photos = [];
  try { photos = (await (await fetch("data/photos.json")).json()).filter((p) => !p.driveId.startsWith("PASTE")); } catch {}
  if (!photos.length) return `<div class="card muted">No photos yet.</div>`;
  return `<div class="photos">${photos.map((p) => `<figure style="margin:0"><a href="https://drive.google.com/file/d/${esc(p.driveId)}/view" target="_blank" rel="noopener">
    <img loading="lazy" src="https://drive.google.com/thumbnail?id=${esc(p.driveId)}&sz=w600" alt="${esc(p.caption)}"></a><figcaption class="muted">${esc(p.caption)}</figcaption></figure>`).join("")}</div>`;
}

async function render() {
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
  view.innerHTML = tab === "gallery" ? await gallery() : { ratings, played, matches }[tab]();
}

document.querySelectorAll("#tabs button").forEach((b) => (b.onclick = () => { tab = b.dataset.tab; render(); }));
$("#month").onchange = (e) => load(e.target.value);
months = (await (await fetch("data/months.json")).json()).sort().reverse();
$("#month").innerHTML = months.map((m) => `<option value="${m}">${monthName(m)}</option>`).join("");
load(months[0]);
