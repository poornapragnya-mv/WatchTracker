import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { openDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import { parseChecklist, parseItem } from '../server/checklist.js';
import { parseCsv } from '../server/csv.js';
import { pickBest, similarity } from '../server/match.js';
import { fakeFetch } from './fake-tmdb.js';

function makeServer({ key = 'testkey' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wt-'));
  const dbFile = path.join(dir, 'watchtracker.db');
  const db = openDb(dbFile);
  const calls = [];
  const app = createApp({
    db,
    dbFile,
    dataDir: dir,
    backupDir: path.join(dir, 'backups'),
    port: 0,
    publicDir: path.join(dir, 'public'),
    starterFile: new URL('../server/starter-checklist.txt', import.meta.url).pathname.replace(/^\/(\w:)/, '$1'),
    tmdbKey: key,
    tmdbBaseUrl: 'https://tmdb.test/3',
    imageBase: 'https://img.test/t/p',
    fetchImpl: fakeFetch(calls),
  });
  const server = http.createServer((req, res) => app.handle(req, res));
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () => {
      const base = `http://127.0.0.1:${server.address().port}`;
      const api = async (method, url, body) => {
        const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
        const text = await res.text();
        let data;
        try {
          data = JSON.parse(text);
        } catch {
          data = text;
        }
        return { status: res.status, data, headers: res.headers };
      };
      const waitJob = async (id) => {
        for (let i = 0; i < 200; i++) {
          const { data } = await api('GET', `/api/jobs/${id}`);
          if (data.job.status !== 'running') return data.job;
          await new Promise((r) => setTimeout(r, 20));
        }
        throw new Error('job timeout');
      };
      resolve({ base, api, waitJob, calls, dir, close: () => new Promise((r) => {
        server.close(() => (db.close(), r()));
        server.closeAllConnections();
      }) });
    }),
  );
}

// ---------- pure functions ----------
test('checklist parser: sections, hints, seasons, parts', () => {
  const { groups } = parseChecklist(`MARVEL\n\nMCU movies\n☐ Iron Man (2008)\n☑ Spider-Man: No Way Home (2021)\n\nMCU series and specials\n☑ Loki season 1 (2021)\n☐ Werewolf by Night, special (2022)\n\nDC\nDC animated movies\n☐ The Dark Knight Returns, Parts 1 and 2 (2012–13)\n`);
  assert.deepEqual(groups.map((g) => g.path.join(' / ')), ['Marvel / MCU movies', 'Marvel / MCU series and specials', 'DC / DC animated movies']);
  assert.equal(groups[0].items[1].checked, true);
  const loki = groups[1].items[0];
  assert.equal(loki.name, 'Loki');
  assert.equal(loki.season, 1);
  assert.equal(loki.mediaHint, 'tv');
  const wbn = groups[1].items[1];
  assert.equal(wbn.mediaHint, 'movie');
  assert.equal(wbn.kindHint, 'special');
  assert.deepEqual(groups[2].items.map((i) => [i.name, i.year]), [['The Dark Knight Returns, Part 1', 2012], ['The Dark Knight Returns, Part 2', 2013]]);
});

test('starter checklist parses into Marvel and DC with sub-sections', () => {
  const text = fs.readFileSync(new URL('../server/starter-checklist.txt', import.meta.url), 'utf8');
  const { groups } = parseChecklist(text);
  const roots = new Set(groups.map((g) => g.path[0]));
  assert.deepEqual([...roots], ['Marvel', 'DC']);
  assert.equal(groups.length, 16);
  const checked = groups.flatMap((g) => g.items).filter((i) => i.checked).map((i) => i.name);
  assert.deepEqual(checked, ['Spider-Man: No Way Home', 'Guardians of the Galaxy Vol. 3', 'Loki', 'Ultimate Spider-Man']);
});

test('parseItem handles dates and ranges', () => {
  assert.equal(parseItem('Avengers: Doomsday (Dec 18, 2026)')[0].year, 2026);
  assert.equal(parseItem('Teen Titans Go! (2013–)')[0].ranged, true);
  assert.equal(parseItem('Daredevil, Netflix (2015–18)')[0].name, 'Daredevil');
});

