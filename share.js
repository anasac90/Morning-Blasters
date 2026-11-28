// Image generation (lineup + player card) with <canvas>, and WhatsApp-friendly sharing.

export function splitTeams(day) {
  // Live data has p.team; old Excel data only has WON/LOS, so use the higher score.
  const blueWon = day.blue >= day.red;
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
  const { blue, red } = splitTeams(day);
  const A = { red: assign(red), blue: assign(blue) };
  const mom = day.players.filter((p) => p.mom).slice(0, 2);
  const [logo, ...loaded] = await Promise.all([getLogo(), ...day.players.map((p) => loadImg(p.photo))]);
  const imgs = new Map(day.players.map((p, i) => [p, loaded[i]]));

  const c = document.createElement("canvas"); c.width = Math.round(LW * SCALE); c.height = Math.round(LH * SCALE);
  const g = c.getContext("2d"); g.scale(SCALE, SCALE);

  const bg = g.createLinearGradient(0, 0, 0, LH); bg.addColorStop(0, NAVY); bg.addColorStop(1, "#0a2418");
  g.fillStyle = bg; g.fillRect(0, 0, LW, LH);

  // header: title on one line (two colours), date smaller underneath
  g.textAlign = "left"; g.font = "900 46px system-ui, Arial";
  const t1 = "MORNING BLASTERS ", t2 = "MATCH LINEUP", w1 = g.measureText(t1).width, w2 = g.measureText(t2).width, hx = (LW - w1 - w2) / 2;
  g.fillStyle = "#fff"; g.fillText(t1, hx, 72); g.fillStyle = ORANGE; g.fillText(t2, hx + w1, 72);
  g.textAlign = "center"; g.fillStyle = "#b9c9da"; g.font = "600 26px system-ui, Arial";
  g.fillText(new Date(day.date).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).toUpperCase(), LW / 2, 114);
  g.fillStyle = ORANGE; g.fillRect(0, HEAD - 5, LW, 5);

  // pitch
  const y0 = PY + 30, y1 = PY + PH - 30, MID = (y0 + y1) / 2;
  drawPitch(g, y0, y1, MID, logo);
  const R = 42;
  for (const team of ["red", "blue"]) {
    const t = TEAM[team], dir = team === "red" ? 1 : -1;          // dir = direction towards the centre line
    for (const pos of POS) {
      const p = A[team].slots[pos]; if (!p) continue;
      const x = PX + (team === "blue" ? FX[pos] : 1 - FX[pos]) * PW;
      const y = team === "red" ? y0 + DIST[pos] : y1 - DIST[pos];
      drawAvatar(g, imgs.get(p), nameOf(p), x, y, R, t.main, t.dark);
      badge(g, pos, x - 34, y - dir * 36, t.main);
      if (p.mom) star(g, x + 36, y - dir * 34);
      plate(g, nameOf(p), x, y + dir * (R + 28), t.main, dir);
    }
  }

  // right column: score | man of the match | crest | substitutes (anchored to the bottom)
  const G = 26, COL_BOTTOM = PY + PH;
  let y = PY;
  const card = (top, h) => { g.fillStyle = "#ffffff12"; roundRect(g, CX, top, CW, h, 20); g.fill(); };
  // score - red on top, blue below (same order as the pitch)
  card(y, 252);
  g.textAlign = "center"; g.fillStyle = ORANGE; g.font = "800 22px system-ui, Arial"; g.fillText("FULL TIME", CX + CW / 2, y + 36);
  [["red", day.red], ["blue", day.blue]].forEach(([team, goals], i) => {
    const t = TEAM[team], yy = y + 52 + i * 96, gr = g.createLinearGradient(CX + 14, 0, CX + CW - 14, 0);
    gr.addColorStop(0, t.main); gr.addColorStop(1, t.dark);
    g.fillStyle = gr; roundRect(g, CX + 14, yy, CW - 28, 86, 16); g.fill();
    g.fillStyle = "#fff"; g.textAlign = "left"; g.font = "800 32px system-ui, Arial"; g.fillText(t.name, CX + 34, yy + 55);
    g.textAlign = "right"; g.font = "900 70px system-ui, Arial"; g.fillText(String(goals), CX + CW - 34, yy + 66);
  });
  y += 252;
  // man of the match
  if (mom.length) y += G;
  mom.forEach((p, i) => {
    const gr = g.createLinearGradient(CX, y, CX + CW, y); gr.addColorStop(0, "#5a4300"); gr.addColorStop(0.5, "#b88a00"); gr.addColorStop(1, "#5a4300");
    g.fillStyle = gr; roundRect(g, CX, y, CW, 150, 20); g.fill();
    drawAvatar(g, imgs.get(p), nameOf(p), CX + 72, y + 75, 50, "#ffd000", "#5a4300");
    g.textAlign = "left"; g.fillStyle = "#ffe680"; g.font = "800 18px system-ui, Arial"; g.fillText("★ MAN OF THE MATCH", CX + 138, y + 62, CW - 150);
    g.fillStyle = "#fff"; g.font = "900 34px system-ui, Arial"; g.fillText(nameOf(p), CX + 138, y + 104, CW - 150);
    y += 150 + (i < mom.length - 1 ? 14 : 0);
  });
  const topEnd = y;
  // substitutes - card sits at the very bottom of the column
  const subTeams = ["red", "blue"].filter((tm) => A[tm].subs.length);
  const subsH = subTeams.length ? 20 + subTeams.reduce((t, tm) => t + 40 + Math.min(4, A[tm].subs.length) * 56 + 8, 0) : 0;
  if (subsH) {
    let yy = COL_BOTTOM - subsH; card(yy, subsH); yy += 20;
    for (const tm of subTeams) {
      const t = TEAM[tm];
      g.textAlign = "left"; g.fillStyle = t.main; g.font = "800 20px system-ui, Arial"; g.fillText(`${t.name} SUBSTITUTES`, CX + 20, yy + 20);
      yy += 40;
      A[tm].subs.slice(0, 4).forEach((p) => {
        drawAvatar(g, imgs.get(p), nameOf(p), CX + 48, yy + 22, 22, t.main, t.dark);
        if (p.mom) star(g, CX + 66, yy + 6, 11);
        g.fillStyle = "#fff"; g.textAlign = "left"; g.font = "600 24px system-ui, Arial"; g.fillText(nameOf(p), CX + 86, yy + 30, CW - 100);
        yy += 56;
      });
      yy += 8;
    }
  }
  // crest in the free space between the top sections and the substitutes
  const freeTop = topEnd + G, freeBottom = (subsH ? COL_BOTTOM - subsH : COL_BOTTOM) - G, free = freeBottom - freeTop;
  if (logo && free >= 110) {
    const lh = Math.min(220, free), lw = (lh * logo.width) / logo.height;
    g.drawImage(logo, CX + (CW - lw) / 2, freeTop + (free - lh) / 2, lw, lh);
  }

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
  const stats = [["PLAYED", n(p.played)], ["WON", n(p.won)], ["LOST", n(p.lost)], ["MOM", n(p.mom)]];
  stats.forEach(([k, v], i) => {
    const x = 150 + i * 260, y = 800;
    g.fillStyle = "#ffffff1a"; g.beginPath(); g.roundRect(x - 110, y, 220, 170, 24); g.fill();
    g.fillStyle = "#fff"; g.font = "800 80px system-ui, Arial"; g.fillText(v, x, y + 90);
    g.fillStyle = "#cfe"; g.font = "600 26px system-ui, Arial"; g.fillText(k, x, y + 140);
  });
  g.fillStyle = "#cfe"; g.font = "500 26px system-ui, Arial"; g.fillText("ACM Sports Academy · https://tinyurl.com/Morning-Blasters", S / 2, 1035);
  return c;
}
