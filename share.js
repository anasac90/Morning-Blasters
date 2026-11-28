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
   Fixed 9:16 portrait. Drawn in a 1080x1920 coordinate space and rendered at 4/3 scale = 1440x2560 (HD).
   Top: header + pitch with both lineups. Bottom: score, Man of the Match, substitutes. */
const POS = ["GK", "LWB", "CB", "RWB", "LF", "RF"];
const LW = 1080, LH = 1920, SCALE = 4 / 3, HEAD = 170;
const TEAM = { blue: { main: "#3b6cff", dark: "#142a73", name: "BLUE" }, red: { main: "#ff4757", dark: "#6e1220", name: "RED" } };
const NAVY = "#08162b", ORANGE = "#ff7a00";
const nameOf = (p) => p.nick || p.name;

// x as a fraction of the width, as seen by the team's own players. The team attacks "up" in the picture
// (blue, bottom); red attacks "down", so its left/right are mirrored: LWB faces the opposite RWB.
const FX = { GK: 0.5, CB: 0.5, LWB: 0.158, RWB: 0.842, LF: 0.32, RF: 0.68 };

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
  g.save(); g.shadowColor = "#000b"; g.shadowBlur = 20; g.shadowOffsetY = 5;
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

function plate(g, text, x, y, color, w = 190, size = 24) {
  g.save(); g.shadowColor = "#0008"; g.shadowBlur = 10;
  g.fillStyle = "#08162bee"; roundRect(g, x - w / 2, y - 18, w, 36, 10); g.fill(); g.restore();
  g.fillStyle = color; roundRect(g, x - w / 2, y + 12, w, 6, 3); g.fill();
  g.fillStyle = "#fff"; g.textAlign = "center"; g.font = `700 ${size}px system-ui, Arial`; g.fillText(text, x, y + 8, w - 20);
}

function badge(g, text, x, y, color) {
  g.fillStyle = color; roundRect(g, x - 27, y - 13, 54, 26, 8); g.fill();
  g.fillStyle = "#fff"; g.textAlign = "center"; g.font = "800 17px system-ui, Arial"; g.fillText(text, x, y + 6);
}

function star(g, x, y, r = 18) {
  g.fillStyle = "#ffd000"; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#4a3500"; g.textAlign = "center"; g.font = `800 ${r * 1.26}px system-ui, Arial`; g.fillText("★", x, y + r * 0.42);
}

function goal(g, cx, y, up) {            // goal frame just outside the goal line; up = frame above the line
  const w = 220, d = 30, top = up ? y - d : y;
  g.save(); g.fillStyle = "#ffffff22"; g.fillRect(cx - w / 2, top, w, d);
  g.strokeStyle = "#ffffff66"; g.lineWidth = 1.5;
  for (let i = 1; i < 11; i++) { g.beginPath(); g.moveTo(cx - w / 2 + (i * w) / 11, top); g.lineTo(cx - w / 2 + (i * w) / 11, top + d); g.stroke(); }
  for (let j = 1; j < 3; j++) { g.beginPath(); g.moveTo(cx - w / 2, top + (j * d) / 3); g.lineTo(cx + w / 2, top + (j * d) / 3); g.stroke(); }
  g.strokeStyle = "#fff"; g.lineWidth = 6; g.lineJoin = "round"; g.beginPath();
  if (up) { g.moveTo(cx - w / 2, y); g.lineTo(cx - w / 2, top); g.lineTo(cx + w / 2, top); g.lineTo(cx + w / 2, y); }
  else { g.moveTo(cx - w / 2, y); g.lineTo(cx - w / 2, top + d); g.lineTo(cx + w / 2, top + d); g.lineTo(cx + w / 2, y); }
  g.stroke(); g.restore();
}

