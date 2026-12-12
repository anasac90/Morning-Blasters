// Unpaid-match-day logic for the Fund tab (pure functions + paged Supabase helpers).
// Drop next to admin.js and import from it.

const DAY = 86400000;
const iso = (v) => {
  if (!v) return "";
  const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : s.slice(0, 10);
};

/** Supabase/PostgREST returns at most 1000 rows per request (even with no .limit()).
 *  Page through with .range() so nothing is silently cut off. `build` must return a FRESH query each call. */
export async function fetchAll(build, page = 1000) {
  const out = [];
  for (let from = 0; ; from += page) {
    const { data, error } = await build().range(from, from + page - 1);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < page) return out;
  }
}

/** Every recorded match date, ascending, unique, ISO "YYYY-MM-DD". */
export async function fetchRecordedMatchDates(c) {
  const rows = await fetchAll(() => c.from("matches").select("date").order("date", { ascending: true }));
  return [...new Set(rows.map((r) => iso(r.date)).filter(Boolean))];
}

/** playerId -> ascending unique dates on which the player was CHARGED (fee > 0).
 *  Short play (PART) and free goalkeeper days are not charged, so they never start an unpaid stretch. */
export async function getChargedDatesByPlayer(c, matchFee) {
  const rows = await fetchAll(() => c.from("match_players").select("id,player_id,time,position,is_gk,matches(date)").order("id"));
  const sets = {};
  for (const r of rows) {
    const m = Array.isArray(r.matches) ? r.matches[0] : r.matches;
    const day = iso(m?.date);
    // Matches imported from Excel mark goalkeepers with is_gk (position is empty), so honour both.
    if (!r.player_id || !day || !(matchFee(r.time, r.is_gk ? "GK" : r.position) > 0)) continue;
    (sets[r.player_id] ??= new Set()).add(day);
  }
  return Object.fromEntries(Object.entries(sets).map(([id, s]) => [id, [...s].sort()]));
}

/** Start of the player's CURRENT play stretch: a gap of more than `gapDays` between two charged days starts a new one. */
export function currentStretchStart(dates, gapDays = 30) {
  if (!dates.length) return "";
  let start = dates[0];
  for (let i = 1; i < dates.length; i++) {
    if ((Date.parse(dates[i] + "T00:00:00Z") - Date.parse(dates[i - 1] + "T00:00:00Z")) / DAY > gapDays) start = dates[i];
  }
  return start;
}

/**
 * unpaid match days for a player whose balance is < 0.
 *  lastPay        { day, new_balance } | null   latest fund_payments row
 *  lastPaidDate   last date he paid toward his pending balance
 *  owingSince     date the current debt started (from the Excel sync); when present it decides everything
 *  (without owingSince the older rules below are used: lastPay / lastPaidDate / start of his play stretch)
 *  chargedDates   ascending dates the player was charged
 *  recordedDates  ascending dates of ALL recorded matches
 * Returns { unpaidDays, anchor, reason }.
 */
export function computeUnpaid({ lastPay, lastPaidDate, owingSince, chargedDates = [], recordedDates = [] }) {
  const countAfter = (d) => recordedDates.filter((x) => x > d).length;
  const countFrom = (d) => recordedDates.filter((x) => x >= d).length;
  const out = (unpaidDays, anchor, reason) => ({ unpaidDays, anchor, reason });

  // Exact dates from the Excel sync: when the CURRENT debt started and when he last paid toward it.
  const since = iso(owingSince);
  if (since) {
    const paid = iso(lastPaidDate);
    if (paid && paid >= since)                                    // partial payment inside this debt -> every match day after it
      return out(countAfter(paid), paid, `partial payment on ${paid}, still owing`);
    return out(Math.max(1, countFrom(since)), since, `owing since ${since}, no payment toward it`);
  }

  const payDay = [lastPay?.day, iso(lastPaidDate)].filter(Boolean).sort().pop() || "";

  if (payDay) {
    // new_balance is only trustworthy when it belongs to the newest payment date
    const nb = lastPay?.day === payDay && lastPay.new_balance != null ? Number(lastPay.new_balance) : null;
    if (nb !== null && nb < 0)                                    // rule 1a: partial payment -> every match day after it
      return out(countAfter(payDay), payDay, `partial payment on ${payDay} (balance still ${nb})`);
    const first = chargedDates.find((d) => d > payDay);           // rule 1b: settled (or unknown) -> first charged day after it
    if (first) return out(Math.max(1, countFrom(first)), first, `paid on ${payDay}; first charged match after that is ${first}`);
    return out(countAfter(payDay), payDay, `paid on ${payDay}; no charged match since, counting days after payment`);
  }
  // rule 2: never paid -> start of the current play stretch (ignores isolated old dates)
  const anchor = currentStretchStart(chargedDates);
  if (anchor) return out(Math.max(1, countFrom(anchor)), anchor, `no payment recorded; unpaid since ${anchor}`);
  return out(0, "", "balance is negative but no charged match found (opening balance?)");
}