test('matching prefers year and type', () => {
  const c = (title, year, media_type, animated = false) => ({ tmdb_id: `${title}${year}${media_type}`, title, original_title: title, year, media_type, animated, vote_count: 100 });
  const cands = [c('The Punisher', 2004, 'movie'), c('The Punisher', 2017, 'tv'), c('The Punisher', 1989, 'movie')];
  assert.equal(pickBest({ name: 'The Punisher', year: 2004, mediaHint: 'movie' }, cands).match.year, 2004);
  assert.equal(pickBest({ name: 'The Punisher', year: 2017, mediaHint: 'tv' }, cands).match.media_type, 'tv');
  const sg = [c('Supergirl', 2015, 'tv'), c('Supergirl', 2026, 'movie'), c('Supergirl', 1984, 'movie')];
  assert.equal(pickBest({ name: 'Supergirl', year: 2026, mediaHint: null }, sg).match.year, 2026);
  const sm = [c('Spider-Man', 2002, 'movie'), c('Spider-Man', 2017, 'tv', true), c('Spider-Man', 1994, 'tv', true)];
  const r = pickBest({ name: 'Spider-Man', year: 2017, mediaHint: 'tv', animated: true }, sm);
  assert.equal(r.match.year, 2017);
  assert.equal(pickBest({ name: 'Totally Unknown Thing', year: 2001 }, sm).match, null);
  assert.ok(similarity('Shang-Chi', 'Shang-Chi and the Legend of the Ten Rings') > 0.8);
  assert.equal(similarity('Batman and Robin', 'Batman & Robin'), 1);
});

test('csv parser handles quotes, commas and newlines', () => {
  assert.deepEqual(parseCsv('a,b\n"x, y","he said ""hi""\nbye"\n'), [['a', 'b'], ['x, y', 'he said "hi"\nbye']]);
});

// ---------- API ----------
let s;
before(async () => (s = await makeServer()));
after(async () => s.close());

test('search returns TMDB results with library flags', async () => {
  const { status, data } = await s.api('GET', '/api/search?q=Iron%20Man');
  assert.equal(status, 200);
  assert.ok(data.results.length >= 2);
  assert.equal(data.results[0].library_id, null);
});

test('add, edit, seasons and delete a title', async () => {
  const sr = (await s.api('GET', '/api/search?q=Loki')).data.results[0];
  const add = await s.api('POST', '/api/titles', { media_type: sr.media_type, tmdb_id: sr.tmdb_id, status: 'plan' });
  assert.equal(add.status, 200);
  const t = add.data.title;
  assert.equal(t.kind, 'series');
  assert.equal(t.seasons.length, 2);
  // adding again does not duplicate
  const again = await s.api('POST', '/api/titles', { media_type: sr.media_type, tmdb_id: sr.tmdb_id });
  assert.equal(again.data.created, false);
  let p = await s.api('PATCH', `/api/titles/${t.id}`, { seasons_done: [1] });
  assert.equal(p.data.title.status, 'watching');
  p = await s.api('PATCH', `/api/titles/${t.id}`, { seasons_done: [1, 2], rating: 9, notes: 'great', watched_date: '2026-12-01' });
  assert.equal(p.data.title.status, 'watched');
  assert.equal(p.data.title.rating, 9);
  assert.equal((await s.api('PATCH', `/api/titles/${t.id}`, { rating: 11 })).status, 400);
  assert.equal((await s.api('PATCH', `/api/titles/${t.id}`, { status: 'nope' })).status, 400);
  // search now shows it as in library
  const sr2 = (await s.api('GET', '/api/search?q=Loki')).data.results[0];
  assert.equal(sr2.library_id, t.id);
});

