// Patch for admin.js (Fund tab): the 7 match-day counter uses the exact dates from the Excel sync, and any payment toward a
// pending balance clears the warning. Safe to run on a fresh admin.js OR on one you already patched with the earlier version.
//   node scripts/patch-admin-warnings.mjs      (run from the project folder; makes admin.js.bak first)
// All-or-nothing: if an expected line is not found, nothing is changed.
import fs from "node:fs";

const file = "admin.js";
const raw = fs.readFileSync(file, "utf8");
const crlf = raw.includes("\r\n");
let s = raw.replace(/\r\n/g, "\n");

const SEL = 'c.from("fund").select("player_id,balance,as_of,warning_level,last_paid_date';
const PAID = '        ...(paidAmt > 0 ? { last_paid_date: paidDate } : {}),\n';
const edits = [
  { what: "load the new columns", from: [SEL + '"),', SEL + ',last_arrears_paid_date"),'],
    to: SEL + ',last_arrears_paid_date,owing_since"),' },
  { what: "load previous_balance of payments", from: ['.select("player_id,paid_date,new_balance,created_at")'],
    to: '.select("player_id,paid_date,previous_balance,new_balance,created_at")' },
  { what: "ignore payments that did not reduce a pending balance", from: ['    const pDay = toIsoDay(p.paid_date);\n    if (!pid || !pDay) continue;\n'],
    to: '    const pDay = toIsoDay(p.paid_date);\n    if (!pid || !pDay) continue;\n    // only a payment that REDUCED a pending balance counts (paying just the day\'s own fee changes nothing)\n    if (!(Number(p.previous_balance) < 0 && Number(p.new_balance) > Number(p.previous_balance))) continue;\n' },
  { what: "give the counter the exact debt dates", from: [
      '        lastPaidDate: toIsoDay(rowMap[p.id]?.last_paid_date),',
      '        lastPaidDate: toIsoDay(rowMap[p.id]?.last_arrears_paid_date),'],
    to: '        lastPaidDate: toIsoDay(rowMap[p.id]?.last_arrears_paid_date),\n        owingSince: toIsoDay(rowMap[p.id]?.owing_since),' },
  { what: "detect a payment toward a pending balance when a balance is edited", from: ['      const cleared = newBal >= 0;\n'],
    to: '      const cleared = newBal >= 0;\n      const arrearsPaid = paidAmt > 0 && oldBal < 0;   // paid toward a pending balance (partial or full)\n' },
  { what: "record it, clear the warning (partial payments too) and forget a settled debt", from: [
      PAID + '        ...(cleared ? { warning_level: 0 } : {}),\n',
      PAID + '        ...(arrearsPaid ? { last_arrears_paid_date: paidDate } : {}),\n        ...(cleared || arrearsPaid ? { warning_level: 0 } : {}),\n'],
    to: PAID + '        ...(arrearsPaid ? { last_arrears_paid_date: paidDate } : {}),\n        ...(cleared || arrearsPaid ? { warning_level: 0 } : {}),\n        ...(cleared ? { owing_since: null, last_arrears_paid_date: null } : {}),\n' },
  { what: "help text", from: ['Setting balance ≥ 0 automatically clears warnings.'],
    to: 'Any payment toward a pending balance (balance goes up) restarts the match-day counter and clears the warning.' },
  { what: "show why each count is what it is", from: ['unpaid${p.overdue ? " · 7+ days overdue" : ""}\n          </div>\n'],
    to: 'unpaid${p.overdue ? " · 7+ days overdue" : ""}\n          </div>\n          <div class="muted" style="font-size:.7rem">${esc(p.unpaidWhy)}</div>\n' },
];

const count = (needle) => s.split(needle).length - 1;
const plan = [];
for (const e of edits) {
  if (count(e.to) >= 1) continue;                                           // already applied
  const hits = e.from.filter((f) => count(f) === 1);
  if (hits.length !== 1) { console.error(`✖ Not patched. "${e.what}": the expected line was not found exactly once in ${file}. Nothing was changed.`); process.exit(1); }
  plan.push([hits[0], e.to]);
}
if (!plan.length) { console.log("Nothing to do: admin.js is already patched."); process.exit(0); }
for (const [from, to] of plan) s = s.replace(from, () => to);

fs.copyFileSync(file, file + ".bak");
fs.writeFileSync(file, crlf ? s.replace(/\n/g, "\r\n") : s);
console.log(`✔ ${file} patched (${plan.length} edit${plan.length === 1 ? "" : "s"}). Backup: ${file}.bak`);
