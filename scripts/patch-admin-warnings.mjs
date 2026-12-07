// One-time patch for admin.js: a payment toward a pending balance restarts the match-day counter and clears the warning.
//   node scripts/patch-admin-warnings.mjs            (run from the project folder; makes admin.js.bak first)
// All-or-nothing: if any expected line is not found, nothing is changed.
import fs from "node:fs";

const file = "admin.js";
const raw = fs.readFileSync(file, "utf8");
const crlf = raw.includes("\r\n");
let s = raw.replace(/\r\n/g, "\n");

const edits = [
  ["load the new column",
    'c.from("fund").select("player_id,balance,as_of,warning_level,last_paid_date"),',
    'c.from("fund").select("player_id,balance,as_of,warning_level,last_paid_date,last_arrears_paid_date"),'],
  ["load previous_balance of payments",
    '.select("player_id,paid_date,new_balance,created_at")',
    '.select("player_id,paid_date,previous_balance,new_balance,created_at")'],
  ["ignore payments that did not reduce a pending balance",
    '    const pDay = toIsoDay(p.paid_date);\n    if (!pid || !pDay) continue;\n',
    '    const pDay = toIsoDay(p.paid_date);\n    if (!pid || !pDay) continue;\n    // only a payment that REDUCED a pending balance counts (paying just the day\'s own fee changes nothing)\n    if (!(Number(p.previous_balance) < 0 && Number(p.new_balance) > Number(p.previous_balance))) continue;\n'],
  ["use the arrears-payment date for the counter",
    'lastPaidDate: toIsoDay(rowMap[p.id]?.last_paid_date),',
    'lastPaidDate: toIsoDay(rowMap[p.id]?.last_arrears_paid_date),'],
  ["detect an arrears payment when a balance is edited",
    '      const cleared = newBal >= 0;\n',
    '      const cleared = newBal >= 0;\n      const arrearsPaid = paidAmt > 0 && oldBal < 0;   // paid toward a pending balance (partial or full)\n'],
  ["record it and clear the warning (partial payments too)",
    '        ...(paidAmt > 0 ? { last_paid_date: paidDate } : {}),\n        ...(cleared ? { warning_level: 0 } : {}),\n',
    '        ...(paidAmt > 0 ? { last_paid_date: paidDate } : {}),\n        ...(arrearsPaid ? { last_arrears_paid_date: paidDate } : {}),\n        ...(cleared || arrearsPaid ? { warning_level: 0 } : {}),\n'],
  ["help text",
    'Setting balance ≥ 0 automatically clears warnings.',
    'Any payment toward a pending balance (balance goes up) restarts the match-day counter and clears the warning.'],
];

for (const [what, from] of edits) {
  const n = s.split(from).length - 1;
  if (n !== 1) { console.error(`✖ Not patched. "${what}": expected 1 match in ${file}, found ${n}. Nothing was changed.`); process.exit(1); }
}
for (const [, from, to] of edits) s = s.replace(from, () => to);

fs.copyFileSync(file, file + ".bak");
fs.writeFileSync(file, crlf ? s.replace(/\n/g, "\r\n") : s);
console.log(`✔ ${file} patched (${edits.length} edits). Backup: ${file}.bak`);
