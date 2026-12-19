// Image generation (lineup + player card) with <canvas>, and WhatsApp-friendly sharing.

export function splitTeams(day) {
  const hasShootout =
    day.blue === day.red &&
    day.bluePen != null &&
    day.redPen != null &&
    Number(day.bluePen) !== Number(day.redPen);
  const blueWon = day.blue !== day.red
    ? day.blue > day.red
    : hasShootout && Number(day.bluePen) > Number(day.redPen);
  const isBlue = (p) => p.team ? p.team === "blue" : (p.result === "WON") === blueWon;
  return { blue: day.players.filter(isBlue), red: day.players.filter((p) => !isBlue(p)) };
}

export function loadImg(url) {
  return new Promise((res) => {
    if (!url) return res(null);
    const i = new Image(); i.crossOrigin = "anonymous";
    i.onload = () => res(i); i.onerror = () => res(null); i.src = url;
  });
}

let logoP;
export const getLogo = () => (logoP ??= loadImg("logo.png"));   // transparent crest

export async function shareCanvas(canvas, filename, title = "Morning Blasters") {
  const jpg = /\.jpe?g$/i.test(filename), type = jpg ? "image/jpeg" : "image/png";
  const blob = await new Promise((r) => canvas.toBlob(r, type, 0.95));
  const file = new File([blob], filename, { type });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title }); return; } catch (e) { if (e.name === "AbortError") return; }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* ---------- Lineup image (eFootball / PES style) ----------
   Fixed 3:4 portrait. Drawn in a 1200x1600 space, rendered at 1.5x = 1800x2400 (HD).
   Left: tall pitch with both lineups. Right: score, Man of the Match, substitutes.
   The two halves are exact 180-degree mirrors of each other: a blue LWB and a red RWB sit at the same
   spot of their own half, and name plates face the centre line on both sides. */
const POS = ["GK", "LWB", "CB", "RWB", "LF", "RF"];
const LW = 1200, LH = 1600, SCALE = 1.5, HEAD = 150, FOOT = 40;
const PX = 24, PY = HEAD + 10, PW = 740, PH = LH - FOOT - PY;          // pitch rectangle
const CX = PX + PW + 24, CW = LW - 24 - CX;                              // right column
const TEAM = { blue: { main: "#3b6cff", dark: "#142a73", name: "BLUE" }, red: { main: "#ff4757", dark: "#6e1220", name: "RED" } };
const NAVY = "#08162b", ORANGE = "#ff7a00";
const nameOf = (p) => p.nick || p.name;

// Slots as seen by the team itself (blue = attacking up). Red uses the 180° mirror: x -> 1-x, y from the top goal.
const FX = { GK: 0.5, CB: 0.5, LWB: 0.17, RWB: 0.83, LF: 0.34, RF: 0.66 };
const DIST = { GK: 82, CB: 250, LWB: 305, RWB: 305, LF: 496, RF: 496 };   // distance from own goal line to avatar centre

function assign(list) {
  const slots = {}, subs = [], rest = [];
  list.forEach((p) => (p.sub ? subs : rest).push(p));
  const free = [];
  rest.sort((a, b) => (a.time === "HT") - (b.time === "HT")).forEach((p) => {
    const want = POS.includes(p.position) ? p.position : p.gk ? "GK" : null;
    if (want && !slots[want]) slots[want] = p; else free.push(p);
  });
  for (const pos of ["CB", "LWB", "RWB", "LF", "RF"]) if (!slots[pos] && free.length) slots[pos] = free.shift();
  return { slots, subs: [...subs, ...free] };
}

const roundRect = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); };

function drawAvatar(g, img, name, x, y, r, color, dark) {
  g.save(); g.shadowColor = "#000b"; g.shadowBlur = 18; g.shadowOffsetY = 5;
  g.fillStyle = color; g.beginPath(); g.arc(x, y, r + 7, 0, Math.PI * 2); g.fill(); g.restore();
  g.save(); g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.clip();
  if (img) {
    const s = Math.max((2 * r) / img.width, (2 * r) / img.height);
    g.drawImage(img, x - (img.width * s) / 2, y - (img.height * s) / 2 + r * 0.08, img.width * s, img.height * s);
  } else {
    const gr = g.createLinearGradient(x - r, y - r, x + r, y + r); gr.addColorStop(0, color); gr.addColorStop(1, dark);
    g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r);
    g.fillStyle = "#fff"; g.textAlign = "center"; g.font = `800 ${r * 0.85}px system-ui, Arial`;
    g.fillText(name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase(), x, y + r * 0.3);
  }
  g.restore();
  g.lineWidth = 4; g.strokeStyle = "#fff"; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
}

