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

let fundCache = null, fundDate = "";

function shareText(text) {
  if (navigator.share) {
    navigator.share({ text }).catch(() => { });
  } else {
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
  }
}

const avatar = (name) => photos[name]
  ? `<img class="av" src="${esc(photos[name])}" alt="" loading="lazy">`
  : `<span class="av">${esc(name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase())}</span>`;
const plink = (name) => `<a class="pl" data-player="${esc(name)}">${esc(name)}</a>`;
const nickOf = (p) => p.nick || p.name;
const timeTag = (p) => {
  const t = p.time === "PART" ? "Short" : p.time?.startsWith("HT") ? "HT" : "FT";
  return `${t}${p.gk || /GK/.test(p.time ?? "") ? " 🧤" : ""}`;
};
const POS_LIST = ["GK", "LWB", "CB", "RWB", "LF", "RF"];
function assignSlots(list) {
  const slots = {}, subs = [], rest = [];
  list.forEach((p) => (p.sub ? subs : rest).push(p));
  const free = [];
  rest.sort((a, b) => (a.time === "HT") - (b.time === "HT")).forEach((p) => {
    const want = POS_LIST.includes(p.position) ? p.position : p.gk || /GK/.test(p.time ?? "") ? "GK" : null;
    if (want && !slots[want]) slots[want] = p; else free.push(p);
  });
  for (const pos of ["CB", "LWB", "RWB", "LF", "RF"]) if (!slots[pos] && free.length) slots[pos] = free.shift();
  return { slots, subs: [...subs, ...free] };
}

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
    ? `<details class="card"><summary>Other players (${unrated.length}) – Low Attendance</summary>
        <div class="scroll" style="margin-top:10px"><table><thead><tr><th>#</th><th>Player</th><th>Played</th><th>Won</th><th>Lost</th><th>MOM</th></tr></thead>
        <tbody>${unrated.map((p, i) => `<tr><td>${i + 1}</td><td>${plink(p.name)}</td><td>${n(p.played)}</td><td>${n(p.won)}</td><td>${n(p.lost)}</td><td>${n(p.mom)}</td></tr>`).join("")}</tbody></table></div></details>`
    : "";

  return `<div class="podium">${podium}</div>
    <div class="card">
      <h3 class="rating-title">${esc(monthOnly(month))} Player Ratings</h3>
      <p class="muted rating-sub">Total Played: ${totalDays} Days, Minimum Attendance for rating: ${n(minPlay)} Days</p>
      <div class="table-wrap"><table class="rating-table">
        <thead><tr><th>#</th><th>Player</th><th>Played</th><th>Won</th><th>Lost</th><th>MOM</th><th>Perf /5</th><th>Att /3.5</th><th>MOM /1.5</th><th>Loss</th><th>Total /10</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
    </div>${unratedHtml}`;
}

function topThree(list, keyFn) {
  const out = [];
  let rank = 0, lastKey = null;
  for (const p of list) {
    const k = keyFn(p);
    if (k !== lastKey) {
      rank++;
      if (rank > 3) break;
      lastKey = k;
    }
    out.push({ p, rank });
  }
  return out;
}

