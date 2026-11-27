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

function shirt(g, x, y, c1, c2) {
  g.save(); g.translate(x, y);
  g.beginPath();
  g.moveTo(-18, -40); g.lineTo(-40, -28); g.lineTo(-52, 0); g.lineTo(-34, 8); g.lineTo(-28, -8);
  g.lineTo(-28, 42); g.lineTo(28, 42); g.lineTo(28, -8); g.lineTo(34, 8); g.lineTo(52, 0);
  g.lineTo(40, -28); g.lineTo(18, -40); g.quadraticCurveTo(0, -26, -18, -40); g.closePath();
  g.shadowColor = "#0006"; g.shadowBlur = 10; g.fillStyle = c1; g.fill(); g.shadowBlur = 0;
  g.clip(); g.fillStyle = c2;
  for (let i = -60; i < 60; i += 12) g.fillRect(i, -50, 6, 100);
  g.restore();
}

function label(g, text, x, y, size = 24, maxW = 200) {
  g.font = `700 ${size}px system-ui, Arial, sans-serif`; g.textAlign = "center";
  g.lineJoin = "round"; g.lineWidth = 5; g.strokeStyle = "#0008"; g.strokeText(text, x, y, maxW);
  g.fillStyle = "#fff"; g.fillText(text, x, y, maxW);
}

const COLORS = { blue: ["#2147c9", "#0d1b4c"], red: ["#d62828", "#3a0a0a"], gk: ["#111", "#2a2a2a"] };
const W = 800, H = 1240, TOP = 100, BOT = 1110, MID = 605;

export function drawLineup(day) {
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d");
  g.fillStyle = "#0f1a14"; g.fillRect(0, 0, W, H);
  // pitch
  for (let i = 0; i < 12; i++) { g.fillStyle = i % 2 ? "#2f8f3d" : "#3a9d47"; g.fillRect(0, TOP + i * ((BOT - TOP) / 12), W, (BOT - TOP) / 12 + 1); }
  g.strokeStyle = "#fffd"; g.lineWidth = 3;
  g.strokeRect(25, TOP + 15, W - 50, BOT - TOP - 30);
  g.beginPath(); g.moveTo(25, MID); g.lineTo(W - 25, MID); g.stroke();
  g.beginPath(); g.arc(W / 2, MID, 70, 0, Math.PI * 2); g.stroke();
  g.strokeRect(200, TOP + 15, 400, 170); g.strokeRect(200, BOT - 185, 400, 170);
  g.strokeRect(310, TOP + 15, 180, 70); g.strokeRect(310, BOT - 85, 180, 70);
  // header
  g.fillStyle = "#fff"; g.textAlign = "center";
  g.font = "800 38px system-ui, Arial"; g.fillText("⚽ MORNING BLASTERS", W / 2, 48);
  g.font = "500 22px system-ui, Arial"; g.fillStyle = "#cfe";
  g.fillText(new Date(day.date).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) + " · ACM Sports Academy", W / 2, 80);

  const { blue, red } = splitTeams(day);
  const place = (list, team) => {
    const gk = list.find((p) => p.gk) ?? null;
    const rest = list.filter((p) => p !== gk).sort((a, b) => (a.time === "HT") - (b.time === "HT"));
    const field = rest.slice(0, 5), extra = rest.slice(5);
    const flip = (y) => (team === "red" ? y : 2 * MID - y);
    const rows = [[field.slice(0, 3), 320, [170, 400, 630]], [field.slice(3, 5), 480, [270, 530]]];
    if (gk) { shirt(g, 400, flip(170), ...COLORS.gk); label(g, gk.name, 400, flip(170) - 52); mark(gk, 400, flip(170)); }
    for (const [ps, y, xs] of rows) {
      const px = ps.length === 3 ? xs : ps.length === 2 ? [270, 530] : ps.length === 1 ? [400] : [];
      ps.forEach((p, i) => { shirt(g, px[i], flip(y), ...COLORS[team]); label(g, p.name, px[i], flip(y) - 52); mark(p, px[i], flip(y)); });
    }
    extra.forEach((p, i) => { const x = 700 - i * 100, y = flip(170); shirt(g, x, y, ...COLORS[team]); label(g, p.name, x, y - 52, 18, 92); mark(p, x, y); });
  };
  const mark = (p, x, y) => {
    g.textAlign = "center"; g.font = "700 20px system-ui, Arial";
    if (p.time === "HT") { g.fillStyle = "#fff"; g.fillText("HT", x, y + 12); }
    if (p.mom) { g.font = "30px system-ui"; g.fillStyle = "#ffd000"; g.fillText("★", x + 46, y - 22); }
  };
  place(red, "red"); place(blue, "blue");
  // footer
  g.fillStyle = "#0f1a14"; g.fillRect(0, BOT, W, H - BOT);
  g.font = "800 56px system-ui, Arial"; g.textAlign = "center";
  g.fillStyle = "#6f8cff"; g.fillText(String(day.blue), W / 2 - 95, BOT + 70);
  g.fillStyle = "#fff"; g.fillText(":", W / 2, BOT + 68);
  g.fillStyle = "#ff6b6b"; g.fillText(String(day.red), W / 2 + 95, BOT + 70);
  const mom = day.players.filter((p) => p.mom).map((p) => p.name);
  if (mom.length) { g.font = "600 26px system-ui, Arial"; g.fillStyle = "#ffd000"; g.fillText("★ Man of the Match: " + mom.join(", "), W / 2, BOT + 115); }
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
