// HTTP API + static file server, built on Node's http module (no framework needed).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRepo, httpError } from './repo.js';
import { createTmdb } from './tmdb.js';
import { createLibrary, seriesStatus } from './library.js';
import { createPosters } from './posters.js';
import { createBackups, snapshot } from './backup.js';
import { detectAndParse, importItems, importChecklist } from './importers.js';
import { exportJson, exportCsv } from './exporters.js';
import { computeStats } from './stats.js';
import { buildFranchises } from './franchises.js';
import { createSnaps } from './snaps.js';
import { createDiscover } from './discover.js';
import { startJob, getJob } from './jobs.js';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
};

export function createApp(config) {
  const { db, publicDir, dataDir, tmdbKey, tmdbBaseUrl, imageBase, fetchImpl, backupDir, starterFile, log = () => {} } = config;
  const repo = createRepo(db);
  const tmdb = createTmdb({ db, key: tmdbKey, baseUrl: tmdbBaseUrl, fetchImpl });
  const posters = createPosters({ dir: path.join(dataDir, 'posters'), imageBase, fetchImpl });
  const library = createLibrary({ repo, tmdb, posters });
  const backups = createBackups({ db, repo, dir: backupDir, log });
  const ctx = { repo, tmdb, library };
  const snaps = createSnaps({ repo, tmdb, library, dataDir });
  const discover = createDiscover({ repo, tmdb, library, log });

  const routes = [];
  const route = (method, pattern, handler) => {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '$');
    routes.push({ method, re, keys, handler });
  };
  const idParam = (v) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n <= 0) throw httpError(400, 'Invalid id');
    return n;
  };
  const withCollections = (t) => t && { ...t, collection_ids: repo.db.prepare('SELECT collection_id FROM collection_items WHERE title_id = ?').all(t.id).map((r) => r.collection_id) };

  // ---------- API ----------
  route('GET', '/api/app', () => {
    const f = path.join(dataDir, 'app', 'version.json');
    return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : { versionCode: 0 };
  });

  route('GET', '/api/health', () => ({ ok: true, tmdb: tmdb.configured, version: 1 }));

  route('GET', '/api/search', async ({ query }) => {
    const q = String(query.get('q') || '').trim();
    if (!q) return { results: [] };
    const page = Math.max(1, Math.min(50, Number(query.get('page')) || 1));
    const data = await tmdb.searchMulti(q, page);
    for (const r of data.results) {
      const t = repo.findByTmdb(r.media_type, r.tmdb_id);
      r.library_id = t?.id ?? null;
      r.status = t?.status ?? null;
    }
    return data;
  });

  route('GET', '/api/titles', () => ({ titles: repo.listTitles() }));

  route('POST', '/api/titles', async ({ body }) => {
    const { title, created } = await library.ensureTitle(body.media_type, body.tmdb_id);
    if (body.status !== undefined && (created || !title.status)) repo.updateUser(title.id, { status: body.status });
    if (body.collection_id) repo.addToCollection(idParam(body.collection_id), title.id);
    return { title: withCollections(repo.getTitle(title.id)), created };
  });

  route('GET', '/api/titles/:id', ({ params }) => {
    const t = repo.getTitle(idParam(params.id));
    if (!t) throw httpError(404, 'Not found');
    return { title: withCollections(t) };
  });

  route('PATCH', '/api/titles/:id', ({ params, body }) => {
    const id = idParam(params.id);
    const before = repo.getTitle(id);
    if (!before) throw httpError(404, 'Not found');
    const patch = { ...body };
    // Ticking seasons keeps the status in step unless the user set one explicitly.
    if ('seasons_done' in patch && !('status' in patch) && before.media_type === 'tv') {
      const st = seriesStatus(before, patch.seasons_done.map(Number));
      if (st && st !== before.status && before.status !== 'dropped') patch.status = st;
    }
    return { title: withCollections(repo.updateUser(id, patch)) };
  });

  route('DELETE', '/api/titles/:id', ({ params }) => ({ deleted: repo.deleteTitle(idParam(params.id)) }));

  route('POST', '/api/titles/:id/refresh', async ({ params }) => ({ title: withCollections(await library.refresh(idParam(params.id))) }));

  route('GET', '/api/collections', () => ({
    collections: repo.listCollections().map((c) => ({ ...c, progress: repo.collectionProgress(c.id) })),
  }));
  route('POST', '/api/collections', ({ body }) => ({ collection: repo.createCollection(body.name, body.parent_id ?? null) }));
  route('PATCH', '/api/collections/:id', ({ params, body }) => ({ collection: repo.renameCollection(idParam(params.id), body.name) }));
  route('DELETE', '/api/collections/:id', ({ params }) => ({ deleted: repo.deleteCollection(idParam(params.id)) }));
  route('GET', '/api/collections/:id/items', ({ params }) => {
    const id = idParam(params.id);
    if (!repo.getCollection(id)) throw httpError(404, 'Not found');
    return { items: repo.collectionItems(id) };
  });
  route('POST', '/api/collections/:id/items', ({ params, body }) => {
    const id = idParam(params.id);
    if (!repo.getCollection(id)) throw httpError(404, 'Collection not found');
    if (!repo.getTitle(idParam(body.title_id))) throw httpError(404, 'Title not found');
    return { added: repo.addToCollection(id, idParam(body.title_id)) };
  });
  route('DELETE', '/api/collections/:id/items/:titleId', ({ params }) => ({
    removed: repo.removeFromCollection(idParam(params.id), idParam(params.titleId)),
  }));

  route('GET', '/api/stats', () => computeStats(repo));

  route('GET', '/api/issues', () => ({ issues: repo.listIssues() }));
  route('DELETE', '/api/issues/:id', ({ params }) => ({ deleted: repo.deleteIssue(idParam(params.id)) }));
  route('DELETE', '/api/issues', () => (repo.clearIssues(), { cleared: true }));

  route('POST', '/api/import', ({ body }) => {
    let parsed;
    try {
      parsed = detectAndParse(body.content, body.filename || '');
    } catch (e) {
      throw httpError(400, e.message);
    }
    const job = startJob('import', (progress) => importItems(ctx, parsed, { source: `${parsed.format}: ${body.filename || 'upload'}`, onProgress: progress }));
    return { job, format: parsed.format, count: parsed.items.length };
  });

  route('POST', '/api/checklist', ({ body }) => {
    if (!tmdb.configured) throw httpError(503, 'TMDB key missing: add TMDB_API_KEY to the .env file and restart.');
    const text = body.starter ? fs.readFileSync(starterFile, 'utf8') : String(body.text || '');
    if (!text.trim()) throw httpError(400, 'Paste a checklist first.');
    const job = startJob('checklist', (progress) =>
      importChecklist(ctx, text, { source: body.starter ? 'Starter checklist' : 'Checklist', defaultRoot: body.root || 'Checklist', onProgress: progress }),
    );
    return { job };
  });

  route('POST', '/api/franchises', () => {
    if (!tmdb.configured) throw httpError(503, 'TMDB key missing: add TMDB_API_KEY to the .env file and restart.');
    return { job: startJob('franchises', (progress) => buildFranchises(ctx, { onProgress: progress })) };
  });

  // Screenshot -> watchlist (used by the Android app). Body: { image: base64 }.
  route('POST', '/api/snap', async ({ body }) => {
    if (!tmdb.configured) throw httpError(503, 'TMDB key missing: add TMDB_API_KEY to the .env file and restart.');
    return snaps.submit(body.image);
  });
  route('GET', '/api/snaps', () => ({ snaps: snaps.recent() }));

  // ---- Discover ----
  route('GET', '/api/titles/:id/providers', async ({ params, query }) => {
    const t = repo.getTitle(idParam(params.id));
    if (!t) throw httpError(404, 'Not found');
    return discover.providers(t, String(query.get('region') || 'JP').toUpperCase().slice(0, 2));
  });
  route('GET', '/api/upcoming', () => ({ items: discover.upcoming() }));
  route('GET', '/api/recommend', async () => ({ results: await discover.recommend() }));
  route('GET', '/api/wrapped', ({ query }) => discover.wrapped(query.get('year')));

  route('GET', '/api/jobs/:id', ({ params }) => {
    const job = getJob(params.id);
    if (!job) throw httpError(404, 'Job not found');
    return { job };
  });

  route('GET', '/api/backups', () => ({
    dir: backups.dir,
    backups: backups.list(),
    last: repo.getMeta('last_backup_day'),
    posters: posters.stats(),
    db_bytes: dbSize(config.dbFile),
    addresses: lanAddresses(config.port),
  }));
  route('POST', '/api/backups', () => ({ file: path.basename(backups.runDaily(true)) }));

  // ---------- downloads ----------
  const stamp = () => new Date().toLocaleDateString('sv');
  const download = (res, name, type, body) => {
    res.writeHead(200, { 'content-type': type, 'content-disposition': `attachment; filename="${name}"`, 'cache-control': 'no-store' });
    res.end(body);
  };

  async function handle(req, res) {
    const url = new URL(req.url, 'http://local');
    const pathname = decodeURIComponent(url.pathname);
    try {
      if (req.method === 'GET' && pathname === '/api/export.json')
        return download(res, `watchtracker-${stamp()}.json`, 'application/json', JSON.stringify(exportJson(repo), null, 2));
      if (req.method === 'GET' && pathname === '/api/export.csv')
        return download(res, `watchtracker-${stamp()}.csv`, 'text/csv; charset=utf-8', '﻿' + exportCsv(repo));
      if (req.method === 'GET' && pathname === '/api/export.db') {
        const tmp = path.join(os.tmpdir(), `watchtracker-dl-${process.pid}-${Date.now()}.db`);
        snapshot(db, tmp);
        res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename="watchtracker-${stamp()}.db"` });
        return fs.createReadStream(tmp).on('close', () => fs.rm(tmp, () => {})).pipe(res);
      }
      if (req.method === 'GET' && pathname.startsWith('/img/')) return await servePoster(res, pathname);
      // Android app self-update: the published APK lives in data/app (see android/publish.sh).
      if (req.method === 'GET' && pathname === '/WatchTracker.apk') {
        const apk = path.join(dataDir, 'app', 'WatchTracker.apk');
        if (!fs.existsSync(apk)) throw httpError(404, 'No app published yet');
        res.writeHead(200, { 'content-type': 'application/vnd.android.package-archive', 'content-length': fs.statSync(apk).size, 'cache-control': 'no-store' });
        return fs.createReadStream(apk).pipe(res);
      }

      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = pathname.match(r.re);
        if (!m) continue;
        const params = Object.fromEntries(r.keys.map((k, i) => [k, m[i + 1]]));
        const body = ['POST', 'PATCH', 'PUT'].includes(req.method) ? await readJson(req) : {};
        const out = await r.handler({ params, query: url.searchParams, body, req });
        return sendJson(res, 200, out);
      }
      if (pathname.startsWith('/api/')) throw httpError(404, 'Unknown API route');
      if (req.method !== 'GET' && req.method !== 'HEAD') throw httpError(405, 'Method not allowed');
      return serveStatic(res, pathname);
    } catch (e) {
      const status = e.status || 500;
      if (status >= 500) log(`[error] ${req.method} ${pathname}: ${e.stack || e.message}`);
      if (!res.headersSent) sendJson(res, status, { error: e.message || 'Server error' });
      else res.end();
    }
  }

  async function servePoster(res, pathname) {
    const [, , size, file] = pathname.split('/');
    if (!posters.valid(size, file)) throw httpError(400, 'Bad image path');
    let p;
    try {
      p = await posters.get(size, file);
    } catch {
      throw httpError(404, 'Poster unavailable');
    }
    const head = Buffer.alloc(4);
    const fd = fs.openSync(p, 'r');
    fs.readSync(fd, head, 0, 4, 0);
    fs.closeSync(fd);
    const type = head.toString('utf8').startsWith('<') ? 'image/svg+xml' : MIME[path.extname(file)] || 'image/jpeg';
    res.writeHead(200, {
      'content-type': type,
      'cache-control': 'public, max-age=31536000, immutable',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
      'x-content-type-options': 'nosniff',
    });
    fs.createReadStream(p).pipe(res);
  }

  function serveStatic(res, pathname) {
    const root = path.resolve(publicDir);
    let file = path.resolve(root, '.' + pathname);
    if (!file.startsWith(root)) throw httpError(403, 'Forbidden');
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, 'index.html'); // SPA fallback
    if (!fs.existsSync(file)) {
      res.writeHead(500, { 'content-type': 'text/plain' });
      return res.end('Frontend not built: run "npm run build" on the laptop (public/ folder is missing).');
    }
    const ext = path.extname(file);
    const immutable = file.includes(`${path.sep}assets${path.sep}`);
    res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache' });
    fs.createReadStream(file).pipe(res);
  }

  return { handle, repo, tmdb, backups, library, discover };
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
}

function readJson(req, limit = 25 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(httpError(413, 'File too large (max 25 MB)'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(httpError(400, 'Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function dbSize(file) {
  try {
    return fs.statSync(file).size;
  } catch {
    return 0;
  }
}

export function lanAddresses(port) {
  const out = [];
  try {
    for (const list of Object.values(os.networkInterfaces())) {
      for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(`http://${a.address}:${port}`);
    }
  } catch {
    // Newer Android versions block this call inside Termux; the README shows how to find the IP instead.
  }
  return out;
}