// dir = +1: plate below the avatar (red, top half), -1: plate above the avatar (blue, bottom half) -> mirror images
function plate(g, text, x, y, color, dir, w = 152, size = 22) {
  g.save(); g.shadowColor = "#0008"; g.shadowBlur = 10;
  g.fillStyle = "#08162bee"; roundRect(g, x - w / 2, y - 17, w, 34, 9); g.fill(); g.restore();
  g.fillStyle = color; roundRect(g, x - w / 2, dir > 0 ? y + 11 : y - 17, w, 6, 3); g.fill();
  g.fillStyle = "#fff"; g.textAlign = "center"; g.font = `700 ${size}px system-ui, Arial`; g.fillText(text, x, y + (dir > 0 ? 7 : 9), w - 16);
}

function badge(g, text, x, y, color) {
  g.fillStyle = color; roundRect(g, x - 26, y - 12, 52, 24, 8); g.fill();
  g.fillStyle = "#fff"; g.textAlign = "center"; g.font = "800 16px system-ui, Arial"; g.fillText(text, x, y + 6);
}

function star(g, x, y, r = 17) {
  g.fillStyle = "#ffd000"; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#4a3500"; g.textAlign = "center"; g.font = `800 ${r * 1.26}px system-ui, Arial`; g.fillText("★", x, y + r * 0.42);
}

function goal(g, cx, y, up) {            // goal frame just outside the goal line (up = frame above the line)
  const w = 200, d = 26, top = up ? y - d : y;
  g.save(); g.fillStyle = "#ffffff22"; g.fillRect(cx - w / 2, top, w, d);
  g.strokeStyle = "#ffffff66"; g.lineWidth = 1.5;
  for (let i = 1; i < 10; i++) { g.beginPath(); g.moveTo(cx - w / 2 + (i * w) / 10, top); g.lineTo(cx - w / 2 + (i * w) / 10, top + d); g.stroke(); }
  g.strokeStyle = "#fff"; g.lineWidth = 6; g.lineJoin = "round"; g.beginPath();
  if (up) { g.moveTo(cx - w / 2, y); g.lineTo(cx - w / 2, top); g.lineTo(cx + w / 2, top); g.lineTo(cx + w / 2, y); }
  else { g.moveTo(cx - w / 2, y); g.lineTo(cx - w / 2, top + d); g.lineTo(cx + w / 2, top + d); g.lineTo(cx + w / 2, y); }
  g.stroke(); g.restore();
}

function drawPitch(g, y0, y1, MID, logo) {
  const bands = 18, bh = PH / bands;
  g.save(); roundRect(g, PX, PY, PW, PH, 18); g.clip();
  for (let i = 0; i < bands; i++) { g.fillStyle = i % 2 ? "#2a8a3e" : "#319a46"; g.fillRect(PX, PY + i * bh, PW, bh + 1); }
  const vg = g.createRadialGradient(PX + PW / 2, MID, 120, PX + PW / 2, MID, 800); vg.addColorStop(0, "#0000"); vg.addColorStop(1, "#00000066");
  g.fillStyle = vg; g.fillRect(PX, PY, PW, PH); g.restore();
  const x0 = PX + 30, x1 = PX + PW - 30, cx = PX + PW / 2;
  g.strokeStyle = "#ffffffcc"; g.lineWidth = 4;
  g.strokeRect(x0, y0, x1 - x0, y1 - y0);
  g.beginPath(); g.moveTo(x0, MID); g.lineTo(x1, MID); g.stroke();
  g.beginPath(); g.arc(cx, MID, 72, 0, Math.PI * 2); g.stroke();
  g.strokeRect(cx - 220, y0, 440, 190); g.strokeRect(cx - 220, y1 - 190, 440, 190);
  g.strokeRect(cx - 100, y0, 200, 110); g.strokeRect(cx - 100, y1 - 110, 200, 110);
  g.fillStyle = "#ffffffcc"; g.beginPath(); g.arc(cx, y0 + 150, 5, 0, Math.PI * 2); g.fill(); g.beginPath(); g.arc(cx, y1 - 150, 5, 0, Math.PI * 2); g.fill();
  goal(g, cx, y0, true); goal(g, cx, y1, false);
  if (logo) { g.save(); g.globalAlpha = 0.4; const h = 108, w = (h * logo.width) / logo.height; g.drawImage(logo, cx - w / 2, MID - h / 2, w, h); g.restore(); }
}

