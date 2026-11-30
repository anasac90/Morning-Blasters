// Pure rating logic (same formula as the Excel sheet). Works in browser and Node.
const WEIGHT = { FT: 1, "FT (GK)": 1, "GK + HT": 1, HT: 0.5, "HT (GK)": 0.5 };

export function computeMonth(month) {
  const totalDays = month.days.length;
  const minPlay = totalDays ? Math.ceil(totalDays * 0.6 - 1e-9) / 2 : 0;
  const map = new Map();
  for (const day of month.days) {
    for (const p of day.players) {
      const w = WEIGHT[p.time] ?? 0;
      if (!w) continue;
      const s = map.get(p.name) ?? { name: p.name, played: 0, won: 0, tie: 0, lost: 0, mom: 0 };
      s.played += w;
      if (p.result === "WON") s.won += w;
      else if (p.result === "LOS") s.lost += w;
      else s.tie += w;
      if (p.mom) s.mom += w;
      map.set(p.name, s);
    }
  }
  const players = [...map.values()].map((s) => {
    const eligible = s.played >= minPlay && s.played > 0;
    const performance = eligible ? ((s.won * 3 + s.tie) / (s.played * 3)) * 10 * 0.5 : 0;
    const attendance = eligible ? (s.played / totalDays) * 10 * 0.35 : 0;
    const momScore = eligible ? (s.mom / s.played) * 10 * 0.15 : 0;
    const failure = eligible ? (s.lost / s.played) * 10 * 0.1 : 0;
    const rating = eligible ? Math.max(performance + attendance + momScore - failure, 0) : null;
    return { ...s, eligible, performance, attendance, momScore, failure, rating };
  });
  return { totalDays, minPlay, players };
}

export const byRating = (a, b) => (b.rating ?? -1) - (a.rating ?? -1) || b.played - a.played;
export const byPlayed = (a, b) => b.played - a.played || b.won - a.won;

// Merge several months into one "all-time" month-like object.
export const mergeMonths = (months) => ({ days: months.flatMap((m) => m.days) });

// ---- Match-day money rules ----
// FT = 45+ min, HT = 15+ min, PART = played less than 15 min (not counted as played, no fee).
export const FEES = { FT: 50, HT: 30 };
export const GROUND_FEE = 500;           // paid to ACM Sports Academy per day
export const feeFor = (time, position) => {
  if (time === "PART") return 0;
  if (/GK\s*\+\s*HT/i.test(time ?? "")) return FEES.HT ?? 30;
  if (position === "GK" || /\(GK\)/i.test(time ?? "")) return 0;
  if (/^HT/i.test(time ?? "")) return FEES.HT ?? 30;
  return FEES[time] ?? 0;
};