function drawPitch(g, PT, PB, y0, y1, MID, logo) {
  const bands = 16, bh = (PB - PT) / bands;
  for (let i = 0; i < bands; i++) { g.fillStyle = i % 2 ? "#2a8a3e" : "#319a46"; g.fillRect(0, PT + i * bh, LW, bh + 1); }
  const vg = g.createRadialGradient(LW / 2, MID, 150, LW / 2, MID, 900); vg.addColorStop(0, "#0000"); vg.addColorStop(1, "#00000066");
  g.fillStyle = vg; g.fillRect(0, PT, LW, PB - PT);
  g.strokeStyle = "#ffffffcc"; g.lineWidth = 4;
  g.strokeRect(40, y0, LW - 80, y1 - y0);
  g.beginPath(); g.moveTo(40, MID); g.lineTo(LW - 40, MID); g.stroke();
  g.beginPath(); g.arc(LW / 2, MID, 82, 0, Math.PI * 2); g.stroke();
  g.strokeRect(290, y0, 500, 175); g.strokeRect(290, y1 - 175, 500, 175);
  g.strokeRect(400, y0, 280, 112); g.strokeRect(400, y1 - 112, 280, 112);
  g.fillStyle = "#ffffffcc"; g.beginPath(); g.arc(LW / 2, y0 + 130, 5, 0, Math.PI * 2); g.fill(); g.beginPath(); g.arc(LW / 2, y1 - 130, 5, 0, Math.PI * 2); g.fill();
  goal(g, LW / 2, y0, true); goal(g, LW / 2, y1, false);
  if (logo) { g.save(); g.globalAlpha = 0.4; const h = 120, w = (h * logo.width) / logo.height; g.drawImage(logo, LW / 2 - w / 2, MID - h / 2, w, h); g.restore(); }
}

