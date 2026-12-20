import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

export const live = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
let client;
export async function sb() {
  if (!client) {
    const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm");
    client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  }
  return client;
}

const toDay = (m) => {
  const bluePen = m.blue_pen ?? m.bluePen ?? null;
  const redPen = m.red_pen ?? m.redPen ?? null;
  const isRegularTie = m.blue_score === m.red_score;
  const hasShootout =
    isRegularTie &&
    bluePen != null &&
    redPen != null &&
    Number(bluePen) !== Number(redPen);

  const blueWon = m.blue_score !== m.red_score
    ? m.blue_score > m.red_score
    : hasShootout && Number(bluePen) > Number(redPen);

  const isDraw = isRegularTie && !hasShootout;

  return {
    id: m.id,
    date: m.date,
    blue: m.blue_score,
    red: m.red_score,
    bluePen: bluePen != null ? Number(bluePen) : null,
    redPen: redPen != null ? Number(redPen) : null,
    hasShootout,
    players: m.match_players.map((r) => ({
      name: r.players.name,
      nick: r.players.nickname || r.players.name,
      playerId: r.player_id,
      photo: r.players.photo_url,
      team: r.team,
      time: r.time,
      gk: r.is_gk || r.position === "GK",
      position: r.position,
      sub: r.is_sub,
      mom: r.mom,
      result: isDraw ? "TIE" : (r.team === "blue") === blueWon ? "WON" : "LOS",
    })),
  };
};

export async function getMonths() {
  if (!live) return (await (await fetch("data/months.json")).json()).sort().reverse();
  const c = await sb();
  const { data, error } = await c.from("matches").select("date").order("date", { ascending: false });
  if (error) throw error;
  return [...new Set(data.map((r) => r.date.slice(0, 7)))];
}

export async function getMonth(m) {
  if (!live) return (await fetch(`data/${m}.json`)).json();
  const c = await sb();
  const [y, mo] = m.split("-").map(Number);
  const next = mo === 12 ? `${y + 1}-01-01` : `${y}-${String(mo + 1).padStart(2, "0")}-01`;
  const { data, error } = await c.from("matches")
    .select("id,date,blue_score,red_score,blue_pen,red_pen,match_players(player_id,team,time,is_gk,mom,position,is_sub,players(name,nickname,photo_url))")
    .gte("date", `${m}-01`).lt("date", next).order("date");
  if (error) throw error;
  return { month: m, days: data.map(toDay) };
}

// Fund: balance < 0 = pending to pay, balance > 0 = paid extra + daily committee snapshots
export async function getFund() {
  if (!live) { try { return await (await fetch("data/fund.json")).json(); } catch { return null; } }
  const c = await sb();
  const [{ data, error }, { data: daily, error: e2 }] = await Promise.all([
    c.from("fund").select("player_id,balance,as_of,warning_level,last_paid_date,players(name,photo_url)").neq("balance", 0),
    c.from("fund_daily").select("date,actual_balance,pending,advance,other_income,expenses").order("date", { ascending: false }),
  ]);
  if (error) throw error;
  if (e2) throw e2;

  const dates = (daily ?? []).map((r) => r.date);
  const countsByDate = {};
  if (dates.length) {
    const { data: mData } = await c
      .from("matches")
      .select("date,match_players(time,is_gk,position)")
      .in("date", dates);
    for (const m of mData ?? []) {
      let ft = 0, ht = 0, free = 0;
      for (const p of m.match_players ?? []) {
        const t = p.time ?? "";
        const isGkHt = /GK\s*\+\s*HT/i.test(t);
        const isHtGk = !isGkHt && /HT/i.test(t) && /GK/i.test(t);
        const isGk = p.is_gk || p.position === "GK" || /GK/i.test(t);
        if (isGkHt) ht++;
        else if (isHtGk || isGk || t === "PART") free++;
        else if (t.startsWith("HT")) ht++;
        else ft++;
      }
      countsByDate[m.date] = { ft, ht, free };
    }
  }

  const asOf = data.map((r) => r.as_of).filter(Boolean).sort().pop() ?? null;
  return {
    asOf,
    items: data.map((r) => ({
      playerId: r.player_id,
      name: r.players.name,
      photo: r.players.photo_url,
      balance: Number(r.balance),
      warning_level: Number(r.warning_level ?? 0),
      last_paid_date: r.last_paid_date ?? null,
    })),
    daily: (daily ?? []).map((r) => ({
      date: r.date,
      actual: Number(r.actual_balance),
      pending: Number(r.pending),
      advance: Number(r.advance),
      income: Number(r.other_income),
      expenses: Number(r.expenses),
      counts: countsByDate[r.date] ?? { ft: 0, ht: 0, free: 0 },
    })),
  };
}

export async function getFundHistory() {
  const client = await sb();
  const [{ data: payments, error: pErr }, { data: matchRows, error: mErr }] = await Promise.all([
    client.from("fund_payments").select("player_id,amount,paid_date"),
    client.from("match_players").select("player_id,time,is_gk,position,matches(date)"),
  ]);
  if (pErr) throw pErr;
  if (mErr) throw mErr;

  return {
    payments: payments ?? [],
    matchRows: matchRows ?? [],
  };
}

export async function getGallery() {
  const client = await sb();
  const { data, error } = await client
    .from("gallery_photos")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function getSponsors() {
  if (!live) return [];
  const client = await sb();
  const { data, error } = await client
    .from("sponsors")
    .select("*")
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data ?? [];
}

