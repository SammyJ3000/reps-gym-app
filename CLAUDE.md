# Reps: notes for Claude Code

Reps is a personal gym log: one static web page (`index.html`) plus an optional iPod app. The person using this repo owns the app and their own data. Keep changes small, ask before big structural ones, and explain what you changed in plain English.

## How it fits together

- `index.html` is the whole app: React 18 and Babel standalone from unpkg, JSX compiled in the browser. No build step, no bundler. It must stay at the root (Vercel serves the root).
- Data lives in the browser: `localStorage` keys starting `fitness_` (workouts, plan, bodyweight, settings) and IndexedDB database `fitness_app`, store `photos`.
- `api/backup.js` and `api/inbox.js` are Vercel serverless functions on a private Vercel Blob store, guarded by the `BACKUP_KEY` passphrase (header `x-backup-key`). They're optional: the app checks `/api/backup?ping=1` and hides online backup when it isn't there.
- `ipod/gym.lua` is a Rockbox Lua plugin. `scripts/ipod_sync.mjs` writes this week's plan to `/.rockbox/gym/plan.txt` on the iPod; `scripts/ipod_logs_up.mjs` reads `/.rockbox/gym/logs/*.txt` and posts them to `/api/inbox`, which the phone merges on open.
- Programmes are CSV: `Week,Day,Exercise,Sets,Reps,Weight`. "Day" is a session name. `scripts/validate_plan_csv.py` mirrors the app's parser; if you change the parser, change both, plus the format help on the Import screen.

## Don't break people's data

- Never rename or reshape an existing `fitness_*` key, the IndexedDB store, or the backup snapshot (`app: 'fitness-tracker'`, `version: 4`). People have logged workouts in them. Add new keys instead, and add them to `BACKUP_KEYS` so backups carry them.
- Logged sessions are never rewritten by programme actions.
- Never commit `.env` or any real passphrase. Settings go in `.env` (see `.env.example`) or the Vercel dashboard.

## Rockbox Lua limits (ipod/gym.lua)

- Whole numbers only: no decimal literals. Weights are stored in tenths of a kg.
- A function can have at most 30 upvalues, which is why top-level helpers are globals.
- Run `sh scripts/check_gym_lua.sh` after any change (needs `luac`).

## Checks

```
node scripts/test_inbox_api.mjs
sh scripts/check_gym_lua.sh
python3 scripts/validate_plan_csv.py examples/starter-programme.csv
```

To see a change, open `index.html` in a browser (or `python3 -m http.server` in this folder). Test with empty storage as well as with data: a brand new user must get a working app.

## Style

British English, sentence case, no emoji in the UI. Design tokens are CSS variables in `:root` in `index.html` (`--bg`, `--s1`, `--now` and so on); chart and celebration colours are JS constants (`C_ACCENT`, `SPECK_COLOURS`), so change both when changing the palette.
