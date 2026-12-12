// Turns backups and third-party exports into a common "import item" shape, then merges
// them into the library (never wiping, never duplicating).
import { parseCsvObjects } from './csv.js';
import { lookup } from './match.js';
import { seriesStatus } from './library.js';
import { STATUSES, KINDS } from './repo.js';
import { parseChecklist } from './checklist.js';

export const EXPORT_APP_ID = 'watch-tracker';

/**
 * Common item shape:
 * { tmdb_id?, media_type?, imdb_id?, title?, year?, status?, rating?, watched_date?, notes?,
 *   seasons_done?, kind?, collections?: ['Marvel / MCU movies'], snapshot?: {...metadata} }
 */
export function detectAndParse(content, filename = '') {
  const text = String(content || '').trim();
  if (!text) throw new Error('The file is empty.');
  const lower = filename.toLowerCase();
  if (text.startsWith('{') || text.startsWith('[')) {
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error('This looks like JSON but could not be read.');
    }
    if (data?.app === EXPORT_APP_ID) return { format: 'Watch Tracker backup (JSON)', ...fromOwnJson(data) };
    if (Array.isArray(data) && data.some((d) => d?.movie || d?.show)) return { format: 'Trakt (JSON)', items: fromTraktJson(data, lower) };
    throw new Error('Unknown JSON file. Use a Watch Tracker backup or a Trakt JSON export.');
  }
  const { headers, rows } = parseCsvObjects(text);
  const has = (h) => headers.some((x) => x.toLowerCase() === h.toLowerCase());
  if (has('tmdb_id') && has('media_type') && has('status')) return { format: 'Watch Tracker backup (CSV)', items: fromOwnCsv(rows) };
  if (has('Letterboxd URI')) return { format: 'Letterboxd', items: fromLetterboxd(rows, lower) };
  if (has('Const') && (has('Title Type') || has('Your Rating'))) return { format: 'IMDb', items: fromImdb(rows, has('Your Rating'), lower) };
  if (has('watched_at') || has('listed_at') || headers.some((h) => /trakt/i.test(h))) return { format: 'Trakt (CSV)', items: fromTraktCsv(rows, lower) };
  if (headers.some((h) => /^(title|name)$/i.test(h))) return { format: 'Generic CSV', items: fromGenericCsv(rows) };
  throw new Error('Could not recognise this CSV. It needs at least a "title" or "name" column.');
}