export async function drawLineup(day) {
  const hasPen = day.blue === day.red && day.bluePen != null && day.redPen != null;
  const { blue, red } = splitTeams(day);
  const A = { red: assign(red), blue: assign(blue) };
  const mom = day.players.filter((p) => p.mom).slice(0, 2);
  const [logo, ...loaded] = await Promise.all([getLogo(), ...day.players.map((p) => loadImg(p.photo))]);
  const imgs = new Map(day.players.map((p, i) => [p, loaded[i]]));

  const c = document.createElement("canvas"); c.width = Math.round(LW * SCALE); c.height = Math.round(LH * SCALE);
  const g = c.getContext("2d"); g.scale(SCALE, SCALE);

  const bg = g.createLinearGradient(0, 0, 0, LH); bg.addColorStop(0, NAVY); bg.addColorStop(1, "#0a2418");
  g.fillStyle = bg; g.fillRect(0, 0, LW, LH);

  // header: crest on the left, title (two colours) and a smaller date centred in the rest
  const lh = 132, lw = logo ? (lh * logo.width) / logo.height : 0;
  if (logo) g.drawImage(logo, 28, (HEAD - 5 - lh) / 2, lw, lh);
  const tx0 = logo ? 28 + lw + 20 : 28, tcx = (tx0 + LW - 28) / 2;
  g.textAlign = "left"; g.font = "900 46px system-ui, Arial";
  const t1 = "MORNING BLASTERS ", t2 = "MATCH LINEUP", w1 = g.measureText(t1).width, w2 = g.measureText(t2).width, hx = tcx - (w1 + w2) / 2;
  g.fillStyle = "#fff"; g.fillText(t1, hx, 72); g.fillStyle = ORANGE; g.fillText(t2, hx + w1, 72);
  g.textAlign = "center"; g.fillStyle = "#b9c9da"; g.font = "600 26px system-ui, Arial";
  g.fillText(new Date(day.date).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).toUpperCase(), tcx, 114);
  g.fillStyle = ORANGE; g.fillRect(0, HEAD - 5, LW, 5);

  // pitch
  const y0 = PY + 30, y1 = PY + PH - 30, MID = (y0 + y1) / 2;
  drawPitch(g, y0, y1, MID, logo);
  const R = 50;
  for (const team of ["red", "blue"]) {
    const t = TEAM[team], dir = team === "red" ? 1 : -1;          // dir = direction towards the centre line
    for (const pos of POS) {
      const p = A[team].slots[pos]; if (!p) continue;
      const x = PX + (team === "blue" ? FX[pos] : 1 - FX[pos]) * PW;
      const y = team === "red" ? y0 + DIST[pos] : y1 - DIST[pos];
      drawAvatar(g, imgs.get(p), nameOf(p), x, y, R, t.main, t.dark);
      badge(g, pos, x - 40, y - dir * 42, t.main);
      if (p.mom) star(g, x + 42, y - dir * 40);
      plate(g, nameOf(p), x, y + dir * (R + 26), t.main, dir);
    }
  }

  // right column: Red subs (top) | Score + MOM (centred on pitch MID) | Blue subs (bottom)
  // Every player photo across pitch, MOM, and subs uses the same radius (R = 42) and team-colour ring.
  const teamOf = (p) => (blue.includes(p) ? "blue" : "red");
  const card = (top, h) => { g.fillStyle = "#ffffff12"; roundRect(g, CX, top, CW, h, 20); g.fill(); };
  const headline = (text, top, color) => { g.textAlign = "center"; g.fillStyle = color; g.font = "800 22px system-ui, Arial"; g.fillText(text, CX + CW / 2, top + 36); };
  const person = (p, cx, top, team) => {          // photo with name underneath
    const t = TEAM[team], cy = top + 57;
    drawAvatar(g, imgs.get(p), nameOf(p), cx, cy, R, t.main, t.dark);
    if (p.mom) star(g, cx + 42, cy - 40);
    g.fillStyle = "#fff"; g.textAlign = "center"; g.font = "600 22px system-ui, Arial"; g.fillText(nameOf(p), cx, top + 138, 168);
  };

  // Helper to size & draw a 2-column substitute card (up to 4 players = 2 rows)
  const ITEM = 150;
  const subHeight = (list) => (list.length ? 60 + Math.ceil(Math.min(4, list.length) / 2) * ITEM + 8 : 0);
  const drawSubCard = (tm, top, h) => {
    const list = A[tm].subs.slice(0, 4);
    if (!list.length) return;
    const t = TEAM[tm];
    card(top, h);
    headline(`${t.name} SUBSTITUTES`, top, t.main);
    list.forEach((p, i) => {
      const row = Math.floor(i / 2), isLastSingle = i === list.length - 1 && i % 2 === 0;
      const cx = isLastSingle ? CX + CW / 2 : CX + CW * (i % 2 ? 0.73 : 0.27);
      person(p, cx, top + 58 + row * ITEM, tm);
    });
  };

  const hRedSub = subHeight(A.red.subs);
  const hBlueSub = subHeight(A.blue.subs);
  const hScore = 252;
  const hMom = mom.length ? 218 : 0;
  const centerGap = hMom ? 24 : 0;
  const hCenter = hScore + centerGap + hMom;

  // Concentrate Score + MOM around the pitch centre line (MID), clamped safely between the sub cards
  const minCenterY = PY + (hRedSub ? hRedSub + 20 : 0);
  const maxCenterY = PY + PH - (hBlueSub ? hBlueSub + 20 : 0) - hCenter;
  const yScore = Math.max(minCenterY, Math.min(maxCenterY, MID - hCenter / 2));
  const yMom = yScore + hScore + centerGap;

  // 1. Red substitutes (top)
  drawSubCard("red", PY, hRedSub);

  // 2. Score (centre-top) – red on top, blue below; symmetric right margin matching left inset
  card(yScore, hScore);
  headline(hasPen ? "FULL TIME · PENALTIES" : "FULL TIME", yScore, ORANGE);
  [
    ["red", day.red, day.redPen],
    ["blue", day.blue, day.bluePen],
  ].forEach(([team, goals, pen], i) => {
    const t = TEAM[team];
    const yy = yScore + 52 + i * 96;
    const boxX = CX + 14;
    const boxW = CW - 28;
    const sidePad = 24;
    const rightEdge = boxX + boxW - sidePad;

    const gr = g.createLinearGradient(boxX, 0, boxX + boxW, 0);
    gr.addColorStop(0, t.main);
    gr.addColorStop(1, t.dark);
    g.fillStyle = gr;
    roundRect(g, boxX, yy, boxW, 86, 16);
    g.fill();

    // Team label on left (24px inset)
    g.fillStyle = "#fff";
    g.textAlign = "left";
    g.font = "800 30px system-ui, Arial";
    g.fillText(t.name, boxX + sidePad, yy + 54);

    // Score on right (24px right margin, aligned vertically across rows)
    const goalText = String(goals);
    g.fillStyle = "#fff";

    if (hasPen && pen != null) {
      const penText = `(${pen})`;
      const gap = 10;

      g.font = "800 32px system-ui, Arial";
      const penW = g.measureText(penText).width;
      const penX = rightEdge - penW;

      g.textAlign = "left";
      g.fillText(penText, penX, yy + 62);

      g.textAlign = "right";
      g.font = "900 66px system-ui, Arial";
      g.fillText(goalText, penX - gap, yy + 65);
    } else {
      g.textAlign = "right";
      g.font = "900 66px system-ui, Arial";
      g.fillText(goalText, rightEdge, yy + 65);
    }
  });

  // 3. Man of the Match (centre-bottom)
  if (hMom) {
    card(yMom, hMom);
    headline("MAN OF THE MATCH", yMom, "#ffd000");
    mom.forEach((p, i) => person(p, mom.length === 1 ? CX + CW / 2 : CX + CW * (i ? 0.73 : 0.27), yMom + 58, teamOf(p)));
  }

  // 4. Blue substitutes (bottom)
  drawSubCard("blue", PY + PH - hBlueSub, hBlueSub);

  g.fillStyle = "#9fb3c8"; g.textAlign = "center"; g.font = "500 22px system-ui, Arial";
  g.fillText("ACM SPORTS ACADEMY  ·  https://tinyurl.com/Morning-Blasters", LW / 2, LH - 14);
  return c;
}

