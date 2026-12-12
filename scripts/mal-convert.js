// Convert a MyAnimeList XML export (animelist_*.xml or .xml.gz) into a Watch Tracker CSV.
//
//   node scripts/mal-convert.js <animelist.xml[.gz]> [out.csv]
//
// MAL lists anime by romaji title, one entry per season. TMDB uses English titles and one
// entry per show. So for each MAL entry we fetch the English title + year from AniList (a
// public anime database, only the anime ids are sent), match it on TMDB, then merge seasons into one
// show. AniList answers are cached in data/mal-anilist-cache.json so re-runs are fast.
// Import the resulting CSV in the app (Import / Backup > Import).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = path.join(root, '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);
const { openDb } = await import('../server/db.js');
const { createTmdb } = await import('../server/tmdb.js');
const { lookup } = await import('../server/match.js');

const [input, outArg] = process.argv.slice(2);
if (!input) {
  console.error('Usage: node scripts/mal-convert.js <animelist.xml[.gz]> [out.csv]');
  process.exit(1);
}
const out = outArg || path.join(root, 'data', 'mal-import.csv');

// ---- parse MAL XML ----
let raw = fs.readFileSync(input);
if (raw[0] === 0x1f && raw[1] === 0x8b) raw = zlib.gunzipSync(raw);
const xml = raw.toString('utf8');
const field = (block, name) => {
  const m = block.match(new RegExp(`<${name}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${name}>`));
  return m ? m[1].trim() : '';
};
const entries = [...xml.matchAll(/<anime>([\s\S]*?)<\/anime>/g)].map(([, b]) => ({
  mal_id: Number(field(b, 'series_animedb_id')),
  title: field(b, 'series_title'),
  type: field(b, 'series_type'),
  score: Number(field(b, 'my_score')) || null,
  status: field(b, 'my_status'),
  finish: /^\d{4}-\d{2}-\d{2}$/.test(field(b, 'my_finish_date')) && !field(b, 'my_finish_date').startsWith('0000') ? field(b, 'my_finish_date') : null,
}));
console.log(`${entries.length} anime in the export`);

// ---- AniList (English title + year by MAL id, 50 per request), cached ----
const cacheFile = path.join(root, 'data', 'mal-anilist-cache.json');
const cache = fs.existsSync(cacheFile) ? JSON.parse(fs.readFileSync(cacheFile, 'utf8')) : {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const QUERY = 'query($ids:[Int]){Page(perPage:50){media(idMal_in:$ids,type:ANIME){idMal title{romaji english} synonyms startDate{year}}}}';
const latin = (s) => /^[\x20-\x7e\u00c0-\u017f]+$/.test(s);
const todo = [...new Set(entries.map((e) => e.mal_id))].filter((id) => !cache[id]);
for (let k = 0; k < todo.length; k += 50) {
  const ids = todo.slice(k, k + 50);
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const res = await fetch('https://graphql.anilist.co', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ query: QUERY, variables: { ids } }),
        signal: AbortSignal.timeout(30000),
      });
      if (res.status === 429) {
        await sleep(Number(res.headers.get('retry-after') || 10) * 1000);
        continue;
      }
      if (!res.ok) throw new Error(`AniList ${res.status}`);
      for (const m of (await res.json()).data.Page.media) {
        cache[m.idMal] = { en: m.title.english, romaji: m.title.romaji, synonyms: (m.synonyms || []).filter(latin).slice(0, 3), year: m.startDate?.year || null };
      }
      break;
    } catch (err) {
      console.log(`  AniList retry: ${err.message}`);
      await sleep(3000);
    }
  }
  console.log(`  AniList ${Math.min(k + 50, todo.length)}/${todo.length}`);
  await sleep(1000);
}
fs.writeFileSync(cacheFile, JSON.stringify(cache));
const info0 = async (id) => cache[id] || null;