function leaders() {
  const { players, minPlay } = computeMonth(data);
  const cats = [
    {
      icon: "⭐", title: "Most Rated", sub: `Min ${n(minPlay)} days`, accent: "#f59e0b",
      list: players.filter((p) => p.eligible).sort(byRating),
      key: (p) => p.rating.toFixed(2),
      val: (p) => p.rating.toFixed(2),
    },
    {
      icon: "🏃", title: "Most Played", sub: "Gift winners", accent: "#10b981",
      list: [...players].sort(byPlayed),
      key: (p) => n(p.played),
      val: (p) => `${n(p.played)} days`,
    },
    {
      icon: "🏆", title: "Most Man of the Match", sub: "Match winners", accent: "#eab308",
      list: players.filter((p) => p.mom > 0).sort((a, b) => b.mom - a.mom || b.played - a.played),
      key: (p) => n(p.mom),
      val: (p) => `${n(p.mom)} MOM`,
    },
    // {
    //   icon: "✅", title: "Most Wins", sub: "Total victories", accent: "#3b82f6",
    //   list: players.filter((p) => p.won > 0).sort((a, b) => b.won - a.won || b.played - a.played),
    //   key: (p) => n(p.won),
    //   val: (p) => `${n(p.won)} wins`,
    // },
    {
      icon: "📈", title: "Best Win Rate", sub: `Min ${n(minPlay)} days`, accent: "#8b5cf6",
      list: players.filter((p) => p.eligible).sort((a, b) => b.won / b.played - a.won / a.played || b.played - a.played),
      key: (p) => Math.round((p.won / p.played) * 100),
      val: (p) => `${Math.round((p.won / p.played) * 100)}%`,
    },
  ];

  return `<div class="leaders-grid">${cats.map((c) => {
    const top = topThree(c.list, c.key);
    const body = top.length
      ? top.map(({ p, rank }) => `
          <div class="leader-row rank-${rank}">
            <span class="leader-medal">${MEDALS[rank - 1]}</span>
            <span class="leader-av">${avatar(p.name)}</span>
            <span class="leader-name">${plink(p.name)}</span>
            <span class="leader-val">${c.val(p)}</span>
          </div>`).join("")
      : `<p class="muted" style="padding:12px">No data yet</p>`;

    return `<section class="card leader-card" style="--accent:${c.accent}">
      <div class="leader-head">
        <span class="leader-icon">${c.icon}</span>
        <div>
          <h3>${c.title}</h3>
          <span class="leader-sub">${c.sub}</span>
        </div>
      </div>
      <div class="leader-list">${body}</div>
    </section>`;
  }).join("")}</div>`;
}

