import { live, sb, getMonths, getMonth, getFund, getGallery, getFundHistory, getSponsors } from "./api.js?v=13";
import { computeMonth, byRating, byPlayed } from "./stats.js?v=13";
import { drawLineup, drawPlayerCard, drawFundImage, shareCanvas, splitTeams } from "./share.js?v=13";
import { FEES, GROUND_FEE } from "./stats.js?v=13";

const $ = (s) => document.querySelector(s);
const view = $("#view");
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const n = (v) => (Number.isInteger(v) ? v : v.toFixed(1));
const monthName = (m) => new Date(m + "-01").toLocaleString("en", { month: "long", year: "numeric" });
const monthOnly = (m) => new Date(m + "-01").toLocaleString("en", { month: "long" });
const periodLabel = (m) => {
  if (m === "ALL") return "All-Time";
  if (m.startsWith("YEAR:")) return `${m.slice(5)} Season`;
  return monthName(m);
};
const dayName = (d) => new Date(d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
const MEDALS = ["🥇", "🥈", "🥉"];
let matchLimit = 5;

let data = null, tab = "matches", photos = {}, nicks = {}, month = "";

let fundCache = null, fundDate = "";
const c = live ? await sb() : null;
let fundHistCache = null;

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
  const t = p.time ?? "";
  if (t === "PART") return "";
  if (/GK\s*\+\s*HT/i.test(t)) return "GK+HT 🧤";
  if (/HT/i.test(t) && /GK/i.test(t)) return "HT 🧤";
  const label = t.startsWith("HT") ? "HT" : "FT";
  return `${label}${p.gk || /\(GK\)/i.test(t) ? " 🧤" : ""}`;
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
  month = m; matchLimit = 5; data = await getMonth(m); photos = {}; nicks = {};
  data.days.forEach((d) => d.players.forEach((p) => {
    if (p.photo) photos[p.name] = p.photo;
    if (p.nick) nicks[p.name] = p.nick;
  }));
  render();
}

function ratings() {
  const { totalDays, minPlay, players } = computeMonth(data);
  const rated = players.filter((p) => p.eligible).sort(byRating);
  const unrated = players.filter((p) => !p.eligible).sort(byPlayed);

  const displayName = (p) => nicks[p.name] || p.nick || p.nickname || p.name;
  const nickLink = (p) => `<a class="pl" data-player="${esc(p.name)}">${esc(displayName(p))}</a>`;

  // Top 3 Attendance (sorted by days played, then rating)
  const topAttRank = new Map(
    [...rated]
      .sort((a, b) => b.played - a.played || b.rating - a.rating)
      .slice(0, 3)
      .map((p, idx) => [p.name, idx + 1])
  );

  const rows = rated.map((p, i) => {
    const isTopRated = i < 3;
    const attRank = topAttRank.get(p.name) || 0;
    const isTopAtt = attRank > 0;

    const rowClasses = [
      isTopRated ? `rt-top rt-top-${i + 1}` : "",
      isTopAtt ? `rt-att rt-att-${attRank}` : "",
      isTopRated && isTopAtt ? "rt-dual" : "",
    ].filter(Boolean).join(" ");

    const badges = [
      `<span class="rt-badge active" title="Active Member (Met Min Attendance)">✓ Active</span>`,
      isTopRated ? `<span class="rt-badge rate-${i + 1}" title="Top ${i + 1} Rated">★${i + 1}</span>` : "",
      isTopAtt ? `<span class="rt-badge att att-${attRank}" title="Attendance #${attRank}">🔥${attRank}</span>` : "",
    ].filter(Boolean).join("");


    const rankCell = isTopRated
      ? `<span class="rk-medal">${MEDALS[i]}</span>`
      : `<span class="rk-num">${i + 1}</span>`;

    return `<tr class="${rowClasses}">
      <td>${rankCell}</td>
      <td>
        <span class="pl-cell">
          ${avatar(p.name)}
          <span class="pl-info">
            ${nickLink(p)}
            ${badges ? `<span class="rt-badges">${badges}</span>` : ""}
          </span>
        </span>
      </td>
      <td class="${isTopAtt ? "att-hot" : ""}">${n(p.played)}</td>
      <td>${n(p.won)}</td>
      <td>${n(p.tie)}</td>
      <td>${n(p.lost)}</td>
      <td>${n(p.mom)}</td>
      <td>${p.performance.toFixed(2)}</td>
      <td>${p.attendance.toFixed(2)}</td>
      <td>${p.momScore.toFixed(2)}</td>
      <td class="rt-loss">−${p.failure.toFixed(2)}</td>
      <td><span class="rt-pill ${isTopRated ? `top-${i + 1}` : ""}">${p.rating.toFixed(2)}</span></td>
    </tr>`;
  }).join("");

  const podium = rated.slice(0, 3).map((p, i) => `
    <div class="card p${i + 1}">
      <div class="podium-medal">${MEDALS[i]}</div>
      <div class="podium-av">${avatar(p.name)}</div>
      <a class="pl podium-name" data-player="${esc(p.name)}">${esc(displayName(p))}</a>
      <b class="rating podium-score">${p.rating.toFixed(2)}</b>
    </div>`).join("");

  const unratedHtml = unrated.length
    ? `<details class="card"><summary>Other players (${unrated.length}) – Low Attendance</summary>
        <div class="unrated-search-wrap">
          <input type="search" id="unrated-search" placeholder="Search player…" aria-label="Search other players">
        </div>
        <div class="scroll"><table><thead><tr><th>#</th><th>Player</th><th>Played</th><th>Won</th><th>Draw</th><th>Lost</th><th>MOM</th></tr></thead>
        <tbody id="unrated-body">${unrated.map((p, i) => `<tr data-name="${esc(`${p.name} ${displayName(p)}`.toLowerCase())}"><td>${i + 1}</td><td><span class="pl-cell">${avatar(p.name)}${nickLink(p)}</span></td><td>${n(p.played)}</td><td>${n(p.won)}</td><td>${n(p.tie)}</td><td>${n(p.lost)}</td><td>${n(p.mom)}</td></tr>`).join("")}</tbody></table></div></details>`
    : "";

  return `<div class="podium">${podium}</div>
    <div class="card">
      <div class="fund-sec-head" style="margin-bottom:6px">
        <div>
          <h3 class="rating-title" style="margin:0;text-align:left">${esc(monthOnly(month))} Player Ratings</h3>
          <p class="muted rating-sub" style="margin:4px 0 0;text-align:left">Total Played: ${totalDays} Days · Min Attendance: ${n(minPlay)} Days</p>
        </div>
        <button class="btn-wa" data-share-ratings>📤 Share Image</button>
      </div>
      <div class="rating-legend">
        <span class="rt-badge active">✓ Active</span>
        <span class="rt-badge rate-1">★ Top 3 Rated</span>
        <span class="rt-badge att-1">🔥 Top 3 Attendance</span>
      </div>

      <div class="table-wrap ratings-wrap"><table class="rating-table">
        <thead><tr><th>#</th><th>Player</th><th>Played</th><th>Won</th><th>Draw</th><th>Lost</th><th>MOM</th><th>Perf /5</th><th>Att /3.5</th><th>MOM /1.5</th><th>Loss</th><th>Total /10</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
      <p class="muted" style="margin:12px 0 0;font-size:.82rem;text-align:center;line-height:1.5">
        Rating(Max 10) = 5(Performance) + 3.5(Attendance) + 1.5(MOM) − 1(Losses)<br>
        30% Attendance Required for Rating
      </p>
    </div>${unratedHtml}`;
}

