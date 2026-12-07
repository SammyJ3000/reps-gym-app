# Reps

A simple gym app you own. Log your sets, see your progress, track your bodyweight, and (if you have an old iPod) log your workout on the click wheel and send it back to your phone.

It's one web page. There's no account, no sign up and no tracking. Your data stays on your phone unless you switch on the optional online backup, which runs on your own free Vercel account.

Made by Sam Jordan and given away for free. Copy it, change it, make it yours.

## Screenshots

Screenshots to add (put them in `docs/screenshots/` and link them here):

1. Home with "Up next" and the week's rings
2. A workout in progress (sets, the tick, the rest timer)
3. The finish screen
4. Progress graphs
5. Body (bodyweight graph and goal)
6. Plan (programme, backup, exercise names)
7. The GYM app on the iPod

## What's in the box

| Folder or file | What it is |
|---|---|
| `index.html` | The whole app. React and Babel load from a CDN, so there's nothing to build. |
| `manifest.webmanifest`, `icons/`, `fonts/` | Makes it installable on your home screen, with its own icon and fonts. |
| `api/` | Two small serverless functions for the optional online backup and the iPod inbox. Only used on Vercel. |
| `ipod/gym.lua` | The iPod app (a Rockbox Lua plugin). |
| `scripts/` | Helpers you run on your computer: put your plan on the iPod, send iPod workouts back, check a plan file, run the tests. |
| `examples/starter-programme.csv` | A 6 week, 3 day full body starter programme. |

## Quick start

### Option 1: just try it on your computer (2 minutes)

