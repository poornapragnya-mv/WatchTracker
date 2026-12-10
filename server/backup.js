// Database snapshots. VACUUM INTO writes a clean, consistent copy even while the app is running.
import fs from 'node:fs';
import path from 'node:path';

export function snapshot(db, file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (fs.existsSync(file)) fs.unlinkSync(file);
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  return file;
}

export function createBackups({ db, repo, dir, keep = 14, log = console.log }) {
  function list() {
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir)
      .filter((f) => /^watchtracker-\d{4}-\d{2}-\d{2}\.db$/.test(f))
      .sort()
      .reverse()
      .map((f) => ({ file: f, bytes: fs.statSync(path.join(dir, f)).size }));
  }

  function runDaily(force = false) {
    const today = new Date().toLocaleDateString('sv'); // local YYYY-MM-DD
    if (!force && repo.getMeta('last_backup_day') === today) return null;
    const file = path.join(dir, `watchtracker-${today}.db`);
    snapshot(db, file);
    repo.setMeta('last_backup_day', today);
    for (const old of list().slice(keep)) fs.unlinkSync(path.join(dir, old.file));
    log(`[backup] saved ${file}`);
    return file;
  }

  function start() {
    const tick = () => {
      try {
        runDaily();
      } catch (e) {
        log(`[backup] failed: ${e.message}`);
      }
    };
    tick();
    return setInterval(tick, 60 * 60 * 1000).unref();
  }

  return { dir, list, runDaily, start };
}