function matches() {
  let blueWins = 0, redWins = 0, draws = 0;
  for (const d of data.days) {
    if (d.blue > d.red) blueWins++;
    else if (d.red > d.blue) redWins++;
    else draws++;
  }
  const total = data.days.length || 1;
  const bluePct = Math.round((blueWins / total) * 100);
  const redPct = Math.round((redWins / total) * 100);

  const summary = `
    <h3 class="sec-head">${esc(monthOnly(month))} Head-to-Head</h3>
    <div class="card h2h-card">
      <div class="h2h-nums">
        <div class="h2h-side blue"><span>BLUE WINS</span><b>${blueWins}</b></div>
        <div class="h2h-mid"><span>${draws ? `${draws} DRAW${draws > 1 ? "S" : ""}` : `${data.days.length} MATCHES`}</span></div>
        <div class="h2h-side red"><span>RED WINS</span><b>${redWins}</b></div>
      </div>
      <div class="h2h-bar">
        <div class="h2h-fill-b" style="width:${bluePct}%"></div>
        <div class="h2h-fill-r" style="width:${redPct}%"></div>
      </div>
    </div>`;

  const cards = [...data.days].reverse().map((d) => {
    const moms = d.players.filter((p) => p.mom);
    const momHtml = moms.length
      ? `<div class="mc-mom"><span>★ MOM:</span> ${moms.map((p) => `<b>${esc(nickOf(p))}</b>`).join(" · ")}</div>`
      : `<div class="mc-mom muted">No MOM recorded</div>`;
    return `<article class="card match-card" data-match="${d.date}" role="button" tabindex="0">
      <div class="mc-top"><span class="mc-date">${dayName(d.date)}</span><span class="mc-hint">View lineup ↗</span></div>
      <div class="mc-score">
        <div class="mc-team mc-blue"><span>BLUE</span><b>${d.blue}</b></div>
        <div class="mc-vs">FT</div>
        <div class="mc-team mc-red"><b>${d.red}</b><span>RED</span></div>
      </div>
      ${momHtml}
    </article>`;
  }).join("");

  return `${summary}<h3 class="sec-head">Match Results</h3><div class="matches-list">${cards || `<div class="card muted">No matches yet.</div>`}</div>`;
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
  if (!f || (!f.items.length && !f.daily?.length)) return `<div class="card muted">No fund details yet.</div>`;
  fundCache = f;

  const pending = f.items.filter((x) => x.balance < 0).sort((x, y) => x.balance - y.balance);
  const extra = f.items.filter((x) => x.balance > 0).sort((x, y) => y.balance - x.balance);
  f.items.forEach((x) => x.photo && !photos[x.name] && (photos[x.name] = x.photo));

  const rs = (v) => (v < 0 ? "−₹" : "₹") + Math.abs(v).toLocaleString("en-IN");
  const absRs = (v) => "₹" + Math.abs(v).toLocaleString("en-IN");
  const sum = (l) => Math.abs(l.reduce((t, x) => t + x.balance, 0));

  // Overall committee summary for selected date (defaults to latest)
  const daily = f.daily ?? [];
  if (!fundDate || !daily.some((d) => d.date === fundDate)) fundDate = daily[0]?.date ?? "";
  const cur = daily.find((d) => d.date === fundDate);
  const inHand = cur ? cur.actual - cur.pending : 0;

  const overallHtml = cur ? `
    <section class="card fund-overall">
      <div class="fund-sec-head">
        <div>
          <h3>🏦 Committee Fund Overview</h3>
          <span class="muted">Income &amp; expenses reflect in actual balance</span>
        </div>
        <button class="btn-wa" data-share-fund="overall">Share</button>
      </div>
      <div class="fund-date-row">
        <label class="muted" for="fdate">Date:</label>
        <select id="fdate">${daily.map((d) => `<option value="${d.date}" ${d.date === cur.date ? "selected" : ""}>${dayName(d.date)}</option>`).join("")}</select>
      </div>
      <div class="fund-grid">
        <div class="fund-box main">
          <span>Actual Committee Balance</span>
          <b class="${cur.actual < 0 ? "red" : "green"}">${rs(cur.actual)}</b>
        </div>
        <div class="fund-box">
          <span>Committee Cash in Hand</span>
          <b class="${inHand < 0 ? "red" : "green"}">${rs(inHand)}</b>
          <small class="muted">Actual − Pending</small>
        </div>
        <div class="fund-box">
          <span>Pending from Players</span>
          <b class="red">${absRs(cur.pending)}</b>
        </div>
        <div class="fund-box">
          <span>Player Advance</span>
          <b class="green">${absRs(cur.advance)}</b>
          <small class="muted">Not in committee balance</small>
        </div>
        <div class="fund-box">
          <span>Other Income (Day)</span>
          <b class="green">${absRs(cur.income)}</b>
        </div>
        <div class="fund-box">
          <span>Expenses (Day)</span>
          <b class="red">${absRs(cur.expenses)}</b>
        </div>
      </div>
    </section>` : "";

  const rows = (l, cls) => l.map((x) => `<div class="row">${avatar(x.name)} ${plink(x.name)}<span class="val ${cls}">${absRs(x.balance)}</span></div>`).join("") || "<p class='muted'>Nobody</p>";

  return `${overallHtml}
    <div class="card lead">
      <div class="fund-sec-head">
        <h3>⏳ Pending to pay (${pending.length} · <span class="red">${absRs(sum(pending))}</span>)</h3>
        <button class="btn-wa" data-share-fund="pending">Share</button>
      </div>
      ${rows(pending, "red")}
    </div>
    <div class="card lead">
      <div class="fund-sec-head">
        <h3>💰 Paid extra / advance (${extra.length} · <span class="green">${absRs(sum(extra))}</span>)</h3>
        <button class="btn-wa" data-share-fund="extra">Share</button>
      </div>
      ${rows(extra, "green")}
    </div>
    ${f.asOf ? `<p class="muted" style="text-align:center">Individual balances as of ${dayName(f.asOf)}</p>` : ""}`;
}