1. Download this project (green **Code** button on GitHub, then **Download ZIP**) and unzip it.
2. Double click `index.html`. It opens in your browser and works straight away.

   (Chrome won't load the app's fonts from a file, so it shows a plain font. For the real look, open a terminal in the folder, run `python3 -m http.server` and go to <http://localhost:8000>.)

Everything you log is saved in that browser on that computer. That's fine for a look around, but to use it at the gym you'll want it on your phone, so read on.

### Option 2: put it on your phone (free, about 10 minutes)

The easiest way is to host it on [Vercel](https://vercel.com), which is free for personal projects.

1. Make a free account on [GitHub](https://github.com) and on [Vercel](https://vercel.com) (sign in to Vercel with GitHub).
2. On GitHub, click **Fork** on this project to get your own copy. (Or click **Use this template** if you see it.)
3. On Vercel, click **Add New > Project**, pick your copy of `reps-gym-app` and click **Deploy**. You don't need to change any settings.
4. When it finishes, Vercel gives you an address like `https://reps-gym-app-yourname.vercel.app`. Open it on your phone.
5. Add it to your home screen:
   - **iPhone:** open it in Safari, tap the Share button, then **Add to Home Screen**.
   - **Android:** open it in Chrome, tap the three dots, then **Add to Home screen** or **Install app**.

It now opens full screen like a normal app. It needs a signal when you open it (the app loads its building blocks from the internet each time), but once it's open, logging works with patchy gym wifi.

**Your data lives on your phone.** If you delete the app from your home screen or clear Safari's data, it's gone. So either:

- go to **Plan > Backup > Download backup** every now and then, or
- switch on the online backup (below), which saves every change for you.

### Load a programme

1. Open the app and go to **Plan > Import a plan**.
2. Pick `examples/starter-programme.csv` (or your own file, see "Make your own programme" below).
3. Check the preview, give it a name and tap **Start programme**.

Or skip all that: tap **Start an empty session** and add exercises as you go.

The starter programme has no weights in it, because only you know what you lift. Put in a weight you can do for all the reps with one or two left in the tank. Next time, the app shows what you did last time, so you can add a little.

## Online backup (optional)

This saves your data to your own Vercel account every time something changes, so a new phone or a cleared browser is no problem. It's also what lets iPod workouts get back to your phone.

You need it deployed on Vercel first (Option 2 above). Then:

1. In Vercel, open your project and go to **Storage > Create Database > Blob**. Create it and connect it to your project. This adds a setting called `BLOB_READ_WRITE_TOKEN` for you.
2. Go to **Settings > Environment Variables** and add one:
   - Name: `BACKUP_KEY`
   - Value: a long passphrase you make up (think four random words). Anyone with your app's address and this passphrase can read your backup, so make it a good one.
3. Go to **Deployments**, open the menu on the latest one and click **Redeploy**.
4. On your phone, open the app, go to **Plan > Backup**, type the same passphrase and tap **Turn on**.

That's it. Backups are private, and the server keeps a copy for each day so you can roll back.

**Tip:** on a brand new or empty phone, restore your data first (**Restore from online backup** or **Restore file**) before you do anything else. Turning the backup on with an empty app saves that empty app over your latest backup. The daily copies stay, but it's a hassle.

| Setting | Where it goes | Needed? | How to get it |
|---|---|---|---|
| `BLOB_READ_WRITE_TOKEN` | Vercel project | Only for online backup | Added for you when you connect a Blob store |
| `BACKUP_KEY` | Vercel project | Only for online backup | A passphrase you make up |
| `REPS_URL` | `.env` on your computer | Only for the iPod sync | Your app's address, e.g. `https://reps-gym-app-yourname.vercel.app` |
| `REPS_BACKUP_KEY` | `.env` on your computer | Only for the iPod sync | The same passphrase as `BACKUP_KEY` |

Without any of these, the app works fully on its own. You just don't get online backup or the iPod sync.

## Run it on an iPod

The iPod app is called **GYM**. It shows this week's sessions from your programme, you pick one, and you log every set with the click wheel: the wheel changes the number, centre ticks the set, and a rest timer runs between sets. Music keeps playing the whole time.

### Which iPods

It needs [Rockbox](https://www.rockbox.org), free replacement software for old iPods, with Lua plugins and a colour screen.

- **Tested:** iPod classic (6th and 7th generation, Rockbox target `ipod6g`).
- **Should work, not tested:** iPod Video (5th and 5.5th gen), iPod nano 1st and 2nd gen, iPod Color and Photo (4th gen colour). The screens are smaller, so some text may sit tight.
- **Won't work:** iPod touch, iPod shuffle, nano 3rd gen and later (Rockbox doesn't run on them), and black and white screen models.

### Install Rockbox

Follow the official guide for your model: <https://www.rockbox.org/wiki/RockboxUtility>. In short: back up your iPod's music, download **Rockbox Utility**, plug the iPod in, choose your model and click **Install**. Take a moment to read the guide first; it's your iPod and the install changes its startup software.

### Install GYM and put your plan on it

You need [Node.js](https://nodejs.org) (version 20 or newer) on your computer.

1. Load your programme into the app on your phone (see "Load a programme").
2. Get your plan to the computer. Pick one:
   - **With online backup:** copy `.env.example` to a new file called `.env` and fill in `REPS_URL` and `REPS_BACKUP_KEY`.
   - **Without online backup:** in the app, go to **Plan > Backup > Download backup** and get the file (`fitness-backup-<date>.json`) onto your computer.
3. Plug the iPod in (it shows up as a drive), open a terminal in this folder and run one of these:

   ```
   node scripts/ipod_sync.mjs                         # with online backup
   node scripts/ipod_sync.mjs --from fitness-backup-2026-12-07.json   # with a downloaded backup file
   ```

   On a Mac the iPod is found by itself. On Windows or Linux, add where it's mounted, e.g. `--ipod E:\` or `--ipod /media/you/IPOD`.

   This writes this week's plan to `/.rockbox/gym/plan.txt` and copies the app to `/.rockbox/rocks/apps/gym.lua`. If you'd rather copy the app by hand, that's the only file it needs.

4. Eject the iPod. On the iPod, go to **Plugins > Applications > gym**.

Run the sync again whenever you start a new week, so the iPod has the right sessions and your latest weights.

### Log a workout on the iPod

| Button | During a set |
|---|---|
| Wheel | Change the number that's picked |
| `<<` | Pick the weight. Press again to change the step (2.5, 1 or 0.5 kg) |
| `>>` | Pick the reps (or seconds, for a timed exercise) |
| Centre | Tick the set and start the rest timer |
| Hold centre | Fix the last set |
| Play/pause | Play or pause music |
| Menu | Back to the exercise list |

- In the exercise list, do exercises in any order. **Hold centre** on one to swap it for something else.
- During rest, centre skips it and the wheel adds or takes off 15 seconds.
- From the exercise list, **Menu** takes you to Finish: centre saves, `>>` leaves it to carry on later, `<<` throws it away.
- The Music screen can shuffle a folder called `/Music/Gym` if you make one, or all your music.

### Send iPod workouts back to your phone

This needs the online backup switched on and `.env` filled in.

1. Plug the iPod in and run:

   ```
   node scripts/ipod_logs_up.mjs --dry   # shows what it found, sends nothing
   node scripts/ipod_logs_up.mjs         # sends them
   ```

2. Open the app on your phone. A "From the iPod" card shows the workout, and it's added to your history.

Sent logs move to `/.rockbox/gym/sent/` on the iPod so nothing is sent twice. If the iPod's clock was wrong (it says so), add the time you finished: `--ended "2026-12-07 19:30"`.

## Make your own programme

A programme is a CSV file (a spreadsheet saved as CSV). One row per exercise per week:

```
Week,Day,Exercise,Sets,Reps,Weight
1,Push,Bench Press,4,8,60kg
1,Push,Incline Dumbbell Press,3,10,20kg
1,Pull,Lat Pulldown,3,10,
1,Legs,Back Squat,4,8,80kg
2,Push,Bench Press,4,6,62.5kg
```

- **Week:** 1, 2, 3 and so on.
- **Day:** the session's name (Push, Legs A, Upper). You can do them in any order, on any day. A week moves on when you've done all its sessions, not when the calendar says so.
- **Sets** and **Reps:** whole numbers. For timed exercises (planks, holds, carries), put the seconds in Reps.
- **Weight:** optional.
- Notes in brackets, like `Romanian Deadlift (slow, 3 sec down)`, show in the app but don't count as part of the name.

You can write it in Google Sheets, Excel or Numbers, or ask an AI to write it for you in this format. Check it before you import it:

```
python3 scripts/validate_plan_csv.py my-plan.csv
```

You can also change a programme inside the app: on **Train**, tap **Edit** under a session, or swap an exercise and choose "For the rest of the programme".

## Change the app with Claude Code

Everything is in plain files, so you can ask an AI coding tool to change it. With [Claude Code](https://claude.com/claude-code):

1. Install it and open a terminal in this folder.
2. Run `claude` and ask for what you want in plain English, for example:
   - "Make the main colour blue instead of yellow."
   - "Add a food log tab with calories and protein for each day."
   - "Make the rest timer default to 2 minutes."
   - "Write me a 4 day upper/lower programme CSV in the Reps format."
3. Open `index.html` in your browser to check the change, then push it to GitHub and Vercel updates your app by itself.

`CLAUDE.md` in this folder tells Claude how the project fits together and what not to break (mainly: don't change how data is stored, or people's logged workouts stop loading).

## Checks

```
node scripts/test_inbox_api.mjs     # tests the iPod inbox function with a fake store, offline
sh scripts/check_gym_lua.sh         # checks the iPod app for Rockbox's limits (needs luac, e.g. brew install lua)
python3 scripts/validate_plan_csv.py examples/starter-programme.csv
```

## Your data and privacy

- Workouts, plans, bodyweight and settings are saved in your browser's storage. Progress photos are saved in the browser's database. None of it leaves your phone unless you switch on the online backup.
- The online backup goes to a private store on your own Vercel account. Nobody else, including Sam, can see it.
- Progress photos are never sent to the online backup. They're only in the downloaded backup file.
- No analytics, no ads, no tracking.

## Licence

MIT, see `LICENSE`. The fonts (Bricolage Grotesque and Familjen Grotesk) are under the SIL Open Font Licence, see `fonts/`.

This is a personal project shared as is. It isn't medical or training advice; lift sensibly.
