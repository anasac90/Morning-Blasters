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
  const hScore = hasPen ? 276 : 252;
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

  // 2. Score (centre-top) – red on top, blue below; penalty score beside regular score in brackets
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
    const rightEdge = boxX + boxW - 22;

    const gr = g.createLinearGradient(boxX, 0, boxX + boxW, 0);
    gr.addColorStop(0, t.main);
    gr.addColorStop(1, t.dark);
    g.fillStyle = gr;
    roundRect(g, boxX, yy, boxW, 86, 16);
    g.fill();

    // Team label on left
    g.fillStyle = "#fff";
    g.textAlign = "left";
    g.font = "800 30px system-ui, Arial";
    g.fillText(t.name, boxX + 24, yy + 54);

    // Score on right: regular score large + optional "(pen)" smaller right beside it
    const goalText = String(goals);
    g.font = "900 66px system-ui, Arial";
    const goalW = g.measureText(goalText).width;

    if (hasPen && pen != null) {
      const penText = ` (${pen})`;
      g.font = "800 34px system-ui, Arial";
      const penW = g.measureText(penText).width;
      const totalScoreW = goalW + penW;
      const goalStartX = rightEdge - totalScoreW;

      g.textAlign = "left";
      g.fillStyle = "#fff";
      g.font = "900 66px system-ui, Arial";
      g.fillText(goalText, goalStartX, yy + 65);

      g.fillStyle = "#ffd000";
      g.font = "800 34px system-ui, Arial";
      g.fillText(penText, goalStartX + goalW, yy + 62);
    } else {
      g.textAlign = "right";
      g.fillStyle = "#fff";
      g.font = "900 66px system-ui, Arial";
      g.fillText(goalText, rightEdge, yy + 65);
    }
  });

  if (hasPen) {
    g.textAlign = "center";
    g.fillStyle = "#ffd000";
    g.font = "700 17px system-ui, Arial";
    g.fillText("( ) = Penalty Shootout", CX + CW / 2, yScore + hScore - 8);
  }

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
