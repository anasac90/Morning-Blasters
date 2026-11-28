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

export async function shareCanvas(canvas, filename, title = "Morning Blasters") {
  const blob = await new Promise((r) => canvas.toBlob(r, "image/png"));
  const file = new File([blob], filename, { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title }); return; } catch (e) { if (e.name === "AbortError") return; }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* ---------- Lineup image (eFootball / PES style) ---------- */
const POS = ["GK", "LWB", "CB", "RWB", "LF", "RF"];
// Slots for the RED team on the top half; blue is mirrored to the bottom half.
const W = 1080, PT = 290, PB = 1590, MID = 940;
const SLOT = { GK: [540, 415], LWB: [190, 590], CB: [540, 590], RWB: [890, 590], LF: [340, 760], RF: [740, 760] };
const TEAM = { blue: { main: "#3b6cff", dark: "#142a73", name: "BLUE" }, red: { main: "#ff4757", dark: "#6e1220", name: "RED" } };
const nameOf = (p) => p.nick || p.name;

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

function roundRect(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }

function drawAvatar(g, img, name, x, y, r, color, dark) {
  g.save(); g.shadowColor = "#000b"; g.shadowBlur = 22; g.shadowOffsetY = 6;
  g.fillStyle = color; g.beginPath(); g.arc(x, y, r + 8, 0, Math.PI * 2); g.fill(); g.restore();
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

function plate(g, text, x, y, color, w = 210, size = 25) {
  g.save(); g.shadowColor = "#0008"; g.shadowBlur = 10;
  g.fillStyle = "#0b1320ee"; roundRect(g, x - w / 2, y - 19, w, 38, 10); g.fill(); g.restore();
  g.fillStyle = color; roundRect(g, x - w / 2, y + 13, w, 6, 3); g.fill();
  g.fillStyle = "#fff"; g.textAlign = "center"; g.font = `700 ${size}px system-ui, Arial`; g.fillText(text, x, y + 8, w - 20);
}

function badge(g, text, x, y, color) {
  g.fillStyle = color; roundRect(g, x - 28, y - 13, 56, 26, 8); g.fill();
  g.fillStyle = "#fff"; g.textAlign = "center"; g.font = "800 17px system-ui, Arial"; g.fillText(text, x, y + 6);
}

function star(g, x, y, r = 19) {
  g.fillStyle = "#ffd000"; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#4a3500"; g.textAlign = "center"; g.font = `800 ${r * 1.26}px system-ui, Arial`; g.fillText("★", x, y + r * 0.42);
}

function drawPitch(g, top, bottom) {
  const bands = 14, bh = (bottom - top) / bands;
  for (let i = 0; i < bands; i++) { g.fillStyle = i % 2 ? "#2a8a3e" : "#319a46"; g.fillRect(0, top + i * bh, W, bh + 1); }
  const vg = g.createRadialGradient(W / 2, MID, 200, W / 2, MID, 900); vg.addColorStop(0, "#0000"); vg.addColorStop(1, "#00000066");
  g.fillStyle = vg; g.fillRect(0, top, W, bottom - top);
  g.strokeStyle = "#ffffffcc"; g.lineWidth = 4;
  g.strokeRect(40, top + 25, W - 80, bottom - top - 50);
  g.beginPath(); g.moveTo(40, MID); g.lineTo(W - 40, MID); g.stroke();
  g.beginPath(); g.arc(W / 2, MID, 95, 0, Math.PI * 2); g.stroke();
  g.fillStyle = "#ffffffcc"; g.beginPath(); g.arc(W / 2, MID, 7, 0, Math.PI * 2); g.fill();
  g.strokeRect(280, top + 25, 520, 190); g.strokeRect(280, bottom - 215, 520, 190);
  g.strokeRect(420, top + 25, 240, 80); g.strokeRect(420, bottom - 105, 240, 80);
}

export async function drawLineup(day) {
  const { blue, red } = splitTeams(day);
  const A = { red: assign(red), blue: assign(blue) };
  const anySubs = A.red.subs.length || A.blue.subs.length;
  const mom = day.players.filter((p) => p.mom).slice(0, 2);
  const benchH = anySubs ? 190 : 0, momTop = PB + benchH, H = momTop + (mom.length ? 220 : 90);
  const imgs = new Map(await Promise.all(day.players.map(async (p) => [p, await loadImg(p.photo)])));

  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d");
  // background + header
  const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, "#0b1320"); bg.addColorStop(1, "#0d2a1c");
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  g.textAlign = "center"; g.fillStyle = "#fff"; g.font = "900 62px system-ui, Arial"; g.fillText("⚽ MORNING BLASTERS", W / 2, 80);
  g.font = "500 27px system-ui, Arial"; g.fillStyle = "#9fd8b0";
  g.fillText(new Date(day.date).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).toUpperCase() + "  ·  ACM SPORTS ACADEMY", W / 2, 128);
  // score banner
  for (const [team, x] of [["blue", 70], ["red", 670]]) {
    const t = TEAM[team], gr = g.createLinearGradient(x, 0, x + 340, 0);
    gr.addColorStop(0, team === "blue" ? t.main : t.dark); gr.addColorStop(1, team === "blue" ? t.dark : t.main);
    g.fillStyle = gr; roundRect(g, x, 160, 340, 100, 20); g.fill();
    g.fillStyle = "#fff"; g.font = "800 40px system-ui, Arial"; g.textAlign = team === "blue" ? "left" : "right";
    g.fillText(t.name, team === "blue" ? x + 30 : x + 310, 223);
  }
  g.textAlign = "center"; g.font = "900 96px system-ui, Arial"; g.fillStyle = "#fff"; g.fillText(`${day.blue}`, W / 2 - 78, 245);
  g.fillText(":", W / 2, 236); g.fillText(`${day.red}`, W / 2 + 78, 245);

  drawPitch(g, PT, PB);

  for (const team of ["red", "blue"]) {
    const t = TEAM[team], { slots } = A[team];
    for (const pos of POS) {
      const p = slots[pos]; if (!p) continue;
      const [sx, sy] = SLOT[pos], y = team === "red" ? sy : 2 * MID - sy;
      drawAvatar(g, imgs.get(p), nameOf(p), sx, y, 52, t.main, t.dark);
      badge(g, pos, sx - 44, y - 46, t.main);
      if (p.mom) star(g, sx + 46, y - 44);
      plate(g, nameOf(p), sx, y + 84, t.main);
    }
  }

  if (anySubs) {
    g.fillStyle = "#0b1320"; g.fillRect(0, PB, W, benchH);
    g.fillStyle = "#ffffff12"; roundRect(g, 30, PB + 15, W - 60, benchH - 30, 20); g.fill();
    for (const [team, x0] of [["red", 60], ["blue", 560]]) {
      const subs = A[team].subs.slice(0, 4), t = TEAM[team];
      g.textAlign = "left"; g.fillStyle = t.main; g.font = "800 22px system-ui, Arial"; g.fillText(`${t.name} SUBSTITUTES`, x0, PB + 52);
      subs.forEach((p, i) => {
        const x = x0 + 52 + i * 118, y = PB + 108;
        drawAvatar(g, imgs.get(p), nameOf(p), x, y, 30, t.main, t.dark);
        if (p.mom) star(g, x + 26, y - 26, 14);
        g.fillStyle = "#fff"; g.textAlign = "center"; g.font = "600 18px system-ui, Arial"; g.fillText(nameOf(p), x, y + 56, 108);
      });
    }
  }

  if (mom.length) {
    const gr = g.createLinearGradient(0, momTop, W, momTop); gr.addColorStop(0, "#5a4300"); gr.addColorStop(0.5, "#b88a00"); gr.addColorStop(1, "#5a4300");
    g.fillStyle = gr; roundRect(g, 30, momTop + 10, W - 60, 190, 24); g.fill();
    const colW = (W - 60) / mom.length;
    mom.forEach((p, i) => {
      const x0 = 30 + i * colW, cx = x0 + 100, cy = momTop + 105;
      drawAvatar(g, imgs.get(p), nameOf(p), cx, cy, 62, "#ffd000", "#5a4300");
      g.textAlign = "left"; g.fillStyle = "#ffe680"; g.font = "800 24px system-ui, Arial"; g.fillText("★ MAN OF THE MATCH", cx + 85, cy - 22);
      g.fillStyle = "#fff"; g.font = "900 44px system-ui, Arial"; g.fillText(nameOf(p), cx + 85, cy + 28, colW - 220);
    });
  } else { g.fillStyle = "#9fd8b0"; g.textAlign = "center"; g.font = "500 24px system-ui, Arial"; g.fillText("Thank you for playing ⚽", W / 2, momTop + 50); }
  return c;
}

export async function drawPlayerCard(p, { photo, label: monthLabel, rank } = {}) {
  const S = 1080, c = document.createElement("canvas"); c.width = S; c.height = S;
  const g = c.getContext("2d");
  const bg = g.createLinearGradient(0, 0, S, S); bg.addColorStop(0, "#1f8a3b"); bg.addColorStop(1, "#0d2b1a");
  g.fillStyle = bg; g.fillRect(0, 0, S, S);
  g.textAlign = "center"; g.fillStyle = "#fff";
  g.font = "800 44px system-ui, Arial"; g.fillText("⚽ MORNING BLASTERS", S / 2, 80);
  g.font = "500 30px system-ui, Arial"; g.fillStyle = "#cfe"; g.fillText(monthLabel ?? "", S / 2, 125);
  // photo
  const cx = S / 2, cy = 330, r = 150, img = await loadImg(photo);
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
