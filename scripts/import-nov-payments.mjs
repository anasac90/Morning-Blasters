import fs from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import { createClient } from "@supabase/supabase-js";

// Load scripts/.env if present
const envPath = path.resolve("scripts/.env");
if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
        const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
        if (m) process.env[m[1]] ??= m[2].replace(/^["']|["']$/g, "");
    }
}

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;

const BASE_DIR = "C:\\Users\\anasa\\Documents\\Morning Blasters\\Daily Play";
const NOV_FILE = path.join(BASE_DIR, "November 2026.xlsm");
const DEC_FILE = path.join(BASE_DIR, "December 2026.xlsm");

const DRY_RUN = process.argv.includes("--dry-run");
const ONLY_NOV = process.argv.includes("--nov");
const ONLY_DEC = process.argv.includes("--dec");
const POSITIONAL_ARGS = process.argv.slice(2).filter((a) => !a.startsWith("--"));

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY / SUPABASE_ANON_KEY in scripts/.env");
    process.exit(1);
}

const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

// Adjust if your sheet name or row/column indices differ
const SHEET_NAME = null; // null = first worksheet
const PLAYER_NAME_COL = 5; // Column E
const PLAYER_START_ROW = 15;

const normName = (v) => String(v ?? "").trim().replace(/\s+/g, " ").toLowerCase();

function toIsoDate(val) {
    if (!val) return null;
    if (val instanceof Date && !Number.isNaN(val.getTime())) {
        return val.toISOString().slice(0, 10);
    }
    const s = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

function cellVal(cell) {
    if (!cell) return null;
    const v = cell.value;
    if (v && typeof v === "object") {
        if ("result" in v && v.result !== undefined) return v.result;
        if ("text" in v) return v.text;
    }
    return v;
}

function findPaymentColumns(ws, fallbackDate) {
    const cols = [];
    for (let r = 1; r <= 14; r++) {
        const row = ws.getRow(r);
        row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
            const txt = String(cellVal(cell) ?? "").trim().toLowerCase();
            if (/\b(payment|paid)\b/.test(txt)) {
                const headerDate =
                    toIsoDate(cellVal(ws.getRow(12).getCell(colNumber))) ||
                    toIsoDate(cellVal(ws.getRow(r - 1).getCell(colNumber))) ||
                    fallbackDate;
                cols.push({
                    col: colNumber,
                    header: String(cellVal(cell)).trim(),
                    paidDate: headerDate,
                });
            }
        });
        if (cols.length) break;
    }
    return cols;
}

function getTargets() {
    if (POSITIONAL_ARGS.length) {
        return POSITIONAL_ARGS.map((filePath) => {
            const isDec = /dec/i.test(path.basename(filePath));
            return {
                label: path.basename(filePath),
                filePath,
                fallbackDate: isDec ? "2026-12-02" : "2026-11-30",
            };
        });
    }
    const targets = [];
    if (!ONLY_DEC) targets.push({ label: "November 2026.xlsm", filePath: NOV_FILE, fallbackDate: "2026-11-30" });
    if (!ONLY_NOV) targets.push({ label: "December 2026.xlsm", filePath: DEC_FILE, fallbackDate: "2026-12-02" });
    return targets;
}

async function processWorkbook({ label, filePath, fallbackDate }, playerIdByName) {
    if (!fs.existsSync(filePath)) {
        console.warn(`Skipping ${label}: file not found at ${filePath}`);
        return;
    }

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(filePath);
    const ws = SHEET_NAME ? wb.getWorksheet(SHEET_NAME) : wb.worksheets[0];
    if (!ws) throw new Error(`Worksheet not found in ${label}`);

    const paymentCols = findPaymentColumns(ws, fallbackDate);
    if (!paymentCols.length) {
        throw new Error(`Could not find a 'Payment' / 'Paid' column header in rows 1–14 of ${label}.`);
    }

    const inserts = [];
    const latestPaidByPlayer = new Map();
    const unmatched = new Set();

    for (let r = PLAYER_START_ROW; r <= ws.rowCount; r++) {
        const rawName = String(cellVal(ws.getRow(r).getCell(PLAYER_NAME_COL)) ?? "").trim();
        if (!rawName || /^total\b/i.test(rawName)) continue;

        const pid = playerIdByName.get(normName(rawName));
        if (!pid) {
            unmatched.add(rawName);
            continue;
        }

        for (const pc of paymentCols) {
            const rawNum = cellVal(ws.getRow(r).getCell(pc.col));
            const amt = Number(String(rawNum ?? "").replace(/[₹,\s]/g, ""));
            if (Number.isFinite(amt) && amt > 0) {
                inserts.push({
                    player_id: pid,
                    amount: Number(amt.toFixed(2)),
                    previous_balance: 0,
                    new_balance: 0,
                    paid_date: pc.paidDate,
                    note: `${label} (${pc.header}) row ${r}`,
                });

                const prevLatest = latestPaidByPlayer.get(pid);
                if (!prevLatest || pc.paidDate > prevLatest) {
                    latestPaidByPlayer.set(pid, pc.paidDate);
                }
            }
        }
    }

    console.log(`[${label}] Found ${inserts.length} positive payment entries across ${latestPaidByPlayer.size} players.`);
    if (unmatched.size) {
        console.warn(`[${label}] Unmatched player names (skipped):`, [...unmatched]);
    }

    if (DRY_RUN) {
        console.log(`[${label}] Dry run sample:`, inserts.slice(0, 5));
        return;
    }

    if (!inserts.length) {
        console.log(`[${label}] Nothing to insert.`);
        return;
    }

    for (let i = 0; i < inserts.length; i += 100) {
        const chunk = inserts.slice(i, i + 100);
        const { error: insErr } = await sb.from("fund_payments").insert(chunk);
        if (insErr) throw insErr;
    }

    for (const [pid, paidDate] of latestPaidByPlayer.entries()) {
        const { data: curFund } = await sb
            .from("fund")
            .select("last_paid_date")
            .eq("player_id", pid)
            .maybeSingle();

        if (!curFund?.last_paid_date || paidDate > curFund.last_paid_date) {
            const { error: updErr } = await sb
                .from("fund")
                .update({ last_paid_date: paidDate })
                .eq("player_id", pid);
            if (updErr) throw updErr;
        }
    }

    console.log(`[${label}] Inserted ${inserts.length} rows into public.fund_payments and updated last_paid_date ✔`);
}

async function run() {
    const { data: dbPlayers, error: pErr } = await sb.from("players").select("id,name");
    if (pErr) throw pErr;
    const playerIdByName = new Map((dbPlayers ?? []).map((p) => [normName(p.name), p.id]));

    for (const target of getTargets()) {
        await processWorkbook(target, playerIdByName);
    }
}

run().catch((err) => {
    console.error(err);
    process.exit(1);
});