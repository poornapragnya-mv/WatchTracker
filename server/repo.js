// Data access: everything that reads/writes the library lives here, so a future
// sync/cloud backend only has to re-implement this module.
const JSON_COLS = ['genres', 'countries', 'networks', 'seasons', 'seasons_done'];
export const STATUSES = ['watched', 'watching', 'plan', 'dropped'];
export const KINDS = ['movie', 'series', 'animated_movie', 'animated_series', 'special'];

const now = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');

export function rowToTitle(r) {
  if (!r) return null;
  const t = { ...r };
  for (const c of JSON_COLS) t[c] = safeJson(r[c], []);
  return t;
}

function safeJson(s, fallback) {
  try {
    return s ? JSON.parse(s) : fallback;
  } catch {
    return fallback;
  }
}

export function createRepo(db) {
  const q = (sql) => db.prepare(sql);

  function getTitle(id) {
    return rowToTitle(q('SELECT * FROM titles WHERE id = ?').get(id));
  }

  function findByTmdb(mediaType, tmdbId) {
    return rowToTitle(q('SELECT * FROM titles WHERE media_type = ? AND tmdb_id = ?').get(mediaType, tmdbId));
  }

  function findByImdb(imdbId) {
    return rowToTitle(q('SELECT * FROM titles WHERE imdb_id = ?').get(imdbId));
  }

  function listTitles() {
    const rows = q('SELECT * FROM titles ORDER BY title COLLATE NOCASE').all();
    const memberships = q('SELECT title_id, collection_id FROM collection_items').all();
    const byTitle = new Map();
    for (const m of memberships) {
      if (!byTitle.has(m.title_id)) byTitle.set(m.title_id, []);
      byTitle.get(m.title_id).push(m.collection_id);
    }
    return rows.map((r) => ({ ...rowToTitle(r), collection_ids: byTitle.get(r.id) || [] }));
  }

  /** Insert metadata (from TMDB or a backup snapshot). Returns the stored title. */
  function insertTitle(meta, user = {}) {
    const r = q(`INSERT INTO titles (tmdb_id, media_type, kind, title, original_title, year, release_date, overview,
        poster_path, backdrop_path, genres, countries, language, networks, seasons, runtime, imdb_id, tmdb_rating,
        details_fetched_at, status, watched_date, rating, notes, seasons_done)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      meta.tmdb_id ?? null,
      meta.media_type,
      meta.kind || 'movie',
      meta.title,
      meta.original_title ?? null,
      meta.year ?? null,
      meta.release_date ?? null,
      meta.overview ?? '',
      meta.poster_path ?? null,
      meta.backdrop_path ?? null,
      JSON.stringify(meta.genres || []),
      JSON.stringify(meta.countries || []),
      meta.language ?? null,
      JSON.stringify(meta.networks || []),
      JSON.stringify(meta.seasons || []),
      meta.runtime ?? null,
      meta.imdb_id ?? null,
      meta.tmdb_rating ?? null,
      meta.details_fetched_at ?? null,
      user.status ?? null,
      user.watched_date ?? null,
      user.rating ?? null,
      user.notes ?? '',
      JSON.stringify(user.seasons_done || []),
    );
    return getTitle(Number(r.lastInsertRowid));
  }

  function updateMeta(id, meta) {
    q(`UPDATE titles SET kind = COALESCE(?, kind), title = ?, original_title = ?, year = ?, release_date = ?,
        overview = ?, poster_path = ?, backdrop_path = ?, genres = ?, countries = ?, language = ?, networks = ?,
        seasons = ?, runtime = ?, imdb_id = ?, tmdb_rating = ?, details_fetched_at = ?, updated_at = ? WHERE id = ?`).run(
      meta.keepKind ? null : meta.kind,
      meta.title,
      meta.original_title ?? null,
      meta.year ?? null,
      meta.release_date ?? null,
      meta.overview ?? '',
      meta.poster_path ?? null,
      meta.backdrop_path ?? null,
      JSON.stringify(meta.genres || []),
      JSON.stringify(meta.countries || []),
      meta.language ?? null,
      JSON.stringify(meta.networks || []),
      JSON.stringify(meta.seasons || []),
      meta.runtime ?? null,
      meta.imdb_id ?? null,
      meta.tmdb_rating ?? null,
      meta.details_fetched_at ?? null,
      now(),
      id,
    );
    return getTitle(id);
  }

  /** Update the user's personal fields. Unknown keys are ignored. */
  function updateUser(id, patch) {
    const t = getTitle(id);
    if (!t) return null;
    const next = { ...t };
    if ('status' in patch) {
      if (patch.status !== null && !STATUSES.includes(patch.status)) throw httpError(400, 'Invalid status');
      next.status = patch.status;
    }
    if ('watched_date' in patch) next.watched_date = patch.watched_date || null;
    if ('rating' in patch) {
      const r = patch.rating === null || patch.rating === '' ? null : Number(patch.rating);
      if (r !== null && (!Number.isFinite(r) || r < 0 || r > 10)) throw httpError(400, 'Rating must be 0-10');
      next.rating = r;
    }
    if ('notes' in patch) next.notes = String(patch.notes ?? '');
    if ('seasons_done' in patch) {
      if (!Array.isArray(patch.seasons_done)) throw httpError(400, 'seasons_done must be a list');
      next.seasons_done = [...new Set(patch.seasons_done.map(Number).filter(Number.isFinite))].sort((a, b) => a - b);
    }
    if ('kind' in patch) {
      if (!KINDS.includes(patch.kind)) throw httpError(400, 'Invalid type');
      next.kind = patch.kind;
    }
    q(`UPDATE titles SET status = ?, watched_date = ?, rating = ?, notes = ?, seasons_done = ?, kind = ?, updated_at = ?
       WHERE id = ?`).run(
      next.status ?? null,
      next.watched_date ?? null,
      next.rating ?? null,
      next.notes ?? '',
      JSON.stringify(next.seasons_done || []),
      next.kind,
      now(),
      id,
    );
    return getTitle(id);
  }

  /** Merge rule for imports: never overwrite what the user already set, only fill blanks. */
  function mergeUser(id, incoming) {
    const t = getTitle(id);
    const patch = {};
    if (!t.status && incoming.status) patch.status = incoming.status;
    if (t.status === 'plan' && (incoming.status === 'watched' || incoming.status === 'watching')) patch.status = incoming.status;
    if (t.status === 'watching' && incoming.status === 'watched') patch.status = 'watched';
    if (t.watched_date == null && incoming.watched_date) patch.watched_date = incoming.watched_date;
    if (t.rating == null && incoming.rating != null) patch.rating = incoming.rating;
    if (!t.notes && incoming.notes) patch.notes = incoming.notes;
    if (incoming.seasons_done?.length) {
      const merged = [...new Set([...(t.seasons_done || []), ...incoming.seasons_done])];
      if (merged.length !== (t.seasons_done || []).length) patch.seasons_done = merged;
    }
    if (Object.keys(patch).length === 0) return { title: t, changed: false };
    return { title: updateUser(id, patch), changed: true };
  }

  function deleteTitle(id) {
    return q('DELETE FROM titles WHERE id = ?').run(id).changes > 0;
  }

  // ---- collections ----
  function listCollections() {
    const cols = q('SELECT * FROM collections ORDER BY position, id').all();
    const counts = q(`SELECT ci.collection_id AS id, COUNT(*) AS total,
        SUM(CASE WHEN t.status = 'watched' THEN 1 ELSE 0 END) AS watched
        FROM collection_items ci JOIN titles t ON t.id = ci.title_id GROUP BY ci.collection_id`).all();
    const byId = new Map(counts.map((c) => [c.id, c]));
    return cols.map((c) => ({ ...c, total: byId.get(c.id)?.total || 0, watched: byId.get(c.id)?.watched || 0 }));
  }

  function getCollection(id) {
    return q('SELECT * FROM collections WHERE id = ?').get(id) || null;
  }

  function descendantIds(id) {
    const all = q('SELECT id, parent_id FROM collections').all();
    const out = [id];
    for (let i = 0; i < out.length; i++) for (const c of all) if (c.parent_id === out[i]) out.push(c.id);
    return out;
  }

  /** Distinct titles in a collection including its sub-collections, with progress. */
  function collectionProgress(id) {
    const ids = descendantIds(id);
    const ph = ids.map(() => '?').join(',');
    const r = q(`SELECT COUNT(DISTINCT t.id) AS total,
        COUNT(DISTINCT CASE WHEN t.status = 'watched' THEN t.id END) AS watched
        FROM collection_items ci JOIN titles t ON t.id = ci.title_id WHERE ci.collection_id IN (${ph})`).get(...ids);
    return { total: r.total || 0, watched: r.watched || 0 };
  }

  function findCollection(name, parentId) {
    return (
      q(`SELECT * FROM collections WHERE name = ? COLLATE NOCASE AND ${parentId == null ? 'parent_id IS NULL' : 'parent_id = ?'}`).get(
        ...(parentId == null ? [name] : [name, parentId]),
      ) || null
    );
  }

  function createCollection(name, parentId = null) {
    name = String(name || '').trim();
    if (!name) throw httpError(400, 'Name is required');
    if (parentId != null && !getCollection(parentId)) throw httpError(400, 'Parent collection not found');
    const existing = findCollection(name, parentId);
    if (existing) return existing;
    const pos = q(`SELECT COALESCE(MAX(position), -1) + 1 AS p FROM collections WHERE ${parentId == null ? 'parent_id IS NULL' : 'parent_id = ?'}`).get(
      ...(parentId == null ? [] : [parentId]),
    ).p;
    const r = q('INSERT INTO collections (name, parent_id, position) VALUES (?, ?, ?)').run(name, parentId, pos);
    return getCollection(Number(r.lastInsertRowid));
  }

  function renameCollection(id, name) {
    name = String(name || '').trim();
    if (!name) throw httpError(400, 'Name is required');
    q('UPDATE collections SET name = ? WHERE id = ?').run(name, id);
    return getCollection(id);
  }

  function deleteCollection(id) {
    return q('DELETE FROM collections WHERE id = ?').run(id).changes > 0;
  }

  function addToCollection(collectionId, titleId) {
    const pos = q('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM collection_items WHERE collection_id = ?').get(collectionId).p;
    return q('INSERT OR IGNORE INTO collection_items (collection_id, title_id, position) VALUES (?, ?, ?)').run(collectionId, titleId, pos).changes > 0;
  }

  function removeFromCollection(collectionId, titleId) {
    return q('DELETE FROM collection_items WHERE collection_id = ? AND title_id = ?').run(collectionId, titleId).changes > 0;
  }

  function collectionItems(collectionId) {
    return q(`SELECT t.*, ci.position FROM collection_items ci JOIN titles t ON t.id = ci.title_id
      WHERE ci.collection_id = ? ORDER BY ci.position`).all(collectionId).map(rowToTitle);
  }

  /** "Marvel / MCU movies" style path for a collection, used in exports. */
  function collectionPath(id) {
    const parts = [];
    let c = getCollection(id);
    while (c) {
      parts.unshift(c.name);
      c = c.parent_id ? getCollection(c.parent_id) : null;
    }
    return parts.join(' / ');
  }

  function ensureCollectionPath(pathStr) {
    let parent = null;
    for (const part of String(pathStr).split(' / ').map((s) => s.trim()).filter(Boolean)) {
      parent = createCollection(part, parent?.id ?? null);
    }
    return parent;
  }

  // ---- issues ----
  function addIssue(source, raw, reason, collectionId = null) {
    q('INSERT INTO import_issues (source, raw, reason, collection_id) VALUES (?, ?, ?, ?)').run(source, raw, reason, collectionId);
  }
  function listIssues() {
    return q(`SELECT i.*, c.name AS collection_name FROM import_issues i LEFT JOIN collections c ON c.id = i.collection_id
      ORDER BY i.id`).all();
  }
  function deleteIssue(id) {
    return q('DELETE FROM import_issues WHERE id = ?').run(id).changes > 0;
  }
  function clearIssues() {
    q('DELETE FROM import_issues').run();
  }

  // ---- meta ----
  const getMeta = (k) => q('SELECT value FROM meta WHERE key = ?').get(k)?.value ?? null;
  const setMeta = (k, v) => q('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, v);

  return {
    db,
    getTitle,
    findByTmdb,
    findByImdb,
    listTitles,
    insertTitle,
    updateMeta,
    updateUser,
    mergeUser,
    deleteTitle,
    listCollections,
    getCollection,
    collectionProgress,
    findCollection,
    createCollection,
    renameCollection,
    deleteCollection,
    addToCollection,
    removeFromCollection,
    collectionItems,
    collectionPath,
    ensureCollectionPath,
    addIssue,
    listIssues,
    deleteIssue,
    clearIssues,
    getMeta,
    setMeta,
  };
}

export function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}