function openPlayer(name) {
  const { players } = computeMonth(data);
  const p = players.find((x) => x.name === name); if (!p) return;
  const rank = p.eligible ? players.filter((x) => x.eligible).sort(byRating).findIndex((x) => x === p) + 1 : null;
  const d = $("#pl");
  d.innerHTML = `${avatar(p.name)}<h2>${esc(p.name)}</h2><p class="muted">${monthName(month)}</p>
    <div class="rating" style="font-size:2.2rem">${p.rating != null ? p.rating.toFixed(2) : "—"}</div><div class="muted">${rank ? "Rank #" + rank : "Not rated (low attenance)"}</div>
    <div class="grid"><div><b>${n(p.played)}</b>Played</div><div><b>${n(p.won)}</b>Won</div><div><b>${n(p.lost)}</b>Lost</div><div><b>${n(p.mom)}</b>MOM</div></div>
    <button class="btn" id="shp">Share as image</button><button class="btn alt" id="cl">Close</button>`;
  d.showModal();
  $("#cl").onclick = () => d.close();
  $("#shp").onclick = async () => shareCanvas(await drawPlayerCard(p, { photo: photos[name], label: monthName(month), rank }), `${name.replace(/\s+/g, "-")}-${month}.png`);
}

function openMatch(date) {
  const day = data.days.find((d) => d.date === date);
  if (!day) return;
  const { blue, red } = splitTeams(day);
  const A = { red: assignSlots(red), blue: assignSlots(blue) };
  const moms = day.players.filter((p) => p.mom);

  const node = (p, team, pos) => {
    if (!p) return `<div class="mp-slot empty"></div>`;
    return `<div class="mp-slot ${team}">
      <div class="mp-av-wrap">
        ${avatar(p.name)}
        <span class="mp-pos">${pos}</span>
        ${p.mom ? `<span class="mp-star">★</span>` : ""}
      </div>
      <div class="mp-name">${esc(nickOf(p))}</div>
      <div class="mp-time">${timeTag(p)}</div>
    </div>`;
  };

  const subList = (list, team) => list.length
    ? list.map((p) => `<div class="mp-sub ${team}">
        ${avatar(p.name)}
        <span class="mp-sub-name">${esc(nickOf(p))}${p.mom ? ` <span class="mom">★</span>` : ""}</span>
        <span class="mp-time">${timeTag(p)}</span>
      </div>`).join("")
    : `<div class="muted" style="font-size:.82rem">No substitutes</div>`;

  const d = $("#pl");
  d.className = "match-dlg";
  d.innerHTML = `
    <div class="md-head">
      <div><h3>${dayName(day.date)}</h3><span class="muted">Full Match Lineup</span></div>
      <div style="margin-top:12px;text-align:center">
        <button class="btn-wa" id="share-lu">📤 Share Lineup (WhatsApp)</button>
      </div>
      <button class="md-close" id="cl" aria-label="Close">✕</button>
    </div>
    <div class="mc-score md-score">
      <div class="mc-team mc-red"><span>RED</span><b>${day.red}</b></div>
      <div class="mc-vs">FT</div>
      <div class="mc-team mc-blue"><b>${day.blue}</b><span>BLUE</span></div>
    </div>
    <div class="md-pitch">
      <div class="md-half red-half">
        <div class="mp-row">${node(A.red.slots.GK, "red", "GK")}</div>
        <div class="mp-row">${node(A.red.slots.RWB, "red", "RWB")}${node(A.red.slots.CB, "red", "CB")}${node(A.red.slots.LWB, "red", "LWB")}</div>
        <div class="mp-row">${node(A.red.slots.RF, "red", "RF")}${node(A.red.slots.LF, "red", "LF")}</div>
      </div>
      <div class="md-midline"></div>
      <div class="md-half blue-half">
        <div class="mp-row">${node(A.blue.slots.LF, "blue", "LF")}${node(A.blue.slots.RF, "blue", "RF")}</div>
        <div class="mp-row">${node(A.blue.slots.LWB, "blue", "LWB")}${node(A.blue.slots.CB, "blue", "CB")}${node(A.blue.slots.RWB, "blue", "RWB")}</div>
        <div class="mp-row">${node(A.blue.slots.GK, "blue", "GK")}</div>
      </div>
    </div>
    ${moms.length ? `<div class="md-sec"><h4 class="md-mom-title">★ MAN OF THE MATCH</h4>
      <div class="md-mom-list">${moms.map((p) => `<div class="mp-sub ${blue.includes(p) ? "blue" : "red"}">${avatar(p.name)}<span class="mp-sub-name">${esc(nickOf(p))}</span><span class="mp-time">${timeTag(p)}</span></div>`).join("")}</div></div>` : ""}
    <div class="md-subs-grid">
      <div class="md-sec"><h4 class="red">RED SUBSTITUTES</h4>${subList(A.red.subs, "red")}</div>
      <div class="md-sec"><h4 class="blue">BLUE SUBSTITUTES</h4>${subList(A.blue.subs, "blue")}</div>
    </div>`;
  d.showModal();
  const btn = document.getElementById("share-lu");
  if (btn) {
    btn.onclick = async () => {
      btn.disabled = true;
      btn.textContent = "Generating…";
      try {
        await shareCanvas(await drawLineup(day), `lineup-${day.date}.jpg`);
      } finally {
        btn.disabled = false;
        btn.textContent = "📤 Share Lineup (WhatsApp)";
      }
    };
  }
  $("#cl").onclick = () => d.close();
  d.onclick = (e) => { if (e.target === d) d.close(); };
}