test('posters are fetched once and then served from the cache', async () => {
  const before = s.calls.filter((c) => c.includes('p1000.jpg')).length;
  const r1 = await fetch(`${s.base}/img/w342/p1000.jpg`);
  assert.equal(r1.status, 200);
  await fetch(`${s.base}/img/w342/p1000.jpg`);
  const after = s.calls.filter((c) => c.includes('p1000.jpg')).length;
  assert.equal(after - before, 1);
  assert.equal((await fetch(`${s.base}/img/w342/..%2F..%2Fetc.jpg`)).status, 400);
});

test('collections: create, add, progress', async () => {
  const col = (await s.api('POST', '/api/collections', { name: 'K-dramas' })).data.collection;
  const sr = (await s.api('GET', '/api/search?q=Crash%20Landing')).data.results[0];
  const t = (await s.api('POST', '/api/titles', { media_type: sr.media_type, tmdb_id: sr.tmdb_id, status: 'watched', collection_id: col.id })).data.title;
  assert.deepEqual(t.collection_ids, [col.id]);
  const list = (await s.api('GET', '/api/collections')).data.collections;
  const k = list.find((c) => c.name === 'K-dramas');
  assert.deepEqual(k.progress, { total: 1, watched: 1 });
  const dup = (await s.api('POST', '/api/collections', { name: 'k-dramas' })).data.collection;
  assert.equal(dup.id, col.id);
});

test('checklist import builds collections, ticks watched, merges seasons', async () => {
  const text = `MARVEL\nMCU series and specials\n☑ Loki season 1 (2021)\n☐ Loki season 2 (2023)\n☐ Werewolf by Night, special (2022)\n\nOther Marvel movies\n☐ The Punisher (2004)\n☑ Iron Man (2008)\n☐ Totally Made Up Film (1999)\n\nDC\nDC animated movies\n☐ The Dark Knight Returns, Parts 1 and 2 (2012–13)\n`;
  const { data } = await s.api('POST', '/api/checklist', { text });
  const job = await s.waitJob(data.job.id);
  assert.equal(job.status, 'done', job.error);
  assert.deepEqual(job.result.unmatched, ['Marvel / Other Marvel movies: ☐ Totally Made Up Film (1999)']);
  const titles = (await s.api('GET', '/api/titles')).data.titles;
  const punisher = titles.find((t) => t.title === 'The Punisher');
  assert.equal(punisher.year, 2004);
  assert.equal(punisher.status, null, 'unticked items have no status');
  assert.equal(titles.find((t) => t.title === 'Iron Man').status, 'watched');
  assert.equal(titles.find((t) => t.title === 'Werewolf by Night').kind, 'special');
  assert.equal(titles.filter((t) => t.title.startsWith('Batman: The Dark Knight Returns')).length, 2);
  const loki = titles.filter((t) => t.title === 'Loki');
  assert.equal(loki.length, 1, 'season lines merge into one series');
  const cols = (await s.api('GET', '/api/collections')).data.collections;
  const marvel = cols.find((c) => c.name === 'Marvel' && c.parent_id == null);
  assert.ok(marvel);
  assert.ok(cols.find((c) => c.name === 'MCU series and specials' && c.parent_id === marvel.id));
  const issues = (await s.api('GET', '/api/issues')).data.issues;
  assert.ok(issues.some((i) => i.raw.includes('Totally Made Up Film')));
});

