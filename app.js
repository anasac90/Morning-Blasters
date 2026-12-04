import { live, sb, getMonths, getMonth, getFund, getGallery, getFundHistory } from "./api.js?v=7";
import { computeMonth, byRating, byPlayed } from "./stats.js?v=7";
import { drawLineup, drawPlayerCard, shareCanvas, splitTeams } from "./share.js?v=7";
import { FEES, GROUND_FEE } from "./stats.js?v=7";

const $ = (s) => document.querySelector(s);
const view = $("#view");
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const n = (v) => (Number.isInteger(v) ? v : v.toFixed(1));
const monthName = (m) => new Date(m + "-01").toLocaleString("en", { month: "long", year: "numeric" });
const monthOnly = (m) => new Date(m + "-01").toLocaleString("en", { month: "long" });
const dayName = (d) => new Date(d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
const MEDALS = ["🥇", "🥈", "🥉"];
let matchLimit = 5;

let data = null, tab = "matches", photos = {}, month = "";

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
  month = m; matchLimit = 5; data = await getMonth(m); photos = {};
  data.days.forEach((d) => d.players.forEach((p) => p.photo && (photos[p.name] = p.photo)));
  render();
}

function ratings() {
  const { totalDays, minPlay, players } = computeMonth(data);
  const rated = players.filter((p) => p.eligible).sort(byRating);
  const unrated = players.filter((p) => !p.eligible).sort(byPlayed);

  const rows = rated.map((p, i) => `<tr><td>${i + 1}</td><td><span class="pl-cell">${avatar(p.name)}${plink(p.name)}</span></td><td>${n(p.played)}</td><td>${n(p.won)}</td><td>${n(p.tie)}</td><td>${n(p.lost)}</td><td>${n(p.mom)}</td>
    <td>${p.performance.toFixed(2)}</td><td>${p.attendance.toFixed(2)}</td><td>${p.momScore.toFixed(2)}</td><td>−${p.failure.toFixed(2)}</td><td class="rating">${p.rating.toFixed(2)}</td></tr>`).join("");

  const podiumLabel = (p) => p.nick || p.nickname || p.name;

  const podium = rated.slice(0, 3).map((p, i) => {
    const label = podiumLabel(p);
    return `<div class="card p${i + 1}">
      <div class="podium-medal">${MEDALS[i]}</div>
      <div class="podium-av">${avatar(p.name)}</div>
      <a class="pl podium-name" data-player="${esc(p.name)}">${esc(label)}</a>
      <b class="rating podium-score">${p.rating.toFixed(2)}</b>
    </div>`;
  }).join("");

  const unratedHtml = unrated.length
    ? `<details class="card"><summary>Other players (${unrated.length}) – Low Attendance</summary>
        <div class="unrated-search-wrap">
          <input type="search" id="unrated-search" placeholder="Search player…" aria-label="Search other players">
        </div>
        <div class="scroll"><table><thead><tr><th>#</th><th>Player</th><th>Played</th><th>Won</th><th>Draw</th><th>Lost</th><th>MOM</th></tr></thead>
        <tbody id="unrated-body">${unrated.map((p, i) => `<tr data-name="${esc(p.name.toLowerCase())}"><td>${i + 1}</td><td><span class="pl-cell">${avatar(p.name)}${plink(p.name)}</span></td><td>${n(p.played)}</td><td>${n(p.won)}</td><td>${n(p.tie)}</td><td>${n(p.lost)}</td><td>${n(p.mom)}</td></tr>`).join("")}</tbody></table></div></details>`
    : "";

  return `<div class="podium">${podium}</div>
    <div class="card">
      <div class="fund-sec-head" style="margin-bottom:4px">
        <div>
          <h3 class="rating-title" style="margin:0">${esc(monthOnly(month))} Player Ratings</h3>
          <p class="muted rating-sub" style="margin:4px 0 0">Total Played: ${totalDays} Days · Minimum Attendance for rating: ${n(minPlay)} Days</p>
        </div>
        <button class="btn-wa" data-share-ratings>📤 Share Image</button>
      </div>
      <div class="table-wrap"><table class="rating-table">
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

  ctx.fillStyle = "#0f1720";
  ctx.fillRect(0, 0, W, H);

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

  const tblY = headerH;
  const tblH = tblHeadH + Math.max(rated.length, 1) * rowH;
  rrect(pad, tblY, W - pad * 2, tblH, 16);
  ctx.fillStyle = "#1a2430";
  ctx.fill();

  const cols = {
    rank: pad + 32, player: pad + 72, played: pad + 380, won: pad + 442, draw: pad + 504, lost: pad + 566,
    mom: pad + 630, perf: pad + 708, att: pad + 788, momS: pad + 868, loss: pad + 943, total: W - pad - 44,
  };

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

      if (i < 3) {
        ctx.fillStyle = i === 0 ? "rgba(245, 184, 0, 0.12)" : "rgba(255, 255, 255, 0.04)";
        ctx.fillRect(pad + 6, y, W - pad * 2 - 12, rowH);
      }
      ctx.fillStyle = "rgba(255,255,255,0.07)";
      ctx.fillRect(pad + 14, y, W - pad * 2 - 28, 1);

      ctx.textAlign = "center";
      ctx.fillStyle = "#e8eef3";
      ctx.font = i < 3 ? "21px system-ui, sans-serif" : "700 17px system-ui, sans-serif";
      ctx.fillText(i < 3 ? MEDALS[i] : `${i + 1}`, cols.rank, y + 34);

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

      ctx.textAlign = "left";
      ctx.fillStyle = "#e8eef3";
      ctx.font = "600 18px system-ui, sans-serif";
      const nameX = cols.player + 46;
      const maxW = cols.played - nameX - 24;
      let label = p.name;
      while (ctx.measureText(label).width > maxW && label.length > 1) label = label.slice(0, -1);
      if (label !== p.name) label += "…";
      ctx.fillText(label, nameX, y + 34);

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

      ctx.fillStyle = "#34d399";
      ctx.font = "800 19px system-ui, sans-serif";
      ctx.fillText(p.rating.toFixed(2), cols.total, y + 34);
    });
  }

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

  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#0d151d");
  bg.addColorStop(1, "#162330");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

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

  cats.forEach((c, idx) => {
    const col = idx % 2, row = Math.floor(idx / 2);
    const x = pad + col * (cardW + gap);
    const y = headerH + (row === 0 ? 0 : row1H + gap);
    const h = row === 0 ? row1H : row2H;

    ctx.save();
    rrect(x, y, cardW, h, 18);
    ctx.fillStyle = "#1a2430";
    ctx.fill();
    ctx.clip();

    ctx.fillStyle = c.accent;
    ctx.fillRect(x, y, cardW, 6);
    ctx.fillStyle = c.accent + "1f";
    ctx.fillRect(x, y + 6, cardW, cardHeadH - 6);

    ctx.textAlign = "left";
    ctx.font = "700 28px system-ui, sans-serif";
    ctx.fillStyle = "#ffffff";
    ctx.fillText(c.icon, x + 20, y + 52);
    ctx.font = "800 23px system-ui, sans-serif";
    ctx.fillText(c.title, x + 62, y + 44);
    ctx.font = "500 16px system-ui, sans-serif";
    ctx.fillStyle = "#9aa7b2";
    ctx.fillText(c.sub, x + 62, y + 68);

    ctx.fillStyle = "rgba(255,255,255,0.08)";
    ctx.fillRect(x, y + cardHeadH, cardW, 1);

    if (!c.top.length) {
      ctx.fillStyle = "#9aa7b2";
      ctx.font = "500 18px system-ui, sans-serif";
      ctx.fillText("No data yet", x + 22, y + cardHeadH + 42);
    } else {
      c.top.forEach(({ p, rank }, i) => {
        const ry = y + cardHeadH + 14 + i * (rowH + rowGap);
        const rx = x + 14, rw = cardW - 28;

        rrect(rx, ry, rw, rowH, 12);
        ctx.fillStyle = rank === 1 ? "rgba(255, 208, 0, 0.14)" : "rgba(255, 255, 255, 0.05)";
        ctx.fill();
        if (rank === 1) {
          ctx.strokeStyle = "rgba(255, 208, 0, 0.4)";
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }

        ctx.textAlign = "center";
        ctx.font = "24px system-ui, sans-serif";
        ctx.fillStyle = "#ffffff";
        ctx.fillText(MEDALS[rank - 1], rx + 26, ry + 46);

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

        ctx.beginPath();
        ctx.arc(ax, ay, ar, 0, Math.PI * 2);
        ctx.strokeStyle = ringColors[rank - 1] || "#64748b";
        ctx.lineWidth = 2.5;
        ctx.stroke();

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

    rrect(x, y, cardW, h, 18);
    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
  });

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

function matchCardHtml(d) {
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

  const allDays = [...data.days].reverse();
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

/* =========================================================
   GALLERY WITH ALBUMS, SWIPE & ZOOM LIGHTBOX
   ========================================================= */
let galPhotos = [];
let galAlbums = [];
let activeAlbumId = "ALL";
let lbPhotos = [];

async function fetchAlbumsSafe() {
  if (!c) return [];
  try {
    const { data: albRows, error } = await c
      .from("gallery_albums")
      .select("id,name,description,accent,created_at")
      .order("created_at", { ascending: true });
    if (error) return [];
    return albRows ?? [];
  } catch {
    return [];
  }
}

async function gallery() {
  let rawPhotos = [];
  try {
    [rawPhotos, galAlbums] = await Promise.all([
      getGallery(),
      fetchAlbumsSafe(),
    ]);
  } catch (e) {
    return `<div class="card muted">Could not load gallery: ${esc(e.message)}</div>`;
  }

  if (!rawPhotos.length) {
    galPhotos = [];
    return `<div class="card muted">No photos yet.</div>`;
  }

  const dailyWinners = galAlbums.find((a) => a.name === "Daily Winners") || galAlbums[0] || {
    id: "daily-winners",
    name: "Daily Winners",
    description: "Match day & winner moments",
    accent: "#eab308",
  };

  if (!galAlbums.some((a) => a.id === dailyWinners.id)) {
    galAlbums = [dailyWinners, ...galAlbums];
  }

  const albumMap = Object.fromEntries(galAlbums.map((a) => [a.id, a]));

  galPhotos = rawPhotos.map((p) => {
    const resolvedId = p.album_id && albumMap[p.album_id] ? p.album_id : dailyWinners.id;
    const alb = albumMap[resolvedId] || dailyWinners;
    return {
      ...p,
      album_id: resolvedId,
      album_name: alb.name,
      album_accent: alb.accent || "#eab308",
    };
  });

  if (activeAlbumId !== "ALL" && !albumMap[activeAlbumId]) {
    activeAlbumId = "ALL";
  }

  const countByAlbum = galPhotos.reduce((acc, p) => {
    acc[p.album_id] = (acc[p.album_id] || 0) + 1;
    return acc;
  }, {});

  const albumBarHtml = `
    <div class="gal-albums-bar" role="tablist" aria-label="Albums">
      <button type="button" class="album-chip ${activeAlbumId === "ALL" ? "is-active" : ""}" data-album-tab="ALL" style="--album-accent:#1f8a3b">
        <span>All Albums</span>
        <small>${galPhotos.length}</small>
      </button>
      ${galAlbums.map((a) => {
    const acc = a.accent || "#1f8a3b";
    const cnt = countByAlbum[a.id] || 0;
    const active = activeAlbumId === a.id;
    return `<button type="button" class="album-chip ${active ? "is-active" : ""}" data-album-tab="${esc(a.id)}" style="--album-accent:${esc(acc)}">
          <span class="album-dot"></span>
          <span>${esc(a.name)}</span>
          <small>${cnt}</small>
        </button>`;
  }).join("")}
    </div>`;

  const selectedAlbum = activeAlbumId !== "ALL" ? albumMap[activeAlbumId] : null;
  const filteredPhotos = selectedAlbum
    ? galPhotos.filter((p) => p.album_id === selectedAlbum.id)
    : galPhotos;

  const albumBannerHtml = selectedAlbum
    ? `<div class="album-banner" style="--album-accent:${esc(selectedAlbum.accent || "#1f8a3b")}">
        <div>
          <div class="album-banner-title">${esc(selectedAlbum.name)}</div>
          ${selectedAlbum.description ? `<div class="album-banner-desc">${esc(selectedAlbum.description)}</div>` : ""}
        </div>
        <span class="album-badge" style="--album-accent:${esc(selectedAlbum.accent || "#1f8a3b")}">${filteredPhotos.length} photo${filteredPhotos.length === 1 ? "" : "s"}</span>
      </div>`
    : "";

  const featured = galPhotos.filter((p) => p.featured);
  const stripItems = featured.length ? featured : galPhotos.slice(0, 8);
  const loopItems = stripItems.length >= 3 ? [...stripItems, ...stripItems] : stripItems;
  const duration = Math.max(18, stripItems.length * 4.5);

  const carouselHtml = activeAlbumId === "ALL" ? `
    <section class="gal-hero">
      <div class="gal-hero-head">
        <h3>✨ Matchday Highlights</h3>
        <span class="muted">${galPhotos.length} photo${galPhotos.length > 1 ? "s" : ""}</span>
      </div>
      <div class="gal-marquee ${stripItems.length < 3 ? "static" : ""}" style="--dur:${duration}s">
        <div class="gal-track">
          ${loopItems.map((p) => {
    const idx = galPhotos.indexOf(p);
    const cap = esc(p.caption || p.album_name || "Morning Blasters");
    return `<button type="button" class="gal-slide" data-gal-scope="all" data-gal-idx="${idx}">
              <img src="${esc(p.photo_url)}" alt="${cap}" loading="lazy">
              <div class="gal-slide-cap"><span>${cap}</span></div>
            </button>`;
  }).join("")}
        </div>
      </div>
    </section>` : "";

  const masonryHtml = `
    <h3 class="sec-head" style="margin-top:16px">${selectedAlbum ? esc(selectedAlbum.name) : "All Moments"}</h3>
    <div class="gal-masonry">
      ${filteredPhotos.length
      ? filteredPhotos.map((p, idx) => {
        const cap = esc(p.caption || "");
        return `<figure class="gal-tile album-theme" data-gal-scope="filtered" data-gal-idx="${idx}" role="button" tabindex="0" style="--album-accent:${esc(p.album_accent)}">
              <div class="gal-tile-media">
                <img src="${esc(p.photo_url)}" alt="${cap || esc(p.album_name)}" loading="lazy" onload="this.classList.add('is-loaded')">
                <span class="gal-album-tag" style="--album-accent:${esc(p.album_accent)}">${esc(p.album_name)}</span>
              </div>
              ${cap ? `<figcaption>${cap}</figcaption>` : ""}
            </figure>`;
      }).join("")
      : `<div class="card muted">No photos in this album yet.</div>`}
    </div>`;

  return albumBarHtml + albumBannerHtml + carouselHtml + masonryHtml;
}

function openGalleryModal(startIdx, scope = "all") {
  const list = scope === "filtered"
    ? (activeAlbumId === "ALL" ? galPhotos : galPhotos.filter((p) => p.album_id === activeAlbumId))
    : galPhotos;
  if (!list.length) return;
  lbPhotos = list;

  let cur = (startIdx + lbPhotos.length) % lbPhotos.length;
  let scale = 1, panX = 0, panY = 0;
  let isDragging = false, dragStartX = 0, dragStartY = 0;
  let swipeStartX = 0, swipeStartY = 0;
  let pinchStartDist = 0, pinchStartScale = 1;

  let dlg = $("#gal-dlg");
  if (!dlg) {
    dlg = document.createElement("dialog");
    dlg.id = "gal-dlg";
    dlg.className = "gal-modal gal-zoom-modal";
    document.body.appendChild(dlg);
  }

  dlg.innerHTML = `
    <div class="gal-lb">
      <div class="gal-lb-stage" id="gal-stage">
        <button type="button" class="gal-lb-close" id="gal-x" aria-label="Close">✕</button>
        ${lbPhotos.length > 1 ? `<button type="button" class="gal-lb-nav prev" id="gal-prev" aria-label="Previous">‹</button>` : ""}
        <img id="gal-img" alt="" draggable="false">
        ${lbPhotos.length > 1 ? `<button type="button" class="gal-lb-nav next" id="gal-next" aria-label="Next">›</button>` : ""}
        <div class="gal-zoom-controls">
          <button type="button" id="gal-z-out" aria-label="Zoom out">−</button>
          <span id="gal-z-lbl">100%</span>
          <button type="button" id="gal-z-in" aria-label="Zoom in">+</button>
          <button type="button" id="gal-z-rst">Reset</button>
        </div>
      </div>
      <div class="gal-lb-foot">
        <div>
          <span class="album-badge" id="gal-alb-badge"></span>
          <b id="gal-cap"></b>
          <small class="muted" id="gal-date"></small>
        </div>
        <span class="muted" id="gal-cnt"></span>
      </div>
    </div>`;

  const stage = dlg.querySelector("#gal-stage");
  const img = dlg.querySelector("#gal-img");
  const zLbl = dlg.querySelector("#gal-z-lbl");

  const applyTransform = () => {
    const maxPan = Math.max(0, (scale - 1) * 260);
    panX = Math.max(-maxPan, Math.min(maxPan, panX));
    panY = Math.max(-maxPan, Math.min(maxPan, panY));
    img.style.transform = `translate3d(${panX}px, ${panY}px, 0) scale(${scale})`;
    img.style.cursor = scale > 1 ? (isDragging ? "grabbing" : "grab") : "zoom-in";
    zLbl.textContent = `${Math.round(scale * 100)}%`;
  };

  const resetZoom = () => {
    scale = 1; panX = 0; panY = 0;
    applyTransform();
  };

  const setZoom = (next) => {
    scale = Math.max(1, Math.min(4, Number(next.toFixed(2))));
    if (scale === 1) { panX = 0; panY = 0; }
    applyTransform();
  };

  const paint = () => {
    cur = (cur + lbPhotos.length) % lbPhotos.length;
    const item = lbPhotos[cur];
    const dateStr = item.created_at ? ` · ${dayName(item.created_at)}` : "";
    img.src = item.photo_url;
    img.alt = item.caption || item.album_name || "";
    dlg.querySelector("#gal-cap").textContent = item.caption || "Morning Blasters";
    dlg.querySelector("#gal-date").textContent = dateStr;
    dlg.querySelector("#gal-cnt").textContent = `${cur + 1} / ${lbPhotos.length}`;
    const badge = dlg.querySelector("#gal-alb-badge");
    badge.textContent = item.album_name || "Daily Winners";
    badge.style.setProperty("--album-accent", item.album_accent || "#eab308");
    resetZoom();
  };

  dlg.querySelector("#gal-x").onclick = () => dlg.close();
  const prev = dlg.querySelector("#gal-prev"), next = dlg.querySelector("#gal-next");
  if (prev) prev.onclick = () => { cur--; paint(); };
  if (next) next.onclick = () => { cur++; paint(); };

  dlg.querySelector("#gal-z-in").onclick = () => setZoom(scale + 0.5);
  dlg.querySelector("#gal-z-out").onclick = () => setZoom(scale - 0.5);
  dlg.querySelector("#gal-z-rst").onclick = resetZoom;

  img.ondblclick = () => (scale > 1 ? resetZoom() : setZoom(2));

  stage.onwheel = (e) => {
    e.preventDefault();
    setZoom(scale + (e.deltaY < 0 ? 0.25 : -0.25));
  };

  img.onmousedown = (e) => {
    if (scale <= 1) return;
    e.preventDefault();
    isDragging = true;
    dragStartX = e.clientX - panX;
    dragStartY = e.clientY - panY;
    applyTransform();
  };

  window.onmousemove = (e) => {
    if (!isDragging || scale <= 1) return;
    panX = e.clientX - dragStartX;
    panY = e.clientY - dragStartY;
    applyTransform();
  };

  window.onmouseup = () => {
    if (!isDragging) return;
    isDragging = false;
    applyTransform();
  };

  const touchDist = (t1, t2) => Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);

  stage.ontouchstart = (e) => {
    if (e.touches.length === 2) {
      pinchStartDist = touchDist(e.touches[0], e.touches[1]);
      pinchStartScale = scale;
      isDragging = false;
    } else if (e.touches.length === 1) {
      const t = e.touches[0];
      swipeStartX = t.clientX;
      swipeStartY = t.clientY;
      if (scale > 1) {
        isDragging = true;
        dragStartX = t.clientX - panX;
        dragStartY = t.clientY - panY;
      }
    }
  };

  stage.ontouchmove = (e) => {
    if (e.touches.length === 2 && pinchStartDist > 0) {
      e.preventDefault();
      setZoom(pinchStartScale * (touchDist(e.touches[0], e.touches[1]) / pinchStartDist));
    } else if (e.touches.length === 1 && isDragging && scale > 1) {
      e.preventDefault();
      const t = e.touches[0];
      panX = t.clientX - dragStartX;
      panY = t.clientY - dragStartY;
      applyTransform();
    }
  };

  stage.ontouchend = (e) => {
    if (e.touches.length < 2) pinchStartDist = 0;
    if (isDragging) {
      isDragging = false;
      applyTransform();
      return;
    }
    if (scale === 1 && lbPhotos.length > 1 && e.changedTouches.length === 1) {
      const dx = e.changedTouches[0].clientX - swipeStartX;
      const dy = e.changedTouches[0].clientY - swipeStartY;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.3) {
        if (dx < 0) cur++; else cur--;
        paint();
      }
    }
  };

  dlg.onkeydown = (e) => {
    if (e.key === "ArrowLeft" && lbPhotos.length > 1) { cur--; paint(); }
    else if (e.key === "ArrowRight" && lbPhotos.length > 1) { cur++; paint(); }
    else if (e.key === "+" || e.key === "=") setZoom(scale + 0.5);
    else if (e.key === "-") setZoom(scale - 0.5);
    else if (e.key === "0") resetZoom();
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

async function drawFundImage(kind) {
  const rs = (v) => (v < 0 ? "-₹" : "₹") + Math.abs(v).toLocaleString("en-IN");
  const absRs = (v) => "₹" + Math.abs(v).toLocaleString("en-IN");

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

  const drawHeader = (ctx, subtitle, opts = {}) => {
    const { bannerColors = ["#125826", "#1f8a3b", "#125826"], barColor = "#f2b705", badgeText = "", badgeBg = "" } = opts;
    const ban = ctx.createLinearGradient(0, 0, W, 0);
    ban.addColorStop(0, bannerColors[0]);
    ban.addColorStop(0.5, bannerColors[1]);
    ban.addColorStop(1, bannerColors[2]);
    ctx.fillStyle = ban;
    ctx.fillRect(0, 0, W, badgeText ? 136 : 114);
    ctx.fillStyle = barColor;
    ctx.fillRect(0, badgeText ? 136 : 114, W, 5);

    ctx.textAlign = "center";
    ctx.fillStyle = "#fff";
    ctx.font = "800 34px system-ui, sans-serif";
    ctx.fillText("MORNING BLASTERS", W / 2, 46);

    if (badgeText) {
      ctx.font = "900 24px system-ui, sans-serif";
      const tw = ctx.measureText(badgeText).width + 44;
      rrect(ctx, (W - tw) / 2, 60, tw, 40, 999);
      ctx.fillStyle = badgeBg;
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.fillText(badgeText, W / 2, 88);

      ctx.fillStyle = "rgba(255,255,255,0.88)";
      ctx.font = "600 17px system-ui, sans-serif";
      ctx.fillText(subtitle, W / 2, 124);
    } else {
      ctx.fillStyle = "rgba(255,255,255,0.9)";
      ctx.font = "600 21px system-ui, sans-serif";
      ctx.fillText(subtitle, W / 2, 90);
    }
  };

  if (kind === "overall") {
    const allDaily = fundCache.daily ?? [];
    const monthDaily = allDaily.filter((d) => d.date.startsWith(month));
    const info = calcDailyFund(monthDaily.length ? monthDaily : allDaily, fundDate);
    if (!info) return null;
    const rows = [
      ["Previous Committee Balance", rs(info.prevBalance), "#e8eef3"],
      [`Daily Collection (${info.ft} FT×₹50 + ${info.ht} HT×₹30)`, `+${absRs(info.collection)}`, "#34d399"],
      ["Ground Fee", `-${absRs(GROUND_FEE)}`, "#f87171"],
      ["Daily Balance", `${info.surplus >= 0 ? "+" : ""}${rs(info.surplus)}`, info.surplus < 0 ? "#f87171" : "#34d399"],
    ];
    if (info.cur.income) rows.push(["Other Income", `+${absRs(info.cur.income)}`, "#34d399"]);
    if (info.cur.expenses) rows.push(["Other Expenses", `-${absRs(info.cur.expenses)}`, "#f87171"]);

    const H = 480 + rows.length * 48 + 110;
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const ctx = cv.getContext("2d");

    ctx.fillStyle = "#0f1720"; ctx.fillRect(0, 0, W, H);
    drawHeader(ctx, `COMMITTEE FUND DETAILS ·  ${dayName(info.cur.date).toUpperCase()}`);

    const bw = (W - pad * 2 - 20) / 2;
    const drawBox = (x, y, w, h, label, valText, color, border) => {
      rrect(ctx, x, y, w, h, 16);
      ctx.fillStyle = "#1a2430"; ctx.fill();
      ctx.strokeStyle = border || "rgba(255,255,255,0.1)"; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.textAlign = "left";
      ctx.fillStyle = "#9aa7b2"; ctx.font = "600 18px system-ui, sans-serif";
      ctx.fillText(label, x + 22, y + 36);
      ctx.fillStyle = color; ctx.font = "800 34px system-ui, sans-serif";
      ctx.fillText(valText, x + 22, y + 82);
    };

    drawBox(pad, 144, bw, 106, "💵 Cash in Hand", rs(info.inHand), info.inHand < 0 ? "#f87171" : "#34d399");
    drawBox(pad + bw + 20, 144, bw, 106, "⏳ Pending from Players", absRs(info.cur.pending), "#f87171");
    drawBox(pad, 268, W - pad * 2, 106, "🏦 Actual Committee Balance (Cash + Pending)", rs(info.cur.actual), info.cur.actual < 0 ? "#f87171" : "#34d399", "rgba(16,185,129,0.5)");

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
    ctx.textAlign = "right"; ctx.fillStyle = info.cur.actual < 0 ? "#f87171" : "#34d399"; ctx.font = "800 24px system-ui, sans-serif";
    ctx.fillText(rs(info.cur.actual), W - pad - 22, y + 26);

    const prefix = "💰 Players' Extra Money (kept separate): ";
    const amount = absRs(info.cur.advance);
    const sep = "   ·   ";
    const brand = "ACM Sports Academy";
    const fy = H - 28;

    ctx.save();
    ctx.textAlign = "left";
    ctx.font = "600 18px system-ui, sans-serif";
    const prefixW = ctx.measureText(prefix).width;

    ctx.font = "800 19px system-ui, sans-serif";
    const amountW = ctx.measureText(amount).width;

    ctx.font = "600 18px system-ui, sans-serif";
    const sepW = ctx.measureText(sep).width;

    ctx.font = "500 16px system-ui, sans-serif";
    const brandW = ctx.measureText(brand).width;

    let fx = W / 2 - (prefixW + amountW + sepW + brandW) / 2;

    ctx.fillStyle = "#9aa7b2";
    ctx.font = "600 18px system-ui, sans-serif";
    ctx.fillText(prefix, fx, fy);
    fx += prefixW;

    ctx.fillStyle = "#34d399";
    ctx.font = "800 19px system-ui, sans-serif";
    ctx.fillText(amount, fx, fy);
    fx += amountW;

    ctx.fillStyle = "#9aa7b2";
    ctx.font = "600 18px system-ui, sans-serif";
    ctx.fillText(sep, fx, fy);
    fx += sepW;

    ctx.fillStyle = "#6b7885";
    ctx.font = "500 16px system-ui, sans-serif";
    ctx.fillText(brand, fx, fy);
    ctx.restore();
    return cv;
  }

  const isPend = kind === "pending";
  const byWarnAndAmt = (a, b) =>
    (b.warning_level ?? 0) - (a.warning_level ?? 0) || a.balance - b.balance;

  const list = fundCache.items
    .filter((x) => (isPend ? x.balance < 0 : x.balance > 0))
    .sort((a, b) => (isPend ? byWarnAndAmt(a, b) : b.balance - a.balance));
  const total = Math.abs(list.reduce((t, x) => t + x.balance, 0));

  const imgEntries = await Promise.all(list.map(async (x) => [x.name, await loadImg(x.photo || photos[x.name])]));
  const imgMap = Object.fromEntries(imgEntries);

  const accent = isPend ? "#ef4444" : "#22c55e";
  const rowH = 66;
  const H = 192 + Math.max(list.length, 1) * rowH + 110;

  const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const ctx = cv.getContext("2d");
  ctx.fillStyle = "#0f1720"; ctx.fillRect(0, 0, W, H);

  const asOfDateTxt = fundCache.asOf ? `AS OF ${dayName(fundCache.asOf).toUpperCase()}  ·  ` : "";
  const badgeStr = isPend ? "⏳ PENDING FUND LIST" : "💰 EXTRA PAID LIST";
  const badgeColor = isPend ? "#dc2626" : "#16a34a";

  const ban = ctx.createLinearGradient(0, 0, W, 0);
  if (isPend) {
    ban.addColorStop(0, "#5c1010"); ban.addColorStop(0.5, "#991b1b"); ban.addColorStop(1, "#5c1010");
  } else {
    ban.addColorStop(0, "#0d4a22"); ban.addColorStop(0.5, "#15803d"); ban.addColorStop(1, "#0d4a22");
  }
  ctx.fillStyle = ban;
  ctx.fillRect(0, 0, W, 136);
  ctx.fillStyle = isPend ? "#ef4444" : "#22c55e";
  ctx.fillRect(0, 136, W, 5);

  ctx.textAlign = "center";
  ctx.fillStyle = "#fff";
  ctx.font = "800 34px system-ui, sans-serif";
  ctx.fillText("MORNING BLASTERS", W / 2, 46);

  ctx.font = "900 24px system-ui, sans-serif";
  const tw = ctx.measureText(badgeStr).width + 44;
  rrect(ctx, (W - tw) / 2, 60, tw, 40, 999);
  ctx.fillStyle = badgeColor;
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.fillText(badgeStr, W / 2, 88);

  const subBrand = "ACM SPORTS ACADEMY";
  ctx.save();
  ctx.textAlign = "left";
  ctx.font = "600 17px system-ui, sans-serif";
  const datePartW = ctx.measureText(asOfDateTxt).width;
  ctx.font = "500 15px system-ui, sans-serif";
  const subBrandW = ctx.measureText(subBrand).width;

  let sx = W / 2 - (datePartW + subBrandW) / 2;
  ctx.fillStyle = "rgba(255,255,255,0.88)";
  ctx.font = "600 17px system-ui, sans-serif";
  ctx.fillText(asOfDateTxt, sx, 124);
  sx += datePartW;

  ctx.fillStyle = "rgba(255,255,255,0.62)";
  ctx.font = "500 15px system-ui, sans-serif";
  ctx.fillText(subBrand, sx, 124);
  ctx.restore();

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

      const wl = isPend ? (x.warning_level ?? 0) : 0;
      if (wl && warnStyles[wl]) {
        rrect(ctx, pad + 10, y + 3, W - pad * 2 - 20, rowH - 6, 10);
        ctx.fillStyle = warnStyles[wl].bg;
        ctx.fill();
      }

      ctx.textAlign = "left";
      ctx.fillStyle = "#9aa7b2";
      ctx.font = "700 20px system-ui, sans-serif";
      ctx.fillText(`${i + 1}.`, pad + 24, y + 40);

      const ax = pad + 92, ay = y + rowH / 2, ar = 30;
      const img = imgMap[x.name];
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
        const ini = x.name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();
        ctx.fillText(ini, ax, ay + 1);
        ctx.textBaseline = "alphabetic";
      }
      ctx.restore();

      ctx.beginPath();
      ctx.arc(ax, ay, ar, 0, Math.PI * 2);
      ctx.strokeStyle = wl && warnStyles[wl] ? warnStyles[wl].pill : accent;
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.textAlign = "left";
      ctx.fillStyle = "#e8eef3";
      ctx.font = "600 22px system-ui, sans-serif";
      ctx.fillText(x.name, pad + 130, y + 40);

      if (wl && warnStyles[wl]) {
        const nameW = ctx.measureText(x.name).width;
        const bx = pad + 142 + nameW;
        const badgeTxt = warnStyles[wl].label;
        ctx.font = "800 13px system-ui, sans-serif";
        const bw = ctx.measureText(badgeTxt).width + 18;
        rrect(ctx, bx, y + 20, bw, 24, 999);
        ctx.fillStyle = warnStyles[wl].pill;
        ctx.fill();
        ctx.textAlign = "center";
        ctx.fillStyle = "#ffffff";
        ctx.fillText(badgeTxt, bx + bw / 2, y + 36);
      }

      ctx.textAlign = "right";
      ctx.fillStyle = accent;
      ctx.font = "800 23px system-ui, sans-serif";
      ctx.fillText(absRs(x.balance), W - pad - 24, y + 40);

      y += rowH;
    });
  }

  const ty = H - 84;
  rrect(ctx, pad, ty, W - pad * 2, 56, 14);
  ctx.fillStyle = isPend ? "rgba(239,68,68,0.18)" : "rgba(34,197,94,0.18)";
  ctx.fill();
  ctx.textAlign = "left";
  ctx.fillStyle = "#fff";
  ctx.font = "800 22px system-ui, sans-serif";
  ctx.fillText(`TOTAL (${list.length} PLAYERS)`, pad + 24, ty + 36);
  ctx.textAlign = "right";
  ctx.fillStyle = accent;
  ctx.font = "800 26px system-ui, sans-serif";
  ctx.fillText(absRs(total), W - pad - 24, ty + 36);

  return cv;
}

async function shareFund(kind) {
  if (!fundCache) return;
  const cv = await drawFundImage(kind);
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

  const momCenterHtml = moms.length
    ? `<div class="md-center-mom">
        <div class="md-mom-title">★ MAN OF THE MATCH</div>
        <div class="md-mom-list">${moms.map((p) => `<div class="mp-sub ${blue.includes(p) ? "blue" : "red"}">${avatar(p.name)}<span class="mp-sub-name">${esc(nickOf(p))}</span><span class="mp-time">${timeTag(p)}</span></div>`).join("")}</div>
      </div>`
    : `<div class="md-midline"></div>`;

  const box = document.createElement("div");
  box.className = "md-expand";
  box.innerHTML = `<div class="md-expand-inner">
    <div class="md-bar">
      <button class="btn-wa" data-share-lu>📤 Share Lineup (WhatsApp)</button>
      <button class="md-collapse-btn" data-collapse>▲ Collapse</button>
    </div>
    <div class="md-body">
      <div class="md-pitch md-pitch-vertical">
        <div class="md-half red-half">
          <div class="mp-row">${node(A.red.slots.GK, "red", "GK")}</div>
          <div class="mp-row">${node(A.red.slots.RWB, "red", "RWB")}${node(A.red.slots.CB, "red", "CB")}${node(A.red.slots.LWB, "red", "LWB")}</div>
          <div class="mp-row">${node(A.red.slots.RF, "red", "RF")}${node(A.red.slots.LF, "red", "LF")}</div>
        </div>
        ${momCenterHtml}
        <div class="md-half blue-half">
          <div class="mp-row">${node(A.blue.slots.LF, "blue", "LF")}${node(A.blue.slots.RF, "blue", "RF")}</div>
          <div class="mp-row">${node(A.blue.slots.LWB, "blue", "LWB")}${node(A.blue.slots.CB, "blue", "CB")}${node(A.blue.slots.RWB, "blue", "RWB")}</div>
          <div class="mp-row">${node(A.blue.slots.GK, "blue", "GK")}</div>
        </div>
      </div>
      <div class="md-side">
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

async function render() {
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
  view.innerHTML = await ({ ratings, leaders, matches, gallery, fund }[tab])();
}

view.addEventListener("click", async (e) => {
  const albTab = e.target.closest("[data-album-tab]");
  if (albTab) {
    activeAlbumId = albTab.dataset.albumTab;
    render();
    return;
  }
  const gi = e.target.closest("[data-gal-idx]");
  if (gi) return openGalleryModal(+gi.dataset.galIdx, gi.dataset.galScope || "all");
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