// ---- TMDB match ----
const dbFile = path.join(root, 'data', 'mal-tmdb-cache.db');
const tmdb = createTmdb({ db: openDb(dbFile), key: process.env.TMDB_API_KEY });
if (!tmdb.configured) {
  console.error('TMDB_API_KEY missing in .env');
  process.exit(1);
}

// "Attack on Titan Season 3 Part 2" -> "Attack on Titan"
const SEASON_RE =
  /(\s*[:\-]?\s*(season\s*\d+|\d+(st|nd|rd|th)\s+season|(the\s+)?final\s+season|part\s*\d+|cour\s*\d+|2nd|3rd|\b(ii|iii|iv|v)\b|\bs\d+\b)\b.*)$/i;
const stripSeason = (s) => (s ? s.replace(SEASON_RE, '').replace(/[\s:\-]+$/, '').trim() : s);
const isSeasonTitle = (s) => Boolean(s && SEASON_RE.test(s));

async function matchEntry(e, info) {
  const movie = e.type === 'Movie';
  const names = [info?.en, info?.romaji, e.title, ...(info?.synonyms || [])].filter(Boolean);
  const seen = new Set();
  let best = null;
  for (const n of names) {
    const season = !movie && isSeasonTitle(n);
    const name = season ? stripSeason(n) : n;
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    const r = await lookup(tmdb, { name, year: info?.year, mediaHint: movie ? 'movie' : 'tv', animated: true, isSeason: season });
    if (r.match && r.confident) return r.match;
    if (r.match && !best) best = r.match;
  }
  return best;
}

const MAP = { Completed: 'watched', Watching: 'watching', 'On-Hold': 'watching', Dropped: 'dropped', 'Plan to Watch': 'plan' };
const groups = new Map();
const unmatched = [];
let i = 0;
for (const e of entries) {
  i++;
  const info = await info0(e.mal_id);
  if (i % 50 === 0) console.log(`  TMDB ${i}/${entries.length}`);
  let m = null;
  try {
    m = await matchEntry(e, info);
  } catch (err) {
    console.log(`  ! ${e.title}: ${err.message}`);
  }
  if (!m) {
    unmatched.push(`${e.title} [${e.type}] (${e.status})`);
    continue;
  }
  const key = `${m.media_type}:${m.tmdb_id}`;
  if (!groups.has(key)) groups.set(key, { m, rows: [] });
  groups.get(key).rows.push(e);
}
// ---- merge seasons into one show ----
function mergeStatus(rows) {
  // Extras (OVA/special) only count when the show has no main TV entry.
  const main = rows.filter((r) => r.type === 'TV' || r.type === 'Movie');
  const use = (main.length ? main : rows).map((r) => MAP[r.status]).filter(Boolean);
  const s = new Set(use);
  if (s.size === 1) return use[0];
  if (s.has('watching')) return 'watching';
  if (s.has('watched') && s.has('dropped')) return 'dropped';
  if (s.has('watched')) return 'watching'; // some seasons done, some not
  if (s.has('dropped')) return 'dropped';
  return 'plan';
}

const esc = (v) => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
const lines = ['tmdb_id,media_type,title,year,status,rating,watched_date,notes'];
for (const { m, rows } of groups.values()) {
  const scores = rows.map((r) => r.score).filter(Boolean);
  const dates = rows.map((r) => r.finish).filter(Boolean).sort();
  lines.push(
    [m.tmdb_id, m.media_type, m.title, m.year, mergeStatus(rows), scores.length ? Math.max(...scores) : '', dates.at(-1) || '', ''].map(esc).join(','),
  );
}
fs.writeFileSync(out, lines.join('\n') + '\n');
fs.writeFileSync(out.replace(/\.csv$/, '-unmatched.txt'), unmatched.join('\n') + '\n');
console.log(`\n${entries.length} MAL entries -> ${groups.size} TMDB titles, ${unmatched.length} unmatched`);
console.log(`CSV: ${out}`);
