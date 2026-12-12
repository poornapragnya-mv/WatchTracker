// Higher-level operations that combine the repo (SQLite) and TMDB.
import { httpError } from './repo.js';

export function createLibrary({ repo, tmdb, posters }) {
  /** Find a title by TMDB id, or fetch its details and store it. Returns { title, created }. */
  async function ensureTitle(mediaType, tmdbId, { kindHint, snapshot } = {}) {
    if (mediaType !== 'movie' && mediaType !== 'tv') throw httpError(400, 'media_type must be movie or tv');
    tmdbId = Number(tmdbId);
    if (!Number.isInteger(tmdbId) || tmdbId <= 0) throw httpError(400, 'Invalid TMDB id');
    const existing = repo.findByTmdb(mediaType, tmdbId);
    if (existing) return { title: existing, created: false };

    let meta = null;
    if (tmdb.configured) {
      try {
        meta = await tmdb.details(mediaType, tmdbId);
      } catch (e) {
        if (!snapshot) throw e;
      }
    }
    if (!meta && snapshot) meta = { ...snapshot, media_type: mediaType, tmdb_id: tmdbId };
    if (!meta) throw httpError(404, 'Title not found on TMDB');
    if (kindHint === 'special') meta.kind = 'special';
    const title = repo.insertTitle(meta);
    posters?.prefetch(title.poster_path);
    return { title, created: true };
  }

  async function refresh(id, { maxAgeMs } = {}) {
    const t = repo.getTitle(id);
    if (!t) throw httpError(404, 'Not found');
    if (!t.tmdb_id) return t;
    const meta = await tmdb.details(t.media_type, t.tmdb_id, maxAgeMs != null ? { ttl: maxAgeMs } : undefined);
    if (!meta) throw httpError(404, 'Title no longer on TMDB');
    const updated = repo.updateMeta(id, { ...meta, keepKind: true });
    posters?.prefetch(updated.poster_path);
    return updated;
  }

  return { ensureTitle, refresh };
}

/** Status for a series after ticking seasons: watched once every regular season is done. */
export function seriesStatus(title, seasonsDone) {
  const regular = (title.seasons || []).filter((s) => s.season_number > 0).map((s) => s.season_number);
  if (regular.length && regular.every((n) => seasonsDone.includes(n))) return 'watched';
  return seasonsDone.length ? 'watching' : title.status;
}
