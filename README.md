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

## Updating an existing project (v2: nicknames, positions, fund)
1. Supabase → SQL Editor → run `supabase/migration-2.sql` once.
2. Copy the new files over your project (keep your own `config.js` and `scripts/.env`), then `git add . && git commit && git push`.
3. Run `supabase/migration-3.sql` once (adds the "Short play" time option).
4. Run `supabase/migration-4.sql` once (lets one player appear on both teams in a match).
5. Run the Excel sync again (`scripts/sync.bat`) – it now also loads the fund balances.

## Daily use (admin.html)
- **Daily match:** pick the date, then add only the players who played (type a name → Add; unknown names can be created on the spot), enter scores, set each player's team / FT-HT / GK / MOM → Save.
  Then **Preview lineup** and **Share lineup** (on a phone this opens the share sheet → WhatsApp).
- Per player in a match: Team, FT/HT, Starting or SUB, Position (GK, LWB, CB, RWB, LF, RF), MOM.
  Positions are remembered for the next match and can always be changed.
- **Players:** add, rename, nickname (shown on the lineup, defaults to the full name), default position,
  upload / delete profile photo, set inactive.
- **Fund:** public tab shows who is pending and who paid extra, sorted by amount. Filled by the Excel sync
  (balance on the last played day; negative = pending). Admin → Fund can correct a balance by hand.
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

## Match-day money rules (stats.js)
FT (45+ min) pays ₹50, HT (15+ min) pays ₹30, goalkeepers play free, ground fee ₹500 per day.
Players with under 15 minutes (injury etc.) are added as "Short": they appear in the lineup, are not counted as played and pay nothing.
Change the numbers in the `FEES` / `GROUND_FEE` lines at the bottom of `stats.js`.

## Generated images
- **Lineup:** fixed 3:4 portrait, 1800×2400 (HD), saved as `.jpg`. Tall pitch with both lineups on the left; score, Man of the Match and substitutes on the right.
  The two halves are exact 180° mirrors: a blue LWB and a red RWB sit at the same spot of their own half.
- **Player card:** 1080×1080.
- Both use `logo.png` (transparent crest). Keep it in the same folder as `index.html`.
