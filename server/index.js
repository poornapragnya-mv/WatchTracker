// Entry point: `npm start` (or `node server/index.js`).
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`Node.js ${process.versions.node} is too old. Watch Tracker needs Node 22.13 or newer (built-in SQLite).`);
  console.error('On the phone run:  pkg upgrade && pkg install nodejs-lts');
  process.exit(1);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = path.join(root, '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const { openDb } = await import('./db.js');
const { createApp, lanAddresses } = await import('./app.js');

const resolveDir = (p, fallback) => path.resolve(root, (p || fallback).replace(/^~(?=$|\/)/, process.env.HOME || '~'));
const port = Number(process.env.PORT) || 3000;
const host = process.env.HOST || '0.0.0.0';
const dataDir = resolveDir(process.env.DATA_DIR, 'data');
const dbFile = path.join(dataDir, 'watchtracker.db');
const backupDir = resolveDir(process.env.BACKUP_DIR, path.join(dataDir, 'backups'));

const db = openDb(dbFile);
const app = createApp({
  db,
  dbFile,
  dataDir,
  backupDir,
  port,
  publicDir: path.join(root, 'public'),
  starterFile: path.join(root, 'server', 'starter-checklist.txt'),
  tmdbKey: (process.env.TMDB_API_KEY || '').trim(),
  // Only for testing against a fake TMDB; leave unset normally.
  tmdbBaseUrl: process.env.TMDB_BASE_URL || undefined,
  imageBase: process.env.TMDB_IMAGE_BASE || undefined,
  log: (m) => console.log(m),
});

if (process.env.DAILY_BACKUP !== 'off') app.backups.start();
// Daily: new seasons for series you follow + new franchise movies (powers "New releases").
if (process.env.DAILY_REFRESH !== 'off' && app.tmdb.configured) app.discover.startDaily();

const server = http.createServer((req, res) => app.handle(req, res));
server.listen(port, host, () => {
  console.log(`Watch Tracker is running.`);
  console.log(`  On this device:   http://localhost:${port}`);
  for (const a of lanAddresses(port)) console.log(`  On your Wi-Fi:    ${a}`);
  if (!app.tmdb.configured) console.log('  ! TMDB_API_KEY is not set yet: search and imports need it (see README).');
  console.log(`  Database: ${dbFile}`);
});

const shutdown = () => {
  server.close();
  try {
    db.close();
  } catch {}
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
