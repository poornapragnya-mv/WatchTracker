# Watch Tracker

Your own database of every movie and series you've watched, with posters, collections, a quick
checklist mode, stats, and import/export. It runs on a spare Android phone at home, and your
laptop and main phone open it in the browser over your home Wi-Fi. One library, shared by all
your devices, stored in a single file that you own.

- Movies, series, anime, K-dramas, animation, specials: anything on TMDB
- Status (Watched / Watching / Plan to watch / Dropped), date, rating out of 10, notes, seasons finished
- Collections with sub-sections (Marvel, DC, Horror…) and a tap-to-tick checklist mode
- Marvel & DC starter checklist built in
- Stats: totals, by type, genre, country, year, and progress per collection
- Export to JSON / CSV / database file; import your backups plus Letterboxd, IMDb and Trakt exports
- Dark mode, works on phone and desktop, posters cached on the server phone

---

## 1. Get a free TMDB key (5 minutes, once)

1. Create a free account at <https://www.themoviedb.org/signup>.
2. Go to **Settings > API** (<https://www.themoviedb.org/settings/api>) and request an API key
   ("Developer", personal/non-commercial use).
3. Copy either the **API Key** (short) or the **API Read Access Token** (long). Both work.

You'll paste it into a file called `.env` in step 2.3 below.

---

## 2. Set up the server phone (Android + Termux)

Use a spare phone that can stay plugged in at home. Everything below is typed into the Termux app.
Long-press in Termux to paste.

### 2.1 Install Termux from F-Droid (not the Play Store)

The Play Store version of Termux is old and broken. Use F-Droid:

1. On the server phone, open <https://f-droid.org> and install the F-Droid app
   (Android will ask you to allow installing from your browser: allow it).
2. In F-Droid, search and install **Termux**, **Termux:Boot** and **Termux:API**.
3. Open **Termux:Boot** once (just open and close it). This lets it start things after a reboot.
4. Open **Termux** and run:

```bash
pkg update -y && pkg upgrade -y
pkg install -y nodejs-lts git termux-api iproute2 procps nano
node --version
```

The last line should print `v22.13` or newer (`v24...` is perfect).

### 2.2 Get the code onto the phone

The code is in a **private** GitHub repository. GitHub needs a token (a long password just for this)
the first time:

1. On any device, open <https://github.com/settings/personal-access-tokens/new>.
2. Name it `watch-tracker-phone`, set **Repository access** to *Only select repositories* and pick
   the `WatchTracker` repo, under **Permissions > Contents** choose *Read-only*, then **Generate**.
3. Copy the token. In Termux:

```bash
cd ~
git clone https://github.com/<your-github-username>/WatchTracker.git
```

When it asks for **Username** type your GitHub username. For **Password** paste the token
(nothing shows while you paste; that's normal). Then save it so updates don't ask again:

```bash
cd ~/WatchTracker
git config credential.helper store
```

(The token is saved in a file only Termux can read. It's read-only and limited to this one repo.)

No build step is needed on the phone: the web pages are already built and included.

### 2.3 Add your TMDB key

```bash
cd ~/WatchTracker
cp .env.example .env
nano .env
```

On the line `TMDB_API_KEY=` paste your key right after the `=` (no spaces, no quotes).
Save with **Ctrl+O**, **Enter**, then exit with **Ctrl+X**. (In Termux the Ctrl key is on the extra
row above the keyboard.)

Optional but recommended: keep the daily backups in the phone's normal storage, where you can see
them in the Files app and copy them off easily:

```bash
termux-setup-storage        # tap "Allow" on the pop-up
```

then in `nano .env` change the backup line to:

```
BACKUP_DIR=~/storage/shared/WatchTracker/backups
```

### 2.4 Run it and find the address

```bash
bash ~/WatchTracker/scripts/start.sh
bash ~/WatchTracker/scripts/my-ip.sh
```

`my-ip.sh` prints something like `http://192.168.1.23:3000`. Open that address in the browser on your
laptop or main phone (they must be on the same Wi-Fi). Bookmark it, or on your phone use the browser
menu's **Add to Home screen** to get an app icon.

If `my-ip.sh` can't find it: on the server phone go to **Settings > Wi-Fi > (your network) > IP address**.

> Tip: in your router's settings, "reserve" or "fix" this phone's IP address so the link never changes.

Stop it any time with `bash ~/WatchTracker/scripts/stop.sh`.

### 2.5 Keep it running

1. **Wake lock**: `start.sh` already runs `termux-wake-lock`. You'll see a Termux notification
   saying "wake lock held". Leave it.
2. **Battery optimisation off**: Settings > Apps > Termux > Battery > **Unrestricted**
   (wording varies: "Don't optimise" / "No restrictions"). Do the same for **Termux:Boot**.
   On Samsung also remove Termux from *Sleeping apps*; on Xiaomi enable *Autostart*.
3. **Start automatically after a reboot** (uses Termux:Boot):

```bash
mkdir -p ~/.termux/boot
cp ~/WatchTracker/scripts/termux-boot-start.sh ~/.termux/boot/start-watch-tracker
chmod +x ~/.termux/boot/start-watch-tracker
```

Test it: restart the phone, wait a minute (no need to open Termux), and reload the site on your laptop.

4. Keep the phone plugged in. Many phones have a "protect battery / limit to 85%" charging option:
   turn it on so the battery lasts.

### 2.6 First steps in the app

1. Open **Import / Backup** and tap **Import starter list**. It looks up every Marvel and DC title on
   TMDB (takes a minute or two), creates the **Marvel** and **DC** collections with all sections,
   and ticks the ones you've seen.
2. Anything it couldn't match, or wasn't 100% sure about, is listed under **Needs fixing** with a
   **Search** button. Fix those by hand, then **Dismiss**.
3. Use **Search** to add anything else. **+ Add** puts it in *Plan to watch*; **✓ Watched** marks it seen.
   Tap any poster to set rating, date, notes, seasons, and collections.

---

## 3. Back up your data

Your whole library is one file on the server phone: `~/WatchTracker/data/watchtracker.db`
(posters are just a cache and re-download on their own).

- **Export buttons** (Import / Backup page): *Export JSON* is the full backup; *Export CSV* opens in
  Excel / Google Sheets; *Download database file* gives you the raw SQLite file. Do one now and then
  and keep it in Google Drive or on your laptop.
- **Automatic daily backup**: once a day the server saves a copy to `BACKUP_DIR` and keeps the last 14.
  If you set `BACKUP_DIR=~/storage/shared/WatchTracker/backups`, they're in the phone's **Files** app
  under *WatchTracker > backups*, so you can copy them to a PC with a USB cable.
- **Restore**: on a fresh install, open Import / Backup and choose your `.json` backup. Imports merge
  (they never delete anything and skip duplicates), so it's safe to import the same file twice.
  To restore a raw `.db` file instead: stop the server, replace `data/watchtracker.db` with it, start again.

---

## 4. Updating the app later

When there's a new version on GitHub, run this in Termux on the server phone:

```bash
bash ~/WatchTracker/scripts/update.sh
```

It stops the server, downloads the changes, and starts it again. Your data folder is never touched by updates.

---

## 5. Optional: use it away from home with Tailscale (not set up by default)

By default the app is only reachable on your home Wi-Fi. If you want it on mobile data too
**without** putting it on the public internet, Tailscale makes a private network between your own devices:

1. Install the **Tailscale** app on the server phone and on each device you want to use, and sign in
   with the same account on all of them.
2. In the Tailscale app on the server phone, note its address (looks like `100.x.y.z`).
3. From your other devices, open `http://100.x.y.z:3000`.

Only devices signed into your Tailscale account can reach it. Don't use port forwarding on your router:
that would expose the app (which has no login) to the whole internet.

---

## 6. Trying it on the laptop (optional)

Needs Node.js 22.13+ (<https://nodejs.org>).

```bash
cd WatchTracker
copy .env.example .env        # Windows (use "cp" on Mac/Linux), then put your key in .env
npm start
```

Open <http://localhost:3000>. This makes a separate library on the laptop; your real one lives on the
server phone. (You can move data either way with Export JSON then Import.)

---

## Import formats

| Source | What to upload | Notes |
| --- | --- | --- |
| This app | `watchtracker-*.json` or `.csv` | Full restore. JSON also restores collections. |
| Letterboxd | `ratings.csv`, `watched.csv`, `diary.csv`, `watchlist.csv` from the export zip | Ratings x2 to make them out of 10. File named *watchlist* becomes Plan to watch. |
| IMDb | Your ratings or watchlist CSV | Matched by IMDb id, so it's exact. |
| Trakt | CSV or JSON exports (watched/history/watchlist/ratings) | Movies become Watched, shows become Watching (tick seasons yourself). |
| Anything else | A CSV with a `title` (or `name`) column, plus optional `year`, `type`, `status`, `rating`, `date`, `notes` | Matched on TMDB by title and year. |

Unmatched rows are listed under **Needs fixing**.

---

## Troubleshooting

| Problem | Fix |
| --- | --- |
| Site won't open from the laptop | Both devices on the same Wi-Fi? Is the server running (`bash scripts/start.sh`)? Did the phone's IP change (`bash scripts/my-ip.sh`)? Some "guest" Wi-Fi networks block devices from seeing each other. |
| "TMDB key missing" | Put the key in `~/WatchTracker/.env` and restart: `bash scripts/stop.sh && bash scripts/start.sh` |
| "TMDB rejected the API key" | The key was pasted wrong. Copy it again from TMDB settings. |
| Server stops after a while | Battery optimisation is still on for Termux (step 2.5). |
| `node` says it's too old | `pkg upgrade && pkg install nodejs-lts` |
| See what the server is doing | `tail -n 50 ~/WatchTracker/data/server.log` |

---

## TMDB attribution

This product uses the TMDB API but is not endorsed or certified by TMDB. The notice is shown at the bottom
of every page. TMDB's terms also ask apps to show the TMDB logo: download an approved logo from
<https://www.themoviedb.org/about/logos-attribution>, save it as `web/public/tmdb-logo.svg`, and rebuild.
It will then appear next to the notice automatically.

---

## For developers

```
server/            Node.js server, no npm dependencies (built-in node:sqlite, http, fetch)
  index.js         entry point (reads .env, opens the DB, starts HTTP + daily backup)
  app.js           API routes, poster + static file serving
  repo.js          all SQL lives here (swap this module to add sync/cloud later)
  tmdb.js          TMDB client with a SQLite response cache
  match.js         title/year/type matching
  checklist.js     ☐/☑ checklist parser
  importers.js     JSON/CSV/Letterboxd/IMDb/Trakt import, merge rules
web/               React + Vite + TypeScript frontend, built into ../public
public/            built frontend (committed, so the phone needs no build tools)
tests/             node:test suite with an offline fake TMDB
```

- `npm test` runs the server tests (offline).
- `npm run build` rebuilds the frontend into `public/` (run `npm install` in `web/` once first). Commit `public/` afterwards.
- `npm run dev:web` runs the Vite dev server with hot reload, proxying `/api` to `npm start` on port 3000.
- The browser talks only to `/api/*`, so syncing or hosting elsewhere later means changing the server, not the UI.
