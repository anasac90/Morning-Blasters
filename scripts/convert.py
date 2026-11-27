"""Convert a monthly Morning Blasters Excel sheet (.xlsm/.xlsx) into data/YYYY-MM.json.

Usage:  python scripts/convert.py "November_2026.xlsm" [more files...]
Needs:  pip install openpyxl

Only public info is exported (date, score, who played, win/loss, MOM).
Payments / balances are NEVER exported.
"""
import json, sys, os
from datetime import datetime
from openpyxl import load_workbook

MOM_FILL = "FF00B050"   # green status cell = Man of the Match
HEADER_ROW, SCORE_ROW, FIRST_PLAYER_ROW = 12, 13, 15
FIRST_DAY_COL, BLOCK = 12, 6   # column L, 6 columns per day

def convert(path):
    ws = load_workbook(path, data_only=True).active
    days = []
    for c in range(FIRST_DAY_COL, ws.max_column, BLOCK):
        d = ws.cell(HEADER_ROW, c).value
        if not isinstance(d, datetime):
            continue
        blue = ws.cell(SCORE_ROW, c + 2).value or 0
        red = ws.cell(SCORE_ROW, c + 4).value or 0
        players = []
        r = FIRST_PLAYER_ROW
        while ws.cell(r, 5).value:
            name = str(ws.cell(r, 5).value).strip()
            ft = ws.cell(r, c + 3 - 1).value      # Full Time / Half Time column
            st = ws.cell(r, c + 3)                # Status column
            if ft and ft != "NA" and st.value in ("WON", "LOS", "TIE", "NR"):
                fill = st.fill.fgColor.rgb if st.fill.fill_type else None
                players.append({"name": name, "time": ft, "result": st.value,
                                "mom": fill == MOM_FILL})
            r += 1
        days.append({"date": d.strftime("%Y-%m-%d"), "blue": blue, "red": red, "players": players})
    return days[0]["date"][:7], {"month": days[0]["date"][:7], "days": days}

if __name__ == "__main__":
    os.makedirs("data", exist_ok=True)
    months = set()
    if os.path.exists("data/months.json"):
        months = set(json.load(open("data/months.json")))
    for p in sys.argv[1:]:
        m, obj = convert(p)
        json.dump(obj, open(f"data/{m}.json", "w"), ensure_ascii=False, indent=1)
        months.add(m)
        print("wrote", f"data/{m}.json", len(obj["days"]), "days")
    json.dump(sorted(months), open("data/months.json", "w"))
