# Morning Blasters website

Free static site (plain JavaScript, no build step) – hosted on GitHub Pages.

## Publish (one time)
1. Create a GitHub repo (e.g. `morning-blasters`), upload all these files to it.
2. Repo → Settings → Pages → Source: "Deploy from a branch" → `main` / `(root)` → Save.
3. Site appears at `https://<your-username>.github.io/morning-blasters/`.

## Update results (every month / week)
```
pip install openpyxl
python scripts/convert.py "December_2026.xlsm"
git add . && git commit -m "December data" && git push
```
Ratings are calculated in the browser (`stats.js`) with the same formula as your Excel sheet.
Payments and balances are never exported.

## Photos (Google Drive)
1. Upload photo → Share → "Anyone with the link: Viewer".
2. Copy the ID from the link (`drive.google.com/file/d/<ID>/view`).
3. Add `{ "driveId": "<ID>", "caption": "...", "date": "YYYY-MM-DD" }` to `data/photos.json`.

## Excel layout the converter expects
Players from row 15 (name in column E); day blocks of 6 columns starting at L; date in row 12;
blue/red score in row 13; Full/Half time + Status columns; green Status cell = Man of the Match.