export async function drawLineup(day) {
  const { blue, red } = splitTeams(day);
  const A = { red: assign(red), blue: assign(blue) };
  const anySubs = A.red.subs.length > 0 || A.blue.subs.length > 0;
  const mom = day.players.filter((p) => p.mom).slice(0, 2);
  const [logo, ...loaded] = await Promise.all([getLogo(), ...day.players.map((p) => loadImg(p.photo))]);
  const imgs = new Map(day.players.map((p, i) => [p, loaded[i]]));

  const c = document.createElement("canvas"); c.width = Math.round(LW * SCALE); c.height = Math.round(LH * SCALE);
  const g = c.getContext("2d"); g.scale(SCALE, SCALE);

  // layout: header | pitch | score | MOM | subs | footer  (always exactly 1080x1920 = 9:16)
  const GAP = 12, FOOT = 64;
  const panels = [["score", 150], ...(mom.length ? [["mom", 190]] : []), ...(anySubs ? [["subs", 200]] : [])];
  const PB = LH - FOOT - panels.reduce((t, [, h]) => t + h + GAP, 0), PT = HEAD;
  const y0 = PT + 34, y1 = PB - 34, MID = (y0 + y1) / 2, hh = (y1 - y0) / 2;

  const bg = g.createLinearGradient(0, 0, 0, LH); bg.addColorStop(0, NAVY); bg.addColorStop(1, "#0a2418");
  g.fillStyle = bg; g.fillRect(0, 0, LW, LH);

  // header with logo
  const lh = 150, lw = logo ? (lh * logo.width) / logo.height : 0;
  if (logo) g.drawImage(logo, 34, 10, lw, lh);
  const tx = 34 + lw + 26;
  g.textAlign = "left"; g.fillStyle = ORANGE; g.font = "800 32px system-ui, Arial"; g.fillText("MATCH LINEUP", tx, 62);
  g.fillStyle = "#fff"; g.font = "800 38px system-ui, Arial";
  g.fillText(new Date(day.date).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).toUpperCase(), tx, 112, LW - tx - 30);
  g.fillStyle = "#9fb3c8"; g.font = "500 26px system-ui, Arial"; g.fillText("ACM SPORTS ACADEMY  ·  6-A-SIDE", tx, 150);
  g.fillStyle = ORANGE; g.fillRect(0, HEAD - 5, LW, 5);

  drawPitch(g, PT, PB, y0, y1, MID, logo);

  // players
  const R = 44, cbD = Math.max(255, 0.43 * hh), D = { GK: 98, CB: cbD, LWB: cbD + 48, RWB: cbD + 48, LF: 0.76 * hh, RF: 0.76 * hh };
  for (const team of ["red", "blue"]) {
    const t = TEAM[team], { slots } = A[team];
    for (const pos of POS) {
      const p = slots[pos]; if (!p) continue;
      const fx = team === "blue" ? FX[pos] : 1 - FX[pos];            // red is mirrored: it faces the other way
      const x = fx * LW, y = team === "red" ? y0 + D[pos] : y1 - D[pos];
      drawAvatar(g, imgs.get(p), nameOf(p), x, y, R, t.main, t.dark);
      badge(g, pos, x - 38, y - 40, t.main);
      if (p.mom) star(g, x + 40, y - 38);
      plate(g, nameOf(p), x, y + R + 30, t.main);
    }
  }

  // lower panels
  let y = PB + GAP;
  for (const [kind, h] of panels) {
    if (kind === "score") {
      g.fillStyle = "#ffffff10"; roundRect(g, 30, y, LW - 60, h, 24); g.fill();
      g.textAlign = "center"; g.fillStyle = ORANGE; g.font = "800 24px system-ui, Arial"; g.fillText("FULL TIME", LW / 2, y + 34);
      for (const [team, x] of [["blue", 54], ["red", 686]]) {
        const t = TEAM[team], gr = g.createLinearGradient(x, 0, x + 340, 0);
        gr.addColorStop(0, team === "blue" ? t.main : t.dark); gr.addColorStop(1, team === "blue" ? t.dark : t.main);
        g.fillStyle = gr; roundRect(g, x, y + 46, 340, 86, 18); g.fill();
        g.fillStyle = "#fff"; g.font = "800 38px system-ui, Arial"; g.textAlign = team === "blue" ? "left" : "right";
        g.fillText(t.name, team === "blue" ? x + 28 : x + 312, y + 103);
      }
      g.textAlign = "center"; g.fillStyle = "#fff"; g.font = "900 92px system-ui, Arial";
      g.textAlign = "right"; g.fillText(`${day.blue}`, LW / 2 - 34, y + 124);
      g.textAlign = "center"; g.fillText(":", LW / 2, y + 117);
      g.textAlign = "left"; g.fillText(`${day.red}`, LW / 2 + 34, y + 124);
    } else if (kind === "mom") {
      const gr = g.createLinearGradient(0, y, LW, y); gr.addColorStop(0, "#5a4300"); gr.addColorStop(0.5, "#b88a00"); gr.addColorStop(1, "#5a4300");
      g.fillStyle = gr; roundRect(g, 30, y, LW - 60, h, 24); g.fill();
      const colW = (LW - 60) / mom.length;
      mom.forEach((p, i) => {
        const cx = 30 + i * colW + 96, cy = y + h / 2;
        drawAvatar(g, imgs.get(p), nameOf(p), cx, cy, 62, "#ffd000", "#5a4300");
        g.textAlign = "left"; g.fillStyle = "#ffe680"; g.font = "800 24px system-ui, Arial"; g.fillText("★ MAN OF THE MATCH", cx + 82, cy - 20, colW - 190);
        g.fillStyle = "#fff"; g.font = "900 " + (mom.length > 1 ? 36 : 46) + "px system-ui, Arial"; g.fillText(nameOf(p), cx + 82, cy + 30, colW - 190);
      });
    } else {
      g.fillStyle = "#ffffff10"; roundRect(g, 30, y, LW - 60, h, 24); g.fill();
      for (const [team, x0] of [["red", 60], ["blue", 570]]) {
        const subs = A[team].subs.slice(0, 4), t = TEAM[team];
        g.textAlign = "left"; g.fillStyle = t.main; g.font = "800 24px system-ui, Arial"; g.fillText(`${t.name} SUBSTITUTES`, x0, y + 46);
        subs.forEach((p, i) => {
          const x = x0 + 40 + i * 118, yy = y + 108;
          drawAvatar(g, imgs.get(p), nameOf(p), x, yy, 32, t.main, t.dark);
          if (p.mom) star(g, x + 27, yy - 27, 14);
          g.fillStyle = "#fff"; g.textAlign = "center"; g.font = "600 19px system-ui, Arial"; g.fillText(nameOf(p), x, yy + 58, 108);
        });
      }
    }
    y += h + GAP;
  }
  g.fillStyle = "#9fb3c8"; g.textAlign = "center"; g.font = "500 22px system-ui, Arial";
  g.fillText("ACM SPORTS ACADEMY  ·  anasac90.github.io/Morning-Blasters", LW / 2, LH - 26);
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
  g.fillStyle = "#cfe"; g.font = "500 26px system-ui, Arial"; g.fillText("ACM Sports Academy · anasac90.github.io/Morning-Blasters", S / 2, 1035);
  return c;
}