test('export JSON/CSV and re-import into a fresh database merges without duplicates', async () => {
  const json = await (await fetch(`${s.base}/api/export.json`)).text();
  const csv = await (await fetch(`${s.base}/api/export.csv`)).text();
  const parsed = JSON.parse(json);
  assert.equal(parsed.app, 'watch-tracker');
  assert.ok(csv.includes('tmdb_id'));
  const dbRes = await fetch(`${s.base}/api/export.db`);
  assert.equal(dbRes.status, 200);
  assert.ok((await dbRes.arrayBuffer()).byteLength > 1000);

  // offline restore: no TMDB key, snapshot data must be enough
  const fresh = await makeServer({ key: '' });
  try {
    const r = await fresh.api('POST', '/api/import', { content: json, filename: 'backup.json' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const job = await fresh.waitJob(r.data.job.id);
    assert.equal(job.status, 'done', job.error);
    assert.equal(job.result.added, parsed.titles.length);
    const titles = (await fresh.api('GET', '/api/titles')).data.titles;
    const loki = titles.find((t) => t.title === 'Loki');
    assert.equal(loki.rating, 9);
    assert.deepEqual(loki.seasons_done, [1, 2]);
    assert.ok(loki.collection_ids.length >= 1);
    // importing the same backup again adds nothing
    const r2 = await fresh.api('POST', '/api/import', { content: json, filename: 'backup.json' });
    const job2 = await fresh.waitJob(r2.data.job.id);
    assert.equal(job2.result.added, 0);
    assert.equal((await fresh.api('GET', '/api/titles')).data.titles.length, titles.length);
    // and the CSV backup merges too (no duplicates)
    const r3 = await fresh.api('POST', '/api/import', { content: csv, filename: 'backup.csv' });
    const job3 = await fresh.waitJob(r3.data.job.id);
    assert.equal(job3.status, 'done', job3.error);
    assert.equal(job3.result.added, 0);
  } finally {
    await fresh.close();
  }
});

test('Letterboxd and IMDb imports', async () => {
  const lb = 'Date,Name,Year,Letterboxd URI,Rating\n2026-01-05,Parasite,2019,https://boxd.it/x,4.5\n2026-01-06,Nope Not Real,1901,https://boxd.it/y,3\n';
  let r = await s.api('POST', '/api/import', { content: lb, filename: 'ratings.csv' });
  assert.equal(r.data.format, 'Letterboxd');
  let job = await s.waitJob(r.data.job.id);
  assert.equal(job.result.added, 1);
  assert.equal(job.result.unmatched.length, 1);
  const parasite = (await s.api('GET', '/api/titles')).data.titles.find((t) => t.title === 'Parasite');
  assert.equal(parasite.rating, 9);
  assert.equal(parasite.status, 'watched');

  const imdb = 'Const,Your Rating,Date Rated,Title,URL,Title Type,IMDb Rating,Runtime (mins),Year,Genres,Num Votes,Release Date,Directors\ntt0145487,8,2025-03-01,Spider-Man,https://imdb.com,Movie,7.4,121,2002,Action,1,2002-05-03,Sam Raimi\ntt6751668,10,2025-03-02,Parasite,https://imdb.com,Movie,8.5,132,2019,Drama,1,2019-05-30,Bong\n';
  r = await s.api('POST', '/api/import', { content: imdb, filename: 'ratings.csv' });
  assert.equal(r.data.format, 'IMDb');
  job = await s.waitJob(r.data.job.id);
  assert.equal(job.result.added, 1);
  assert.equal(job.result.unchanged + job.result.updated, 1);
  const parasite2 = (await s.api('GET', '/api/titles')).data.titles.find((t) => t.title === 'Parasite');
  assert.equal(parasite2.rating, 9, 'existing rating is kept on merge');

  const bad = await s.api('POST', '/api/import', { content: 'foo,bar\n1,2\n', filename: 'x.csv' });
  assert.equal(bad.status, 400);
});

test('stats and backups', async () => {
  const st = (await s.api('GET', '/api/stats')).data;
  assert.ok(st.totals.watched >= 3);
  assert.ok(st.collections.some((c) => c.name === 'Marvel' && c.total >= 4));
  const b = await s.api('POST', '/api/backups');
  assert.match(b.data.file, /^watchtracker-\d{4}-\d{2}-\d{2}\.db$/);
  assert.equal((await s.api('GET', '/api/backups')).data.backups.length, 1);
});

test('missing TMDB key gives a friendly error', async () => {
  const x = await makeServer({ key: '' });
  try {
    const r = await x.api('GET', '/api/search?q=Iron');
    assert.equal(r.status, 503);
    assert.match(r.data.error, /TMDB_API_KEY/);
  } finally {
    await x.close();
  }
});
