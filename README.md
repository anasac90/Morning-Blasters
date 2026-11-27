# Morning Blasters website

Static site on GitHub Pages + free Supabase backend (login, database, profile photos).
Until `config.js` is filled in, the site runs in read-only mode from `data/*.json`.

## One-time Supabase setup
1. supabase.com → sign up (free) → New project (pick a region near you, save the DB password).
2. SQL Editor → New query → paste `supabase/schema.sql` → Run.
3. Authentication → Users → Add user → your email + password (tick "Auto confirm").
4. SQL Editor → run:  `insert into admins (user_id) select id from auth.users where email = 'YOUR_EMAIL';`
5. Project Settings → API → copy **Project URL** and **anon public key** into `config.js`. Push to GitHub.
6. Open `admin.html` on your site → log in → **Import history** (loads Jan–Nov 2026 from `data/`).

## Daily use (admin.html)
- **Daily match:** pick the date, enter scores, set each player's team / FT-HT / GK / MOM → Save.
  Then **Preview lineup** and **Share lineup** (on a phone this opens the share sheet → WhatsApp).
- **Players:** add players, rename, set inactive, upload profile photos.
- Public site: tap any player's name → **Share as image**.

## Notes
- Only admins listed in the `admins` table can change data (enforced by database rules, not by the page).
- Free Supabase projects pause after a week with no activity; daily use keeps it awake.
- Old workflow (`scripts/convert.py`, `update.bat`) is only for converting Excel files to `data/*.json`.
- Rating formula lives in `stats.js` (Performance 5 + Attendance 3.5 + MOM 1.5 − Losses 1).

## Sync from Excel to the website (option 2: run it when you finish entering)
One-time (needs Node 20.6+):
1. `cd scripts` then `npm install`
2. Copy `scripts/.env.example` to `scripts/.env` and fill in your URL, publishable key, admin email and password.
   `.env` is in `.gitignore` – never upload it to GitHub.

Each time:
- Drag the monthly `.xlsm` onto `scripts/sync.bat`, or run
  `node --env-file=scripts/.env scripts/sync.mjs "C:\path\November_2026.xlsm"`
- Add `--dry` to see what would be synced without writing anything.

The sync replaces the days that are in the sheet. Don't edit the same dates in the admin page.
If Excel reading fails on an .xlsm, use Save As .xlsx and sync that file.