async function drawRatingsTable() {
  const { totalDays, minPlay, players } = computeMonth(data);
  const rated = players.filter((p) => p.eligible).sort(byRating);

  const loadImg = (url) => new Promise((res) => {
    if (!url) return res(null);
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => res(img);
    img.onerror = () => res(null);
    img.src = url;
  });
  const imgEntries = await Promise.all(rated.map(async (p) => [p.name, await loadImg(photos[p.name])]));
  const imgMap = Object.fromEntries(imgEntries);

  const W = 1120, pad = 32;
  const headerH = 140, tblHeadH = 48, rowH = 54, footerH = 74;
  const H = headerH + tblHeadH + Math.max(rated.length, 1) * rowH + footerH;

  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const ctx = cv.getContext("2d");

  const rrect = (x, y, w, h, r) => {
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h);
  };

  // Background
  ctx.fillStyle = "#0f1720";
  ctx.fillRect(0, 0, W, H);

  // Top Banner
  const ban = ctx.createLinearGradient(0, 0, W, 0);
  ban.addColorStop(0, "#125826");
  ban.addColorStop(0.5, "#1f8a3b");
  ban.addColorStop(1, "#125826");
  ctx.fillStyle = ban;
  ctx.fillRect(0, 0, W, 114);
  ctx.fillStyle = "#f2b705";
  ctx.fillRect(0, 114, W, 5);

  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.font = "800 36px system-ui, sans-serif";
  ctx.fillText("MORNING BLASTERS", W / 2, 48);
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  ctx.font = "600 20px system-ui, sans-serif";
  ctx.fillText(`${monthName(month).toUpperCase()}  ·  PLAYER RATINGS  (${totalDays} DAYS · MIN ${n(minPlay)} DAYS)`, W / 2, 88);

  // Table Container
  const tblY = headerH;
  const tblH = tblHeadH + Math.max(rated.length, 1) * rowH;
  rrect(pad, tblY, W - pad * 2, tblH, 16);
  ctx.fillStyle = "#1a2430";
  ctx.fill();

  // Column X positions
  const cols = {
    rank: pad + 32, player: pad + 72, played: pad + 380, won: pad + 442, draw: pad + 504, lost: pad + 566,
    mom: pad + 630, perf: pad + 708, att: pad + 788, momS: pad + 868, loss: pad + 943, total: W - pad - 44,
  };

  // Table Header
  ctx.fillStyle = "#9aa7b2";
  ctx.font = "700 16px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("#", cols.rank, tblY + 30);
  ctx.textAlign = "left";
  ctx.fillText("PLAYER", cols.player, tblY + 30);
  ctx.textAlign = "center";
  ctx.fillText("P", cols.played, tblY + 30);
  ctx.fillText("W", cols.won, tblY + 30);
  ctx.fillText("D", cols.draw, tblY + 30);
  ctx.fillText("L", cols.lost, tblY + 30);
  ctx.fillText("MOM", cols.mom, tblY + 30);
  ctx.fillText("PERF", cols.perf, tblY + 30);
  ctx.fillText("ATT", cols.att, tblY + 30);
  ctx.fillText("MOM+", cols.momS, tblY + 30);
  ctx.fillText("LOSS", cols.loss, tblY + 30);
  ctx.fillText("TOTAL", cols.total, tblY + 30);

  if (!rated.length) {
    ctx.textAlign = "center";
    ctx.fillStyle = "#9aa7b2";
    ctx.font = "600 20px system-ui, sans-serif";
    ctx.fillText("No eligible rated players yet", W / 2, tblY + tblHeadH + 34);
  } else {
    rated.forEach((p, i) => {
      const y = tblY + tblHeadH + i * rowH;

      // Top 3 subtle highlight
      if (i < 3) {
        ctx.fillStyle = i === 0 ? "rgba(245, 184, 0, 0.12)" : "rgba(255, 255, 255, 0.04)";
        ctx.fillRect(pad + 6, y, W - pad * 2 - 12, rowH);
      }
      ctx.fillStyle = "rgba(255,255,255,0.07)";
      ctx.fillRect(pad + 14, y, W - pad * 2 - 28, 1);

      // Rank / Medal
      ctx.textAlign = "center";
      ctx.fillStyle = "#e8eef3";
      ctx.font = i < 3 ? "21px system-ui, sans-serif" : "700 17px system-ui, sans-serif";
      ctx.fillText(i < 3 ? MEDALS[i] : `${i + 1}`, cols.rank, y + 34);

      // Avatar
      const ax = cols.player + 18, ay = y + rowH / 2, ar = 24;
      const img = imgMap[p.name];
      ctx.save();
      ctx.beginPath();
      ctx.arc(ax, ay, ar, 0, Math.PI * 2);
      ctx.clip();
      if (img) {
        const s = Math.min(img.width, img.height);
        ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, ax - ar, ay - ar, ar * 2, ar * 2);
      } else {
        ctx.fillStyle = "#334155";
        ctx.fillRect(ax - ar, ay - ar, ar * 2, ar * 2);
        ctx.fillStyle = "#e8eef3";
        ctx.font = "700 13px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const ini = p.name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();
        ctx.fillText(ini, ax, ay + 1);
        ctx.textBaseline = "alphabetic";
      }
      ctx.restore();

      // Player Name (auto-truncated)
      ctx.textAlign = "left";
      ctx.fillStyle = "#e8eef3";
      ctx.font = "600 18px system-ui, sans-serif";
      const nameX = cols.player + 46;
      const maxW = cols.played - nameX - 24;
      let label = p.name;
      while (ctx.measureText(label).width > maxW && label.length > 1) label = label.slice(0, -1);
      if (label !== p.name) label += "…";
      ctx.fillText(label, nameX, y + 34);

      // Stats
      ctx.textAlign = "center";
      ctx.font = "500 17px system-ui, sans-serif";
      ctx.fillStyle = "#cbd5e1";
      ctx.fillText(n(p.played), cols.played, y + 34);
      ctx.fillText(n(p.won), cols.won, y + 34);
      ctx.fillText(n(p.tie), cols.draw, y + 34);
      ctx.fillText(n(p.lost), cols.lost, y + 34);
      ctx.fillText(n(p.mom), cols.mom, y + 34);

      ctx.fillStyle = "#9aa7b2";
      ctx.fillText(p.performance.toFixed(2), cols.perf, y + 34);
      ctx.fillText(p.attendance.toFixed(2), cols.att, y + 34);
      ctx.fillText(p.momScore.toFixed(2), cols.momS, y + 34);
      ctx.fillStyle = "#f87171";
      ctx.fillText(`−${p.failure.toFixed(2)}`, cols.loss, y + 34);

      // Total Rating
      ctx.fillStyle = "#34d399";
      ctx.font = "800 19px system-ui, sans-serif";
      ctx.fillText(p.rating.toFixed(2), cols.total, y + 34);
    });
  }

  // Footer with formula note (two lines)
  const line1 = "Rating(Max 10) = 5(Performance) + 3.5(Attendance) + 1.5(MOM) − 1(Losses)";
  const line2Main = "30% Attendance Required  ·  ";
  const line2Brand = "ACM Sports Academy";
  const y1 = H - 44;
  const y2 = H - 20;

  ctx.save();
  ctx.textAlign = "center";
  ctx.fillStyle = "#9aa7b2";
  ctx.font = "500 16px system-ui, sans-serif";
  ctx.fillText(line1, W / 2, y1);

  ctx.textAlign = "left";
  ctx.font = "500 16px system-ui, sans-serif";
  const mainW = ctx.measureText(line2Main).width;

  ctx.font = "500 14px system-ui, sans-serif";
  const brandW = ctx.measureText(line2Brand).width;

  let lx = W / 2 - (mainW + brandW) / 2;

  ctx.fillStyle = "#9aa7b2";
  ctx.font = "500 16px system-ui, sans-serif";
  ctx.fillText(line2Main, lx, y2);
  lx += mainW;

  ctx.fillStyle = "#6b7885";
  ctx.font = "500 14px system-ui, sans-serif";
  ctx.fillText(line2Brand, lx, y2);
  ctx.restore();

  return cv;
}

function topThree(list, keyFn, maxPlayers = 10) {
  // Group players into rank buckets (up to 3 ranks)
  const groups = [];
  let lastKey = null;
  for (const p of list) {
    const k = keyFn(p);
    if (k !== lastKey) {
      if (groups.length === 3) break;
      groups.push({ rank: groups.length + 1, players: [] });
      lastKey = k;
    }
    groups[groups.length - 1].players.push(p);
  }

  // Always include 1st position; include 2nd/3rd only if total stays <= maxPlayers
  const out = [];
  for (const g of groups) {
    if (g.rank > 1 && out.length + g.players.length > maxPlayers) break;
    for (const p of g.players) out.push({ p, rank: g.rank });
  }
  return out;
}