async function render() {
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
  $("#month").style.display = tab === "fund" ? "none" : "";
  view.innerHTML = await ({ ratings, leaders, matches, gallery, fund }[tab])();
}

view.addEventListener("click", async (e) => {
  const pl = e.target.closest("[data-player]"); if (pl) return openPlayer(pl.dataset.player);
  const mc = e.target.closest("[data-match]"); if (mc) return openMatch(mc.dataset.match);
  const sf = e.target.closest("[data-share-fund]"); if (sf) return shareFund(sf.dataset.shareFund);
  const lu = e.target.closest("[data-lineup]");
  if (lu) { const day = data.days.find((d) => d.date === lu.dataset.lineup); shareCanvas(await drawLineup(day), `lineup-${day.date}.jpg`); }
});

document.querySelectorAll("#tabs button").forEach((b) => (b.onclick = () => { tab = b.dataset.tab; render(); }));
$("#month").onchange = (e) => load(e.target.value);
const months = await getMonths();
$("#month").innerHTML = months.map((m) => `<option value="${m}">${monthName(m)}</option>`).join("");
load(months[0]);
view.addEventListener("change", (e) => {
  if (e.target.id === "fdate") { fundDate = e.target.value; render(); }
});

function shareFund(kind) {
  if (!fundCache) return;
  const rs = (v) => (v < 0 ? "-₹" : "₹") + Math.abs(v).toLocaleString("en-IN");
  const absRs = (v) => "₹" + Math.abs(v).toLocaleString("en-IN");

  if (kind === "overall") {
    const cur = (fundCache.daily ?? []).find((d) => d.date === fundDate);
    if (!cur) return;
    const inHand = cur.actual - cur.pending;
    return shareText(
      `⚽ *Morning Blasters – Fund Summary*\n📅 ${dayName(cur.date)}\n\n` +
      `🏦 Actual Committee Balance: *${rs(cur.actual)}*\n` +
      `💵 Committee Cash in Hand: *${rs(inHand)}*\n` +
      `⏳ Pending from Players: *${absRs(cur.pending)}*\n` +
      `💰 Player Advance (held separately): *${absRs(cur.advance)}*\n` +
      `➕ Other Income: *${absRs(cur.income)}*\n` +
      `➖ Expenses: *${absRs(cur.expenses)}*`
    );
  }

  const isPend = kind === "pending";
  const list = fundCache.items
    .filter((x) => (isPend ? x.balance < 0 : x.balance > 0))
    .sort((a, b) => (isPend ? a.balance - b.balance : b.balance - a.balance));
  const total = Math.abs(list.reduce((t, x) => t + x.balance, 0));
  const title = isPend ? "⏳ *Pending Fund Payments*" : "💰 *Advance / Extra Paid*";
  const asOf = fundCache.asOf ? `\n📅 As of ${dayName(fundCache.asOf)}` : "";
  const lines = list.map((x, i) => `${i + 1}. ${x.name} — ${absRs(x.balance)}`).join("\n") || "None";
  shareText(`⚽ *Morning Blasters*\n${title}${asOf}\n\n${lines}\n\n*Total: ${absRs(total)}*`);
}