const unformula = (s) => (typeof s === 'string' && /^'[=+\-@]/.test(s) ? s.slice(1) : s);
const num = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
const status = (v) => (STATUSES.includes(String(v || '').toLowerCase()) ? String(v).toLowerCase() : null);
const date = (v) => {
  const m = String(v || '').match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
};

function fromOwnJson(data) {
  const collections = (data.collections || []).map((c) => c.path).filter(Boolean);
  const items = (data.titles || []).map((t) => ({
    tmdb_id: t.tmdb_id ?? null,
    media_type: t.media_type,
    imdb_id: t.imdb_id ?? null,
    title: t.title,
    year: t.year ?? null,
    status: status(t.status),
    rating: num(t.rating),
    watched_date: date(t.watched_date),
    notes: t.notes || '',
    seasons_done: t.seasons_done || [],
    kind: KINDS.includes(t.kind) ? t.kind : null,
    collections: t.collections || [],
    snapshot: t,
  }));
  return { items, collections };
}

function fromOwnCsv(rows) {
  return rows.map((r) => ({
    tmdb_id: num(r.tmdb_id),
    media_type: r.media_type === 'tv' ? 'tv' : 'movie',
    imdb_id: r.imdb_id || null,
    title: unformula(r.title),
    year: num(r.year),
    status: status(r.status),
    rating: num(r.rating),
    watched_date: date(r.watched_date),
    notes: unformula(r.notes) || '',
    seasons_done: r.seasons_done ? r.seasons_done.split(/[;|\s]+/).filter(Boolean).map(Number).filter(Number.isFinite) : [],
    kind: KINDS.includes(r.type) ? r.type : null,
    collections: (r.collections || '').split(';').map((s) => unformula(s.trim())).filter(Boolean),
  }));
}

function fromLetterboxd(rows, filename) {
  const watchlist = filename.includes('watchlist');
  return rows.map((r) => ({
    media_type: 'movie',
    title: r.Name,
    year: num(r.Year),
    status: watchlist ? 'plan' : 'watched',
    rating: num(r.Rating) != null ? num(r.Rating) * 2 : null,
    watched_date: watchlist ? null : date(r['Watched Date'] || r.Date),
    notes: r.Review || '',
  }));
}

// IMDb exports: Ratings (has "Your Rating"), Watchlist (filename contains "watchlist") and
// custom lists. Only the Watchlist means "plan to watch"; ratings and custom lists mean watched.
function fromImdb(rows, hasRating, filename = '') {
  const watchlist = !hasRating && /watchlist/.test(filename);
  return rows.map((r) => {
    const type = (r['Title Type'] || '').toLowerCase();
    const tv = /series|mini|tv episode/.test(type);
    const rating = num(r['Your Rating']);
    return {
      imdb_id: r.Const,
      media_type: tv ? 'tv' : 'movie',
      title: r.Title,
      year: num(r.Year),
      status: watchlist && rating == null ? 'plan' : 'watched',
      rating: rating,
      watched_date: date(r['Date Rated']),
    };
  });
}

function traktType(t) {
  t = String(t || '').toLowerCase();
  return t === 'show' || t === 'episode' || t === 'season' || t === 'tv' ? 'tv' : 'movie';
}

function fromTraktCsv(rows, filename) {
  const watchlist = filename.includes('watchlist');
  const byKey = new Map();
  for (const r of rows) {
    const low = Object.fromEntries(Object.entries(r).map(([k, v]) => [k.toLowerCase(), v]));
    const media_type = traktType(low.type || low.media_type);
    const item = {
      tmdb_id: num(low.tmdb_id || low['tmdb id'] || low.tmdb),
      imdb_id: low.imdb_id || low['imdb id'] || low.imdb || null,
      media_type,
      title: low.show_title || low.title || low.name,
      year: num(low.show_year || low.year),
      status: watchlist || (!low.watched_at && low.listed_at) ? 'plan' : media_type === 'tv' ? 'watching' : 'watched',
      rating: num(low.rating),
      watched_date: date(low.watched_at),
      seasons_done: [],
    };
    // For episode rows the plain tmdb id is the episode's id, not the show's.
    if (String(low.type).toLowerCase() === 'episode') item.tmdb_id = num(low.show_tmdb_id);
    const key = item.tmdb_id ? `${media_type}:${item.tmdb_id}` : item.imdb_id || `${item.title}|${item.year}`;
    const prev = byKey.get(key);
    if (!prev) byKey.set(key, item);
    else if (item.watched_date && (!prev.watched_date || item.watched_date > prev.watched_date)) prev.watched_date = item.watched_date;
  }
  return [...byKey.values()];
}

function fromTraktJson(data, filename) {
  const watchlist = filename.includes('watchlist');
  return data
    .map((d) => {
      const obj = d.movie || d.show;
      if (!obj) return null;
      const media_type = d.movie ? 'movie' : 'tv';
      const seasons = (d.seasons || []).map((s) => s.number).filter((n) => n > 0);
      return {
        tmdb_id: obj.ids?.tmdb ?? null,
        imdb_id: obj.ids?.imdb ?? null,
        media_type,
        title: obj.title,
        year: obj.year ?? null,
        status: watchlist ? 'plan' : media_type === 'tv' ? 'watching' : 'watched',
        rating: num(d.rating),
        watched_date: date(d.last_watched_at || d.watched_at || d.rated_at),
        seasons_done: seasons,
      };
    })
    .filter(Boolean);
}

function fromGenericCsv(rows) {
  return rows.map((r) => {
    const low = Object.fromEntries(Object.entries(r).map(([k, v]) => [k.toLowerCase().trim(), v]));
    const typeRaw = String(low.type || low.media_type || low.kind || '').toLowerCase();
    return {
      tmdb_id: num(low.tmdb_id || low.tmdb),
      imdb_id: /^tt\d+$/.test(low.imdb_id || low.imdb || '') ? low.imdb_id || low.imdb : null,
      media_type: /tv|series|show|anime/.test(typeRaw) ? 'tv' : typeRaw ? 'movie' : null,
      title: low.title || low.name,
      year: num(low.year),
      status: status(low.status) || (low.watched_date || low.date || low.rating ? 'watched' : null),
      rating: num(low.rating || low.my_rating),
      watched_date: date(low.watched_date || low.date_watched || low.date),
      notes: low.notes || '',
    };
  });
}

/** Merge parsed items into the library. Reports progress through onProgress(done, total). */
export async function importItems({ repo, tmdb, library }, parsed, { source = 'import', onProgress = () => {} } = {}) {
  const result = { format: parsed.format, added: 0, updated: 0, unchanged: 0, unmatched: [] };
  for (const path of parsed.collections || []) repo.ensureCollectionPath(path);
  const items = parsed.items || [];
  let done = 0;
  for (const item of items) {
    try {
      const ref = await resolve({ tmdb }, item);
      if (!ref) {
        const raw = [item.title, item.year ? `(${item.year})` : ''].filter(Boolean).join(' ') || JSON.stringify(item).slice(0, 120);
        repo.addIssue(source, raw, tmdb.configured ? 'No TMDB match' : 'TMDB key missing');
        result.unmatched.push(raw);
      } else {
        const { title, created } = await library.ensureTitle(ref.media_type, ref.tmdb_id, { snapshot: item.snapshot });
        const user = {
          status: item.status,
          rating: item.rating,
          watched_date: item.watched_date,
          notes: item.notes,
          seasons_done: item.seasons_done,
        };
        if (created) {
          const patch = Object.fromEntries(Object.entries(user).filter(([, v]) => v != null && v !== '' && !(Array.isArray(v) && !v.length)));
          if (item.kind && item.kind !== title.kind) patch.kind = item.kind;
          if (Object.keys(patch).length) repo.updateUser(title.id, patch);
          result.added++;
        } else {
          const { changed } = repo.mergeUser(title.id, user);
          changed ? result.updated++ : result.unchanged++;
        }
        for (const path of item.collections || []) {
          const col = repo.ensureCollectionPath(path);
          if (col) repo.addToCollection(col.id, title.id);
        }
      }
    } catch (e) {
      const raw = item.title || String(item.tmdb_id || '?');
      repo.addIssue(source, raw, e.message || 'Error');
      result.unmatched.push(`${raw} (${e.message})`);
    }
    onProgress(++done, items.length);
  }
  return result;
}

async function resolve({ tmdb }, item) {
  if (item.tmdb_id && (item.media_type === 'movie' || item.media_type === 'tv')) return { media_type: item.media_type, tmdb_id: item.tmdb_id };
  if (!tmdb.configured) return null;
  if (item.imdb_id) {
    const r = await tmdb.findImdb(item.imdb_id);
    if (r) return r;
  }
  if (!item.title) return null;
  const { match } = await lookup(tmdb, { name: item.title, year: item.year, mediaHint: item.media_type || null, animated: null, isSeason: false });
  return match ? { media_type: match.media_type, tmdb_id: match.tmdb_id } : null;
}

/** Import a pasted checklist (like the Marvel/DC starter list) as collections. */
export async function importChecklist({ repo, tmdb, library }, text, { source = 'checklist', defaultRoot, onProgress = () => {} } = {}) {
  const { groups } = parseChecklist(text, defaultRoot);
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  const result = { added: 0, linked: 0, watched: 0, unmatched: [], uncertain: [], collections: [] };
  let done = 0;
  for (const g of groups) {
    const col = repo.ensureCollectionPath(g.path.join(' / '));
    result.collections.push(g.path.join(' / '));
    for (const item of g.items) {
      try {
        const r = await lookup(tmdb, item);
        if (!r.match) {
          repo.addIssue(source, item.raw, 'No TMDB match', col.id);
          result.unmatched.push(`${g.path.join(' / ')}: ${item.raw}`);
        } else {
          const { title, created } = await library.ensureTitle(r.match.media_type, r.match.tmdb_id, { kindHint: item.kindHint });
          if (created) result.added++;
          if (repo.addToCollection(col.id, title.id)) result.linked++;
          if (!r.confident) {
            const note = `${item.raw}  ->  matched "${title.title}" (${title.year ?? '?'}, ${title.media_type === 'tv' ? 'series' : 'movie'})`;
            repo.addIssue(source, note, 'Low-confidence match: please check', col.id);
            result.uncertain.push(note);
          }
          if (item.checked) {
            if (item.isSeason && title.media_type === 'tv') {
              const seasons = [...new Set([...(title.seasons_done || []), item.season])];
              const st = seriesStatus(title, seasons);
              repo.updateUser(title.id, { seasons_done: seasons, status: title.status === 'watched' ? 'watched' : st || 'watching' });
            } else if (title.status !== 'watched') {
              repo.updateUser(title.id, { status: 'watched' });
            }
            result.watched++;
          }
        }
      } catch (e) {
        repo.addIssue(source, item.raw, e.message || 'Error', col.id);
        result.unmatched.push(`${g.path.join(' / ')}: ${item.raw} (${e.message})`);
        if (e.status === 503 || /rejected the API key/.test(e.message)) throw e;
      }
      onProgress(++done, total);
    }
  }
  return result;
}