export async function drawPlayerCard(p, { photo, label: monthLabel, rank } = {}) {
  const S = 1080, c = document.createElement("canvas"); c.width = S; c.height = S;
  const g = c.getContext("2d");
  const bg = g.createLinearGradient(0, 0, S, S); bg.addColorStop(0, "#1f8a3b"); bg.addColorStop(1, "#0d2b1a");
  g.fillStyle = bg; g.fillRect(0, 0, S, S);
  const logo = await getLogo();
  if (logo) { const lh = 150, lw = (lh * logo.width) / logo.height; g.drawImage(logo, S / 2 - lw / 2, 14, lw, lh); }
  g.textAlign = "left"; g.fillStyle = "#ffb15c"; g.font = "800 34px system-ui, Arial"; g.fillText((monthLabel ?? "").toUpperCase(), 50, 80);
  g.textAlign = "right"; g.fillStyle = "#cfe"; g.font = "600 26px system-ui, Arial"; g.fillText("PLAYER CARD", S - 50, 80);
  g.textAlign = "center"; g.fillStyle = "#fff";
  // photo
  const cx = S / 2, cy = 345, r = 150, img = await loadImg(photo);
  g.save(); g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.clip();
  if (img) { const s = Math.max(2 * r / img.width, 2 * r / img.height); g.drawImage(img, cx - img.width * s / 2, cy - img.height * s / 2, img.width * s, img.height * s); }
  else { g.fillStyle = "#ffffff22"; g.fillRect(cx - r, cy - r, 2 * r, 2 * r); g.fillStyle = "#fff"; g.font = "800 120px system-ui"; g.fillText(p.name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase(), cx, cy + 42); }
  g.restore(); g.lineWidth = 8; g.strokeStyle = "#ffd000"; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
  g.fillStyle = "#fff"; g.font = "800 60px system-ui, Arial"; g.fillText(p.name, S / 2, 560, 960);
  if (p.rating != null) {
    g.fillStyle = "#ffd000"; g.font = "800 130px system-ui, Arial"; g.fillText(p.rating.toFixed(2), S / 2, 700);
    g.fillStyle = "#cfe"; g.font = "500 28px system-ui, Arial"; g.fillText("RATING / 10" + (rank ? `  ·  RANK #${rank}` : ""), S / 2, 745);
  } else { g.fillStyle = "#cfe"; g.font = "500 32px system-ui, Arial"; g.fillText("Not rated this month (below minimum days)", S / 2, 690); }
  const n = (v) => (Number.isInteger(v) ? v : v.toFixed(1));
  const stats = [["PLAYED", n(p.played)], ["WON", n(p.won)], ["DRAW", n(p.tie)], ["LOST", n(p.lost)], ["MOM", n(p.mom)]];
  const bw = 188, gap = 14, x0 = (S - (stats.length * bw + (stats.length - 1) * gap)) / 2;
  stats.forEach(([k, v], i) => {
    const bx = x0 + bw / 2 + i * (bw + gap), y = 800;
    g.fillStyle = "#ffffff1a"; g.beginPath(); g.roundRect(bx - bw / 2, y, bw, 170, 24); g.fill();
    g.fillStyle = "#fff"; g.font = "800 72px system-ui, Arial"; g.fillText(v, bx, y + 88);
    g.fillStyle = "#cfe"; g.font = "600 24px system-ui, Arial"; g.fillText(k, bx, y + 140);
  });
  g.fillStyle = "#cfe"; g.font = "500 26px system-ui, Arial"; g.fillText("ACM Sports Academy · https://tinyurl.com/Morning-Blasters", S / 2, 1035);
  return c;
}