function getLeaderCats() {
  const { players } = computeMonth(data);
  return [
    {
      icon: "⭐", title: "Most Rated", sub: `Best Rated · Football Boot Winner`, accent: "#f59e0b",
      list: players.filter((p) => p.eligible).sort(byRating),
      key: (p) => p.rating.toFixed(2),
      val: (p) => p.rating.toFixed(2),
    },
    {
      icon: "🏃", title: "Most Played", sub: "Gifts for Top 3 Attendance", accent: "#10b981",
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
    {
      icon: "📈", title: "Best Win Rate", sub: `Most consistent winners`, accent: "#8b5cf6",
      list: players.filter((p) => p.eligible).sort((a, b) => b.won / b.played - a.won / a.played || b.played - a.played),
      key: (p) => Math.round((p.won / p.played) * 100),
      val: (p) => `${Math.round((p.won / p.played) * 100)}%`,
    },
  ];
}

function leaders() {
  const cats = getLeaderCats();

  const header = `
    <div class="fund-sec-head" style="margin:4px 2px 12px">
      <div>
        <h3 style="margin:0">${esc(monthOnly(month))} Top Players</h3>
        <span class="muted" style="font-size:.82rem">Top 3 across all 4 categories</span>
      </div>
      <button class="btn-wa" data-share-leaders>📤 Share Image</button>
    </div>`;

  const grid = `<div class="leaders-grid">${cats.map((c) => {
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

  return header + grid;
}

async function drawLeadersCollage() {
  const cats = getLeaderCats().map((c) => ({ ...c, top: topThree(c.list, c.key) }));

  // Preload unique player photos safely so canvas never taints
  const loadImg = (url) => new Promise((res) => {
    if (!url) return res(null);
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => res(img);
    img.onerror = () => res(null);
    img.src = url;
  });
  const names = [...new Set(cats.flatMap((c) => c.top.map((t) => t.p.name)))];
  const imgEntries = await Promise.all(names.map(async (nm) => [nm, await loadImg(photos[nm])]));
  const imgMap = Object.fromEntries(imgEntries);

  // Layout dimensions
  const W = 1080, pad = 36, gap = 24;
  const cardW = (W - pad * 2 - gap) / 2;
  const headerH = 148, footerH = 64;
  const cardHeadH = 82, rowH = 76, rowGap = 10, cardPadB = 18;
  const cardH = (c) => cardHeadH + Math.max(c.top.length, 1) * (rowH + rowGap) + cardPadB;

  const row1H = Math.max(cardH(cats[0]), cardH(cats[1]));
  const row2H = Math.max(cardH(cats[2]), cardH(cats[3]));
  const H = headerH + row1H + gap + row2H + footerH;

  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const ctx = cv.getContext("2d");

  const rrect = (x, y, w, h, r) => {
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h);
  };

  // Background
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#0d151d");
  bg.addColorStop(1, "#162330");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Top banner
  const ban = ctx.createLinearGradient(0, 0, W, 0);
  ban.addColorStop(0, "#125826");
  ban.addColorStop(0.5, "#1f8a3b");
  ban.addColorStop(1, "#125826");
  ctx.fillStyle = ban;
  ctx.fillRect(0, 0, W, 118);
  ctx.fillStyle = "#f2b705";
  ctx.fillRect(0, 118, W, 5);

  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.font = "800 40px system-ui, sans-serif";
  ctx.fillText("MORNING BLASTERS", W / 2, 56);
  ctx.fillStyle = "rgba(255,255,255,0.9)";
  ctx.font = "600 22px system-ui, sans-serif";
  ctx.fillText(`${monthName(month)}  ·  TOP PLAYERS`, W / 2, 94);

  const ringColors = ["#f5b800", "#9ca3af", "#cd7f32"];

  // Draw 2x2 cards
  cats.forEach((c, idx) => {
    const col = idx % 2, row = Math.floor(idx / 2);
    const x = pad + col * (cardW + gap);
    const y = headerH + (row === 0 ? 0 : row1H + gap);
    const h = row === 0 ? row1H : row2H;

    // Card body
    ctx.save();
    rrect(x, y, cardW, h, 18);
    ctx.fillStyle = "#1a2430";
    ctx.fill();
    ctx.clip();

    // Top accent bar & subtle header tint
    ctx.fillStyle = c.accent;
    ctx.fillRect(x, y, cardW, 6);
    ctx.fillStyle = c.accent + "1f";
    ctx.fillRect(x, y + 6, cardW, cardHeadH - 6);

    // Card header text
    ctx.textAlign = "left";
    ctx.font = "700 28px system-ui, sans-serif";
    ctx.fillStyle = "#ffffff";
    ctx.fillText(c.icon, x + 20, y + 52);
    ctx.font = "800 23px system-ui, sans-serif";
    ctx.fillText(c.title, x + 62, y + 44);
    ctx.font = "500 16px system-ui, sans-serif";
    ctx.fillStyle = "#9aa7b2";
    ctx.fillText(c.sub, x + 62, y + 68);

    // Divider
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    ctx.fillRect(x, y + cardHeadH, cardW, 1);

    // Rows
    if (!c.top.length) {
      ctx.fillStyle = "#9aa7b2";
      ctx.font = "500 18px system-ui, sans-serif";
      ctx.fillText("No data yet", x + 22, y + cardHeadH + 42);
    } else {
      c.top.forEach(({ p, rank }, i) => {
        const ry = y + cardHeadH + 14 + i * (rowH + rowGap);
        const rx = x + 14, rw = cardW - 28;

        // Row pill
        rrect(rx, ry, rw, rowH, 12);
        ctx.fillStyle = rank === 1 ? "rgba(255, 208, 0, 0.14)" : "rgba(255, 255, 255, 0.05)";
        ctx.fill();
        if (rank === 1) {
          ctx.strokeStyle = "rgba(255, 208, 0, 0.4)";
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }

        // Medal
        ctx.textAlign = "center";
        ctx.font = "24px system-ui, sans-serif";
        ctx.fillStyle = "#ffffff";
        ctx.fillText(MEDALS[rank - 1], rx + 26, ry + 46);

        // Avatar
        const ax = rx + 78, ay = ry + rowH / 2, ar = 35;
        const img = imgMap[p.name];
        ctx.save();
        ctx.beginPath();
        ctx.arc(ax, ay, ar, 0, Math.PI * 2);
        ctx.clip();
        if (img) {
          const s = Math.min(img.width, img.height);
          ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, ax - ar, ay - ar, ar * 2, ar * 2);
        } else {
          ctx.fillStyle = "#334155";
          ctx.fillRect(ax - ar, ay - ar, ar * 2, ar * 2);
          ctx.fillStyle = "#e8eef3";
          ctx.font = "700 16px system-ui, sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          const ini = p.name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();
          ctx.fillText(ini, ax, ay + 1);
          ctx.textBaseline = "alphabetic";
        }
        ctx.restore();

        // Avatar ring
        ctx.beginPath();
        ctx.arc(ax, ay, ar, 0, Math.PI * 2);
        ctx.strokeStyle = ringColors[rank - 1] || "#64748b";
        ctx.lineWidth = 2.5;
        ctx.stroke();

        // Value pill
        const valText = c.val(p);
        ctx.font = "800 17px system-ui, sans-serif";
        const vw = Math.max(ctx.measureText(valText).width + 22, 68);
        const vx = rx + rw - vw - 12, vy = ry + 21, vh = 34;
        rrect(vx, vy, vw, vh, 999);
        ctx.fillStyle = c.accent + "30";
        ctx.fill();
        ctx.textAlign = "center";
        ctx.fillStyle = "#ffffff";
        ctx.fillText(valText, vx + vw / 2, vy + 23);

        // Player name
        ctx.textAlign = "left";
        ctx.font = "600 19px system-ui, sans-serif";
        ctx.fillStyle = "#e8eef3";
        const maxNameW = vx - (rx + 116) - 10;
        let label = p.name;
        while (ctx.measureText(label).width > maxNameW && label.length > 1) {
          label = label.slice(0, -1);
        }
        if (label !== p.name) label += "…";
        ctx.fillText(label, rx + 116, ry + 44);
      });
    }
    ctx.restore();

    // Card outer border
    rrect(x, y, cardW, h, 18);
    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
  });

  // Footer
  const lLine = "Daily 6-a-side  ·  ";
  const lBrand = "ACM Sports Academy";
  const ly = H - 24;

  ctx.save();
  ctx.textAlign = "left";
  ctx.font = "500 17px system-ui, sans-serif";
  const lMainW = ctx.measureText(lLine).width;

  ctx.font = "500 15px system-ui, sans-serif";
  const lBrandW = ctx.measureText(lBrand).width;

  let lx = W / 2 - (lMainW + lBrandW) / 2;

  ctx.fillStyle = "#9aa7b2";
  ctx.font = "500 17px system-ui, sans-serif";
  ctx.fillText(lLine, lx, ly);
  lx += lMainW;

  ctx.fillStyle = "#6b7885";
  ctx.font = "500 15px system-ui, sans-serif";
  ctx.fillText(lBrand, lx, ly);
  ctx.restore();

  return cv;
}

const formatTeamScore = (score, pen, showPen) =>
  showPen && pen != null ? `${score} (${pen})` : `${score}`;

function matchCardHtml(d) {
  const moms = d.players.filter((p) => p.mom);
  const momHtml = moms.length
    ? `<div class="mc-mom"><span>★ MOM:</span> ${moms.map((p) => `<b>${esc(nickOf(p))}</b>`).join(" · ")}</div>`
    : `<div class="mc-mom muted">No MOM recorded</div>`;

  const showPen = Boolean(d.hasShootout && d.blue === d.red && d.bluePen != null && d.redPen != null);
  const penHtml = showPen
    ? `<div class="mc-pen" style="text-align:center;margin-top:6px;font-size:.82rem;font-weight:700;opacity:.9">
        Penalty Shootout: <span class="blue">Blue ${d.bluePen}</span> – <span class="red">Red ${d.redPen}</span>
      </div>`
    : "";

  return `<article class="card match-card" data-match="${d.date}" role="button" tabindex="0">
    <div class="mc-top"><span class="mc-date">${dayName(d.date)}</span><span class="mc-hint">View lineup ↗</span></div>
    <div class="mc-score">
      <div class="mc-team mc-blue"><span>BLUE</span><b>${d.blue}</b></div>
      <div class="mc-vs">${showPen ? "FT · PEN" : "FT"}</div>
      <div class="mc-team mc-red"><b>${d.red}</b><span>RED</span></div>
    </div>
    ${penHtml}
    ${momHtml}
  </article>`;
}

function buildH2HCard(days, label) {
  let blueW = 0, redW = 0, draws = 0;
  const byYear = new Map();

  days.forEach((d) => {
    const b = Number(d.blue ?? d.blue_score ?? 0);
    const r = Number(d.red ?? d.red_score ?? 0);
    const yr = (d.date || "").slice(0, 4) || "Other";

    if (!byYear.has(yr)) byYear.set(yr, { blueW: 0, redW: 0, draws: 0, total: 0 });
    const y = byYear.get(yr);
    y.total++;

    if (b > r) { blueW++; y.blueW++; }
    else if (r > b) { redW++; y.redW++; }
    else { draws++; y.draws++; }
  });

  const total = blueW + redW + draws;
  const bPct = total ? (blueW / total) * 100 : 50;
  const rPct = total ? (redW / total) * 100 : 50;

  // Show year-by-year table when viewing All-Time (and more than 1 year exists)
  const yearlyRows =
    month === "ALL" && byYear.size > 1
      ? `<div class="h2h-years">
          <table>
            <thead>
              <tr><th>Year</th><th class="blue">Blue W</th><th>Draw</th><th class="red">Red W</th><th>Total</th></tr>
            </thead>
            <tbody>
              ${[...byYear.entries()]
        .sort((a, b) => b[0].localeCompare(a[0]))
        .map(([yr, s]) => `
                  <tr>
                    <td><b>${esc(yr)}</b></td>
                    <td class="blue"><b>${s.blueW}</b></td>
                    <td class="muted">${s.draws}</td>
                    <td class="red"><b>${s.redW}</b></td>
                    <td>${s.total}</td>
                  </tr>`).join("")}
            </tbody>
          </table>
        </div>`
      : "";

  return `
    <div class="card h2h-card">
      <div class="h2h-title">${esc(label)} · Head-to-Head (${total} Matches)</div>
      <div class="h2h-nums">
        <div class="h2h-side blue">
          <span>BLUE TEAM</span>
          <b>${blueW}</b>
          <small>${blueW}W · ${draws}D · ${redW}L</small>
        </div>
        <div class="h2h-mid">
          <div>${draws}</div>
          <small>DRAWS</small>
        </div>
        <div class="h2h-side red">
          <span>RED TEAM</span>
          <b>${redW}</b>
          <small>${redW}W · ${draws}D · ${blueW}L</small>
        </div>
      </div>
      <div class="h2h-bar">
        <div class="h2h-fill-b" style="width:${bPct}%"></div>
        <div class="h2h-fill-r" style="width:${rPct}%"></div>
      </div>
      ${yearlyRows}
    </div>`;
}


function matches() {
  let blueWins = 0, redWins = 0, draws = 0;
  const byYear = new Map();

  for (const d of data.days) {
    const yr = (d.date || "").slice(0, 4) || "Other";
    if (!byYear.has(yr)) byYear.set(yr, { blueWins: 0, redWins: 0, draws: 0, total: 0 });
    const y = byYear.get(yr);
    y.total++;

    if (d.blue > d.red) {
      blueWins++; y.blueWins++;
    } else if (d.red > d.blue) {
      redWins++; y.redWins++;
    } else if (d.hasShootout && d.bluePen != null && d.redPen != null && d.bluePen !== d.redPen) {
      if (d.bluePen > d.redPen) { blueWins++; y.blueWins++; }
      else { redWins++; y.redWins++; }
    } else {
      draws++; y.draws++;
    }
  }

  const total = data.days.length || 1;
  const bluePct = Math.round((blueWins / total) * 100);
  const redPct = Math.round((redWins / total) * 100);

  const yearlyRows =
    month === "ALL" && byYear.size > 1
      ? `<div class="h2h-years">
          <table>
            <thead>
              <tr><th>Year</th><th class="blue">Blue W</th><th>Draw</th><th class="red">Red W</th><th>Total</th></tr>
            </thead>
            <tbody>
              ${[...byYear.entries()]
        .sort((a, b) => b[0].localeCompare(a[0]))
        .map(([yr, s]) => `
                  <tr>
                    <td><b>${esc(yr)}</b></td>
                    <td class="blue"><b>${s.blueWins}</b></td>
                    <td class="muted">${s.draws}</td>
                    <td class="red"><b>${s.redWins}</b></td>
                    <td>${s.total}</td>
                  </tr>`).join("")}
            </tbody>
          </table>
        </div>`
      : "";

  const summary = `
    <h3 class="sec-head">${esc(periodLabel(month))} Head-to-Head</h3>
    <div class="card h2h-card">
      <div class="h2h-nums">
        <div class="h2h-side blue">
          <span>BLUE WINS</span>
          <b>${blueWins}</b>
          <small>${blueWins}W · ${draws}D · ${redWins}L</small>
        </div>
        <div class="h2h-mid">
          <span>${draws ? `${draws} DRAW${draws > 1 ? "S" : ""}` : `${data.days.length} MATCHES`}</span>
        </div>
        <div class="h2h-side red">
          <span>RED WINS</span>
          <b>${redWins}</b>
          <small>${redWins}W · ${draws}D · ${blueWins}L</small>
        </div>
      </div>
      <div class="h2h-bar">
        <div class="h2h-fill-b" style="width:${bluePct}%"></div>
        <div class="h2h-fill-r" style="width:${redPct}%"></div>
      </div>
      ${yearlyRows}
    </div>
    <br/>`;

  // Always sort newest-first (works for single month, full year, and All-Time)
  const allDays = [...data.days].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const visible = allDays.slice(0, matchLimit);
  const remaining = allDays.length - visible.length;

  const cards = visible.map(matchCardHtml).join("");
  const moreBtn = remaining > 0
    ? `<div style="text-align:center;margin-top:8px">
        <button class="btn alt" data-more-matches>Load more matches (${remaining} left)</button>
      </div>`
    : "";

  return `${summary}<h3 class="sec-head">Match Results</h3><div class="matches-list">${cards || `<div class="card muted">No matches yet.</div>`}</div>${moreBtn}`;
}


let galPhotos = [];
const GAL_INIT_LIMIT = 8;
const GAL_STEP_LIMIT = 8;
const GAL_CAROUSEL_MAX = 10;
let galShown = GAL_INIT_LIMIT;
let galFilter = "ALL";

const galTileHtml = (p, idx) => {
  const cap = esc(p.caption || "");
  const alb = esc((p.album || "General").trim() || "General");
  return `<figure class="gal-tile" data-gal-idx="${idx}" role="button" tabindex="0">
    <div class="gal-tile-img">
      <img src="${esc(p.photo_url)}" alt="${cap || alb}" loading="lazy" decoding="async" onload="this.classList.add('is-loaded')">
      <span class="gal-zoom-dot" aria-hidden="true">⤢</span>
    </div>
    ${cap ? `<figcaption>${cap}</figcaption>` : ""}
  </figure>`;
};

function renderGalleryContent() {
  // Group photos by album while keeping original global index for the lightbox
  const albumMap = new Map();
  galPhotos.forEach((p, idx) => {
    const key = (p.album || "General").trim() || "General";
    if (!albumMap.has(key)) albumMap.set(key, []);
    albumMap.get(key).push({ p, idx });
  });

  const albumNames = [...albumMap.keys()];
  if (galFilter !== "ALL" && !albumMap.has(galFilter)) galFilter = "ALL";

  // 1. Scrollable Album Filter Pills
  const pillsHtml = `
    <div class="gal-pills" role="tablist" aria-label="Filter by album">
      <button type="button" class="gal-pill ${galFilter === "ALL" ? "on" : ""}" data-album-filter="ALL">
        ✨ All <span class="gal-pill-cnt">${galPhotos.length}</span>
      </button>
      ${albumNames.map((name) => `
        <button type="button" class="gal-pill ${galFilter === name ? "on" : ""}" data-album-filter="${esc(name)}">
          ${esc(name)} <span class="gal-pill-cnt">${albumMap.get(name).length}</span>
        </button>`).join("")}
    </div>`;

  // 2. Fluid Album Carousels (shown in "All" view)
  const carouselsHtml = galFilter === "ALL"
    ? [...albumMap.entries()].map(([albumName, entries], aIdx) => {
      const visible = entries.slice(0, GAL_CAROUSEL_MAX);
      const hasMore = entries.length > GAL_CAROUSEL_MAX;
      return `
          <section class="gal-album-sec">
            <div class="gal-album-head">
              <div class="gal-album-title">
                <h3>${esc(albumName)}</h3>
                <span class="gal-count-pill">${entries.length}</span>
              </div>
              <div class="gal-album-ctrl">
                <button type="button" class="gal-view-all" data-album-filter="${esc(albumName)}">View all ›</button>
                <button type="button" class="gal-car-btn" data-car-scroll="-1" data-car-id="car-${aIdx}" aria-label="Scroll left">‹</button>
                <button type="button" class="gal-car-btn" data-car-scroll="1" data-car-id="car-${aIdx}" aria-label="Scroll right">›</button>
              </div>
            </div>
            <div class="gal-carousel" id="car-${aIdx}">
              ${visible.map(({ p, idx }) => {
        const cap = esc(p.caption || albumName);
        const dt = p.created_at ? dayName(p.created_at) : "";
        return `<button type="button" class="gal-car-slide" data-gal-idx="${idx}">
                  <img src="${esc(p.photo_url)}" alt="${cap}" loading="lazy" decoding="async">
                  <span class="gal-zoom-dot" aria-hidden="true">⤢</span>
                  <div class="gal-slide-cap">
                    <span>${cap}</span>
                    ${dt ? `<small>${dt}</small>` : ""}
                  </div>
                </button>`;
      }).join("")}
              ${hasMore ? `
                <button type="button" class="gal-car-slide gal-more-slide" data-album-filter="${esc(albumName)}">
                  <b>+${entries.length - GAL_CAROUSEL_MAX}</b>
                  <span>See full album</span>
                </button>` : ""}
            </div>
          </section>`;
    }).join("")
    : "";

  // 3. Masonry Grid (All Moments or Selected Album) with Reveal More
  const activeEntries = galFilter === "ALL"
    ? galPhotos.map((p, idx) => ({ p, idx }))
    : albumMap.get(galFilter) || [];

  const initialSlice = activeEntries.slice(0, galShown);
  const remaining = activeEntries.length - initialSlice.length;

  const gridHead = galFilter === "ALL"
    ? "All Moments"
    : `${esc(galFilter)} (${activeEntries.length})`;

  const masonryHtml = `
    <div class="gal-grid-head">
      <h3 class="sec-head" style="margin:0">${gridHead}</h3>
      ${galFilter !== "ALL" ? `<button type="button" class="gal-view-all" data-album-filter="ALL">← Back to all albums</button>` : ""}
    </div>
    <div class="gal-masonry" id="gal-masonry">
      ${initialSlice.map(({ p, idx }) => galTileHtml(p, idx)).join("")}
    </div>
    ${remaining > 0 ? `
      <div style="text-align:center;margin-top:14px">
        <button type="button" class="btn alt" data-more-photos>
          Reveal more pictures (${Math.min(GAL_STEP_LIMIT, remaining)} of ${remaining} left)
        </button>
      </div>` : ""}`;

  return `<div class="gal-root" id="gal-root">${pillsHtml}${carouselsHtml}${masonryHtml}</div>`;
}

async function gallery() {
  try {
    galPhotos = await getGallery();
  } catch (e) {
    return `<div class="card muted">Could not load gallery: ${esc(e.message)}</div>`;
  }
  if (!galPhotos.length) return `<div class="card muted">No photos yet.</div>`;

  galShown = GAL_INIT_LIMIT;
  galFilter = "ALL";
  return renderGalleryContent();
}


function openGalleryModal(startIdx) {
  if (!galPhotos.length) return;
  let cur = (startIdx + galPhotos.length) % galPhotos.length;
  let dlg = $("#gal-dlg");
  if (!dlg) {
    dlg = document.createElement("dialog");
    dlg.id = "gal-dlg";
    dlg.className = "gal-modal";
    document.body.appendChild(dlg);
  }

  let scale = 1, tx = 0, ty = 0;

  const paint = () => {
    scale = 1; tx = 0; ty = 0;
    const item = galPhotos[cur];
    const dateStr = item.created_at ? dayName(item.created_at) : "";
    const albumTag = item.album ? `<span class="gal-lb-album">${esc(item.album)}</span>` : "";

    dlg.innerHTML = `
      <div class="gal-lb">
        <div class="gal-lb-top">
          <div class="gal-zoom-bar">
            <button type="button" id="gal-zout" aria-label="Zoom out">−</button>
            <span id="gal-zlvl">100%</span>
            <button type="button" id="gal-zin" aria-label="Zoom in">+</button>
            <button type="button" id="gal-zrst" aria-label="Reset zoom">Reset</button>
          </div>
          <button type="button" class="gal-lb-close" id="gal-x" aria-label="Close">✕</button>
        </div>
        <div class="gal-lb-stage" id="gal-stage">
          ${galPhotos.length > 1 ? `<button type="button" class="gal-lb-nav prev" id="gal-prev" aria-label="Previous">‹</button>` : ""}
          <img id="gal-img" src="${esc(item.photo_url)}" alt="${esc(item.caption || "")}" draggable="false">
          ${galPhotos.length > 1 ? `<button type="button" class="gal-lb-nav next" id="gal-next" aria-label="Next">›</button>` : ""}
        </div>
        <div class="gal-lb-foot">
          <div>
            ${albumTag}
            <b>${esc(item.caption || "Morning Blasters")}</b>
            ${dateStr ? `<small class="muted"> · ${dateStr}</small>` : ""}
          </div>
          <span class="muted">${cur + 1} / ${galPhotos.length}</span>
        </div>
      </div>`;

    const imgEl = dlg.querySelector("#gal-img");
    const lvlEl = dlg.querySelector("#gal-zlvl");

    const applyZoom = () => {
      if (scale <= 1) { scale = 1; tx = 0; ty = 0; }
      imgEl.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
      imgEl.style.cursor = scale > 1 ? "grab" : "zoom-in";
      lvlEl.textContent = `${Math.round(scale * 100)}%`;
    };

    const setZoom = (next) => {
      scale = Math.max(1, Math.min(4, Number(next.toFixed(2))));
      applyZoom();
    };

    dlg.querySelector("#gal-zin").onclick = () => setZoom(scale + 0.5);
    dlg.querySelector("#gal-zout").onclick = () => setZoom(scale - 0.5);
    dlg.querySelector("#gal-zrst").onclick = () => setZoom(1);

    // Double-click / double-tap toggle zoom
    imgEl.ondblclick = () => setZoom(scale > 1 ? 1 : 2.2);

    // Mouse wheel zoom
    dlg.querySelector("#gal-stage").onwheel = (e) => {
      e.preventDefault();
      setZoom(scale + (e.deltaY < 0 ? 0.25 : -0.25));
    };

    // Drag to pan when zoomed in
    let dragging = false, sx = 0, sy = 0;
    imgEl.onpointerdown = (e) => {
      if (scale <= 1) return;
      dragging = true; sx = e.clientX - tx; sy = e.clientY - ty;
      imgEl.setPointerCapture(e.pointerId);
      imgEl.style.cursor = "grabbing";
    };
    imgEl.onpointermove = (e) => {
      if (!dragging) return;
      tx = e.clientX - sx;
      ty = e.clientY - sy;
      applyZoom();
    };
    imgEl.onpointerup = imgEl.onpointercancel = () => {
      dragging = false;
      if (scale > 1) imgEl.style.cursor = "grab";
    };

    dlg.querySelector("#gal-x").onclick = () => dlg.close();
    const prev = dlg.querySelector("#gal-prev"), next = dlg.querySelector("#gal-next");
    if (prev) prev.onclick = () => { cur = (cur - 1 + galPhotos.length) % galPhotos.length; paint(); };
    if (next) next.onclick = () => { cur = (cur + 1) % galPhotos.length; paint(); };
    applyZoom();
  };

  paint();
  if (!dlg.open) dlg.showModal();
  dlg.onclick = (e) => { if (e.target === dlg) dlg.close(); };
}


const FT_FEE = 50, HT_FEE = 30;

function calcDailyFund(daily, selectedDate) {
  const idx = daily.findIndex((d) => d.date === selectedDate);
  const cur = idx >= 0 ? daily[idx] : daily[0];
  if (!cur) return null;
  const { ft, ht, free } = cur.counts ?? { ft: 0, ht: 0, free: 0 };
  const collection = ft * FT_FEE + ht * HT_FEE;
  const surplus = collection - GROUND_FEE;
  const prevRow = daily[idx + 1];
  const prevBalance = prevRow ? prevRow.actual : cur.actual - surplus - cur.income + cur.expenses;
  const inHand = cur.actual - cur.pending;
  return { cur, ft, ht, free, collection, surplus, prevBalance, inHand };
}

async function fund() {
  let f;
  try { f = await getFund(); }
  catch (e) { return `<div class="card muted">Could not load fund details: ${esc(e.message)}</div>`; }
  if (!f || (!f.items.length && !f.daily?.length)) return `<div class="card muted">No fund details yet.</div>`;
  fundCache = f;

  const allDaily = f.daily ?? [];
  const monthDaily = allDaily.filter((d) => d.date.startsWith(month));
  const daily = monthDaily.length ? monthDaily : allDaily;
  if (!fundDate || !daily.some((d) => d.date === fundDate)) fundDate = daily[0]?.date ?? "";
  const info = calcDailyFund(daily, fundDate);
  const activeDate = info?.cur?.date ?? fundDate ?? "";
  const selDateLabel = activeDate ? dayName(activeDate) : "";
  const isLatestDate = !activeDate || activeDate === (daily[0]?.date ?? activeDate);

  if (!fundHistCache && c) {
    let payments = [];
    let matchRows = [];
    if (!fundHistCache && c) {
      try {
        const [payRes, matchRes] = await Promise.all([
          c.from("fund_payments").select("player_id,amount,paid_date"),
          c.from("match_players").select("player_id,time,is_gk,position,matches(date)"),
        ]);
        payments = payRes.data ?? [];
        matchRows = matchRes.data ?? [];
      } catch {
        payments = [];
        matchRows = [];
      }
      fundHistCache = { payments, matchRows };
    }
  }

  const feeForRow = (r) => {
    if (!r.time || r.time === "PART") return 0;
    if (/GK\s*\+\s*HT/i.test(r.time)) return FEES.HT ?? 30;
    if (r.is_gk || r.position === "GK" || /\(GK\)/i.test(r.time)) return 0;
    if (/^HT/i.test(r.time)) return FEES.HT ?? 30;
    return FEES[r.time] ?? 0;
  };

  const itemsForDate = f.items.map((x) => {
    const pid = x.player_id ?? x.id;
    let bal = Number(x.balance ?? 0);

    if (activeDate && !isLatestDate && fundHistCache) {
      for (const p of fundHistCache.payments) {
        if (p.player_id === pid && p.paid_date && p.paid_date > activeDate) {
          bal -= Number(p.amount ?? 0);
        }
      }

      const afterMatchFees = {};
      for (const mr of fundHistCache.matchRows) {
        const mDate = mr.matches?.date;
        if (mr.player_id === pid && mDate && mDate > activeDate) {
          afterMatchFees[mDate] = (afterMatchFees[mDate] ?? 0) + feeForRow(mr);
        }
      }
      for (const mDate of Object.keys(afterMatchFees)) {
        bal += Math.min(afterMatchFees[mDate], FEES.FT);
      }
    }

    return {
      ...x,
      balance: Number(bal.toFixed(2)),
      warning_level: isLatestDate ? (x.warning_level ?? 0) : 0,
    };
  });

  const byWarnAndAmt = (a, b) =>
    (b.warning_level ?? 0) - (a.warning_level ?? 0) || a.balance - b.balance;

  const pending = itemsForDate.filter((x) => x.balance < 0).sort(byWarnAndAmt);
  const extra = itemsForDate.filter((x) => x.balance > 0).sort((x, y) => y.balance - x.balance);
  f.items.forEach((x) => x.photo && !photos[x.name] && (photos[x.name] = x.photo));

  const rs = (v) => (v < 0 ? "−₹" : "₹") + Math.abs(v).toLocaleString("en-IN");
  const absRs = (v) => "₹" + Math.abs(v).toLocaleString("en-IN");
  const sum = (l) => Math.abs(l.reduce((t, x) => t + x.balance, 0));

  const dateBarHtml = daily.length ? `
    <div class="card fund-date-row" style="margin-bottom:12px">
      <label class="muted" for="fdate">Date:</label>
      <select id="fdate">${daily.map((d) => `<option value="${d.date}" ${d.date === activeDate ? "selected" : ""}>${dayName(d.date)}</option>`).join("")}</select>
    </div>` : "";

  const overallHtml = info ? `
    <section class="card fund-overall">
      <div class="fund-sec-head">
        <div>
          <h3>Overall Balance on ${esc(selDateLabel)}</h3>
          <small class="muted">Committee Fund Details</small>
        </div>
        <button class="btn-wa" data-share-fund="overall">📤 Share Image</button>
      </div>

      <div class="fund-grid">
        <div class="fund-box">
          <span>💵 Cash in Hand</span>
          <b class="${info.inHand < 0 ? "red" : "green"}">${rs(info.inHand)}</b>
          <small class="muted">Committee cash available</small>
        </div>
        <div class="fund-box">
          <span>⏳ Pending Fund</span>
          <b class="red">${absRs(info.cur.pending)}</b>
          <small class="muted">To collect from players</small>
        </div>
        <div class="fund-box main">
          <span>🏦 Actual Committee Balance (Cash + Pending)</span>
          <b class="${info.cur.actual < 0 ? "red" : "green"}">${rs(info.cur.actual)}</b>
        </div>
      </div>

      <div class="fund-calc">
        <div class="fund-calc-title">DAILY CALCULATION</div>
        <div class="fc-row"><span>Previous Committee Balance</span><b>${rs(info.prevBalance)}</b></div>
        <div class="fc-row">
          <span>Daily Collection <small class="muted">(${info.ft} FT×₹50 + ${info.ht} HT×₹30${info.free ? ` · ${info.free} Free` : ""})</small></span>
          <b class="green">+${absRs(info.collection)}</b>
        </div>
        <div class="fc-row"><span>Ground Fee</span><b class="red">−${absRs(GROUND_FEE)}</b></div>
        <div class="fc-row fc-sub"><span>Daily Balance</span><b class="${info.surplus < 0 ? "red" : "green"}">${info.surplus >= 0 ? "+" : ""}${rs(info.surplus)}</b></div>
        ${info.cur.income ? `<div class="fc-row"><span>Other Income</span><b class="green">+${absRs(info.cur.income)}</b></div>` : ""}
        ${info.cur.expenses ? `<div class="fc-row"><span>Other Expenses</span><b class="red">−${absRs(info.cur.expenses)}</b></div>` : ""}
        <div class="fc-row fc-total"><span>Current Committee Balance</span><b class="${info.cur.actual < 0 ? "red" : "green"}">${rs(info.cur.actual)}</b></div>
      </div>

      <div class="fund-adv-note">
        <span>💰 Players' Extra Money:</span>
        <b class="green">${absRs(info.cur.advance)}</b>
        <small class="muted">(Players' extra money — not included in committee balance)</small>
      </div>
    </section>` : "";

  const warnBadge = (lvl) =>
    lvl === 3 ? `<span class="warn-pill lv3">Warning-3</span>` :
      lvl === 2 ? `<span class="warn-pill lv2">Warning-2</span>` :
        lvl === 1 ? `<span class="warn-pill lv1">Warning-1</span>` : "";

  const rows = (l, cls, showWarn = false) =>
    l.map((x) => {
      const wl = showWarn ? (x.warning_level ?? 0) : 0;
      return `<div class="row ${wl ? `warn-lv-${wl}` : ""}">
        ${avatar(x.name)}
        ${plink(x.name)}
        ${showWarn ? warnBadge(wl) : ""}
        <span class="val ${cls}">${absRs(x.balance)}</span>
      </div>`;
    }).join("") || "<p class='muted'>Nobody</p>";

  const indHeading = selDateLabel ? `Individual Balance on ${esc(selDateLabel)}` : "Individual Balance";

  return `${dateBarHtml}${overallHtml}
    <section class="card lead ind-fund-wrap">
      <h3 class="ind-fund-title">${indHeading}</h3>

      <div class="ind-fund-sub">
        <div class="fund-sec-head">
          <h4 class="ind-sub-head red">⏳ Fund Pending List (${pending.length} · ${absRs(sum(pending))})</h4>
          <button class="btn-wa" data-share-fund="pending">📤 Share Image</button>
        </div>
        ${rows(pending, "red", true)}
      </div>

      <div class="ind-fund-sub" style="margin-top:16px">
        <div class="fund-sec-head">
          <h4 class="ind-sub-head green">💰 Extra Paid List (${extra.length} · ${absRs(sum(extra))})</h4>
          <button class="btn-wa" data-share-fund="extra">📤 Share Image</button>
        </div>
        ${rows(extra, "green")}
      </div>
    </section>`;
}

async function shareFund(kind) {
  if (!fundCache) return;
  const allDaily = fundCache.daily ?? [];
  const monthDaily = allDaily.filter((d) => d.date.startsWith(month));
  const info = calcDailyFund(monthDaily.length ? monthDaily : allDaily, fundDate);

  const itemsWithPhoto = fundCache.items.map((x) => ({
    ...x,
    photo: x.photo || photos[x.name],
  }));

  const cv = await drawFundImage(kind, {
    cur: info?.cur,
    prevBalance: info?.prevBalance ?? 0,
    ft: info?.ft ?? 0,
    ht: info?.ht ?? 0,
    free: info?.free ?? 0,
    collection: info?.collection ?? 0,
    surplus: info?.surplus ?? 0,
    inHand: info?.inHand ?? 0,
    pendingList: itemsWithPhoto.filter((x) => x.balance < 0),
    extraList: itemsWithPhoto.filter((x) => x.balance > 0),
    asOf: fundCache.asOf ?? info?.cur?.date ?? "",
    ftFee: FEES.FT,
    htFee: FEES.HT,
    groundFee: GROUND_FEE,
  });
  if (cv) await shareCanvas(cv, `fund-${kind}-${fundDate || "latest"}.jpg`);
}


function openPlayer(name) {
  const { players } = computeMonth(data);
  const p = players.find((x) => x.name === name); if (!p) return;
  const rank = p.eligible ? players.filter((x) => x.eligible).sort(byRating).findIndex((x) => x === p) + 1 : null;
  const d = $("#pl");
  d.innerHTML = `${avatar(p.name)}<h2>${esc(p.name)}</h2><p class="muted">${monthName(month)}</p>
    <div class="rating" style="font-size:2.2rem">${p.rating != null ? p.rating.toFixed(2) : "—"}</div><div class="muted">${rank ? "Rank #" + rank : "Not rated (low attenance)"}</div>
    <div class="grid" style="grid-template-columns:repeat(5,1fr)"><div><b>${n(p.played)}</b>Played</div><div><b>${n(p.won)}</b>Won</div><div><b>${n(p.tie)}</b>Draw</div><div><b>${n(p.lost)}</b>Lost</div><div><b>${n(p.mom)}</b>MOM</div></div>
    <button class="btn" id="shp">Share as image</button><button class="btn alt" id="cl">Close</button>`;
  d.showModal();
  $("#cl").onclick = () => d.close();
  $("#shp").onclick = async () => shareCanvas(await drawPlayerCard(p, { photo: photos[name], label: monthName(month), rank }), `${name.replace(/\s+/g, "-")}-${month}.png`);
}

function openMatch(date, cardEl) {
  const card = cardEl || document.querySelector(`[data-match="${date}"]`);
  if (!card) return;

  const collapse = (box) => {
    if (box.dataset.closing) return;
    box.dataset.closing = "1";
    box.classList.remove("open");
    card.classList.remove("is-open");
    const done = () => box.remove();
    box.addEventListener("transitionend", (e) => {
      if (e.target === box && e.propertyName === "grid-template-rows") done();
    }, { once: true });
    setTimeout(done, 350);
  };

  const existing = card.querySelector(".md-expand");
  if (existing) return collapse(existing);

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

  const box = document.createElement("div");
  box.className = "md-expand";
  box.innerHTML = `<div class="md-expand-inner">
    <div class="md-bar">
      <button class="btn-wa" data-share-lu>📤 Share Lineup (WhatsApp)</button>
      <button class="md-collapse-btn" data-collapse>▲ Collapse</button>
    </div>
    <div class="md-body">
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
      <div class="md-side">
        ${moms.length ? `<div class="md-sec"><h4 class="md-mom-title">★ MAN OF THE MATCH</h4>
          <div class="md-mom-list">${moms.map((p) => `<div class="mp-sub ${blue.includes(p) ? "blue" : "red"}">${avatar(p.name)}<span class="mp-sub-name">${esc(nickOf(p))}</span><span class="mp-time">${timeTag(p)}</span></div>`).join("")}</div></div>` : ""}
        <div class="md-subs-grid">
          <div class="md-sec"><h4 class="red">RED SUBSTITUTES</h4>${subList(A.red.subs, "red")}</div>
          <div class="md-sec"><h4 class="blue">BLUE SUBSTITUTES</h4>${subList(A.blue.subs, "blue")}</div>
        </div>
      </div>
    </div>
    <div class="md-foot">
      <button class="md-collapse-btn" data-collapse>▲ Collapse</button>
    </div>
  </div>`;

  box.addEventListener("click", (e) => e.stopPropagation());

  box.querySelectorAll("[data-collapse]").forEach((btn) => {
    btn.onclick = () => collapse(box);
  });

  const shareBtn = box.querySelector("[data-share-lu]");
  if (shareBtn) {
    shareBtn.onclick = async () => {
      shareBtn.disabled = true;
      shareBtn.textContent = "Generating…";
      try {
        await shareCanvas(await drawLineup(day), `lineup-${day.date}.jpg`);
      } finally {
        shareBtn.disabled = false;
        shareBtn.textContent = "📤 Share Lineup (WhatsApp)";
      }
    };
  }

  card.classList.add("is-open");
  card.appendChild(box);
  requestAnimationFrame(() => box.classList.add("open"));
}

function smoothScrollToRight(el, duration = 950) {
  const target = el.scrollWidth - el.clientWidth;
  if (target <= 0) return;

  el.scrollLeft = 0;
  let startTime = null;
  let cancelled = false;

  // Cancel immediately if the user touches or scrolls manually
  const cancel = () => {
    cancelled = true;
    el.removeEventListener("touchstart", cancel);
    el.removeEventListener("pointerdown", cancel);
    el.removeEventListener("wheel", cancel);
  };
  el.addEventListener("touchstart", cancel, { passive: true });
  el.addEventListener("pointerdown", cancel, { passive: true });
  el.addEventListener("wheel", cancel, { passive: true });

  const step = (now) => {
    if (cancelled) return;
    if (!startTime) startTime = now;

    const progress = Math.min((now - startTime) / duration, 1);
    // Ease-out quintic: glides fast, then slows down softly like iOS inertia
    const eased = 1 - Math.pow(1 - progress, 5);
    el.scrollLeft = target * eased;

    if (progress < 1) {
      requestAnimationFrame(step);
    } else {
      cancel();
    }
  };

  // Slight delay lets the tab render cleanly before starting the glide
  setTimeout(() => {
    if (!cancelled) requestAnimationFrame(step);
  }, 120);
}

async function render() {
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
  view.innerHTML = await ({ ratings, leaders, matches, gallery, fund }[tab])();

  if (tab === "ratings" && window.innerWidth <= 768) {
    const wrap = view.querySelector(".ratings-wrap");
    if (wrap) smoothScrollToRight(wrap, 950);
  }
}

view.addEventListener("click", async (e) => {
  const gi = e.target.closest("[data-gal-idx]"); if (gi) return openGalleryModal(+gi.dataset.galIdx);
  const pl = e.target.closest("[data-player]"); if (pl) return openPlayer(pl.dataset.player);
  const mc = e.target.closest("[data-match]"); if (mc) return openMatch(mc.dataset.match, mc);
  const sf = e.target.closest("[data-share-fund]"); if (sf) return shareFund(sf.dataset.shareFund);
  const more = e.target.closest("[data-more-matches]");
  if (more) {
    const allDays = [...data.days].reverse();
    const next = allDays.slice(matchLimit, matchLimit + 5);
    matchLimit += 5;
    const list = view.querySelector(".matches-list");
    if (list && next.length) list.insertAdjacentHTML("beforeend", next.map(matchCardHtml).join(""));
    const rem = allDays.length - matchLimit;
    if (rem > 0) more.textContent = `Load more matches (${rem} left)`;
    else more.parentElement.remove();
    return;
  }

  const albFilter = e.target.closest("[data-album-filter]");
  if (albFilter) {
    galFilter = albFilter.dataset.albumFilter;
    galShown = GAL_INIT_LIMIT;
    const root = view.querySelector("#gal-root");
    if (root) {
      root.outerHTML = renderGalleryContent();
      view.querySelector(".gal-pills .on")?.scrollIntoView({
        behavior: "smooth",
        inline: "center",
        block: "nearest",
      });
    }
    return;
  }

  const carBtn = e.target.closest("[data-car-scroll]");
  if (carBtn) {
    const el = document.getElementById(carBtn.dataset.carId);
    if (el) {
      const step = Math.max(260, el.clientWidth * 0.75);
      el.scrollBy({ left: Number(carBtn.dataset.carScroll) * step, behavior: "smooth" });
    }
    return;
  }

  const morePhotos = e.target.closest("[data-more-photos]");
  if (morePhotos) {
    const activeEntries = galFilter === "ALL"
      ? galPhotos.map((p, idx) => ({ p, idx }))
      : galPhotos
        .map((p, idx) => ({ p, idx }))
        .filter(({ p }) => ((p.album || "General").trim() || "General") === galFilter);

    const next = activeEntries.slice(galShown, galShown + GAL_STEP_LIMIT);
    galShown += next.length;

    const grid = view.querySelector("#gal-masonry");
    if (grid && next.length) {
      grid.insertAdjacentHTML("beforeend", next.map(({ p, idx }) => galTileHtml(p, idx)).join(""));
    }

    const rem = activeEntries.length - galShown;
    if (rem > 0) {
      morePhotos.textContent = `Reveal more pictures (${Math.min(GAL_STEP_LIMIT, rem)} of ${rem} left)`;
    } else {
      morePhotos.parentElement.remove();
    }
    return;
  }


  const sl = e.target.closest("[data-share-leaders]");
  if (sl) {
    sl.disabled = true; sl.textContent = "Generating…";
    try { await shareCanvas(await drawLeadersCollage(), `top-players-${month}.jpg`); }
    finally { sl.disabled = false; sl.textContent = "📤 Share Image"; }
    return;
  }

  const lu = e.target.closest("[data-lineup]");
  if (lu) { const day = data.days.find((d) => d.date === lu.dataset.lineup); shareCanvas(await drawLineup(day), `lineup-${day.date}.jpg`); }

  const sr = e.target.closest("[data-share-ratings]");
  if (sr) {
    sr.disabled = true; sr.textContent = "Generating…";
    try { await shareCanvas(await drawRatingsTable(), `ratings-${month}.jpg`); }
    finally { sr.disabled = false; sr.textContent = "📤 Share Image"; }
    return;
  }
});

document.querySelectorAll("#tabs button").forEach((b) => (b.onclick = () => { tab = b.dataset.tab; render(); }));
$("#month").onchange = (e) => load(e.target.value);
const months = await getMonths();
$("#month").innerHTML = months.map((m) => `<option value="${m}">${monthName(m)}</option>`).join("");
load(months[0]);

async function initSponsors() {
  const bar = $("#sponsors-bar");
  if (!bar) return;

  let list = [];
  try { list = await getSponsors(); } catch (e) { console.error("Sponsors load failed:", e); return; }
  if (!list.length) { bar.hidden = true; return; }

  const itemHtml = (s) =>
    `<div class="sponsor-item" title="${esc(s.name || "Sponsor")}">
      <img src="${esc(s.logo_url)}" alt="${esc(s.name || "Sponsor")}" loading="lazy">
    </div>`;

  const baseHtml = list.map(itemHtml).join("");
  bar.hidden = false;
  bar.innerHTML = `
    <div class="sponsors-title">Our Sponsors</div>
    <div class="sponsors-viewport">
      <div class="sponsors-track">${baseHtml}</div>
    </div>`;

  const viewport = bar.querySelector(".sponsors-viewport");
  const track = bar.querySelector(".sponsors-track");

  const updateRoll = () => {
    viewport.classList.remove("is-rolling");
    track.innerHTML = baseHtml;

    // Only roll if logos overflow the visible width
    if (track.scrollWidth > viewport.clientWidth + 4) {
      track.innerHTML = baseHtml + baseHtml; // duplicate once for seamless loop
      const dur = Math.max(14, list.length * 3.5);
      viewport.style.setProperty("--sp-dur", `${dur}s`);
      viewport.classList.add("is-rolling");
    }
  };

  // Wait for logos to load so scrollWidth is accurate
  await Promise.all(
    [...track.querySelectorAll("img")].map((img) =>
      img.complete ? null : new Promise((r) => { img.onload = img.onerror = r; })
    )
  );
  updateRoll();

  let resizeTimer;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(updateRoll, 200);
  });
}

initSponsors();


view.addEventListener("change", (e) => {
  if (e.target.id === "fdate") { fundDate = e.target.value; render(); }
});

view.addEventListener("input", (e) => {
  if (e.target.id !== "unrated-search") return;
  const q = e.target.value.trim().toLowerCase();
  view.querySelectorAll("#unrated-body tr").forEach((tr) => {
    tr.style.display = !q || tr.dataset.name.includes(q) ? "" : "none";
  });
});