export async function drawFundImage(kind, payload = {}) {
  const {
    cur,
    prevBalance = 0,
    ft = 0,
    ht = 0,
    free = 0,
    collection = 0,
    surplus = 0,
    inHand = 0,
    pendingList = [],
    extraList = [],
    asOf = "",
    ftFee = 50,
    htFee = 30,
    groundFee = 1400,
  } = payload;

  const rs = (v) => (v < 0 ? "-₹" : "₹") + Math.abs(v).toLocaleString("en-IN");
  const absRs = (v) => "₹" + Math.abs(v).toLocaleString("en-IN");
  const dayFmt = (d) => new Date(d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

  const W = 900, pad = 36;
  const rrect = (ctx, x, y, w, h, r) => {
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h);
  };

  if (kind === "overall") {
    if (!cur) return null;
    const rows = [
      ["Previous Committee Balance", rs(prevBalance), "#e8eef3"],
      [`Daily Collection (${ft} FT×₹${ftFee} + ${ht} HT×₹${htFee}${free ? ` · ${free} Free` : ""})`, `+${absRs(collection)}`, "#34d399"],
      ["Ground Fee", `-${absRs(groundFee)}`, "#f87171"],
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
    ctx.fillText(`COMMITTEE FUND DETAILS  ·  ${dayFmt(cur.date).toUpperCase()}`, W / 2, 90);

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

    // Multi-styled footer (User side style)
    const prefix = "💰 Players' Extra Money (kept separate): ";
    const amount = absRs(cur.advance);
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

    ctx.fillStyle = "#9aa7b2"; ctx.font = "600 18px system-ui, sans-serif";
    ctx.fillText(prefix, fx, fy); fx += prefixW;

    ctx.fillStyle = "#34d399"; ctx.font = "800 19px system-ui, sans-serif";
    ctx.fillText(amount, fx, fy); fx += amountW;

    ctx.fillStyle = "#9aa7b2"; ctx.font = "600 18px system-ui, sans-serif";
    ctx.fillText(sep, fx, fy); fx += sepW;

    ctx.fillStyle = "#6b7885"; ctx.font = "500 16px system-ui, sans-serif";
    ctx.fillText(brand, fx, fy);
    ctx.restore();

    return cv;
  }

  // Pending or Extra Paid player list image
  const isPend = kind === "pending";
  const byWarnAndAmt = (a, b) =>
    (b.warning_level ?? 0) - (a.warning_level ?? 0) || a.balance - b.balance;

  const list = (isPend ? pendingList : extraList)
    .slice()
    .sort((a, b) => (isPend ? byWarnAndAmt(a, b) : b.balance - a.balance));
  const total = Math.abs(list.reduce((t, x) => t + x.balance, 0));

  const imgEntries = await Promise.all(list.map(async (x) => [x.name, await loadImg(x.photo || x.photo_url)]));
  const imgMap = Object.fromEntries(imgEntries);

  const accent = isPend ? "#ef4444" : "#22c55e";
  const rowH = 66;
  const H = 192 + Math.max(list.length, 1) * rowH + 110;

  const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const ctx = cv.getContext("2d");
  ctx.fillStyle = "#0f1720"; ctx.fillRect(0, 0, W, H);

  const asOfDateTxt = asOf ? `AS OF ${dayFmt(asOf).toUpperCase()}  ·  ` : "";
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

  const subBrand = "ACM SPORTS ACADEMY";
  ctx.save();
  ctx.textAlign = "left";
  ctx.font = "600 17px system-ui, sans-serif";
  const datePartW = ctx.measureText(asOfDateTxt).width;
  ctx.font = "500 15px system-ui, sans-serif";
  const subBrandW = ctx.measureText(subBrand).width;

  let sx = W / 2 - (datePartW + subBrandW) / 2;
  ctx.fillStyle = "rgba(255,255,255,0.88)"; ctx.font = "600 17px system-ui, sans-serif";
  ctx.fillText(asOfDateTxt, sx, 124); sx += datePartW;
  ctx.fillStyle = "rgba(255,255,255,0.62)"; ctx.font = "500 15px system-ui, sans-serif";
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

