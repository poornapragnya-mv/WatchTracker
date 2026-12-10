import { toCsv } from './csv.js';
import { EXPORT_APP_ID } from './importers.js';

export function exportJson(repo) {
  const cols = repo.listCollections();
  const pathOf = new Map(cols.map((c) => [c.id, repo.collectionPath(c.id)]));
  const titles = repo.listTitles().map((t) => {
    const { id, collection_ids, created_at, updated_at, ...rest } = t;
    return { ...rest, collections: collection_ids.map((cid) => pathOf.get(cid)).filter(Boolean), created_at, updated_at };
  });
  return {
    app: EXPORT_APP_ID,
    version: 1,
    exported_at: new Date().toISOString(),
    collections: cols.map((c) => ({ path: pathOf.get(c.id) })),
    titles,
  };
}

export const CSV_HEADERS = [
  'title', 'year', 'type', 'status', 'watched_date', 'rating', 'notes', 'seasons_done',
  'genres', 'countries', 'language', 'collections', 'tmdb_id', 'media_type', 'imdb_id',
];

export function exportCsv(repo) {
  const data = exportJson(repo);
  const rows = data.titles.map((t) => ({
    title: t.title,
    year: t.year,
    type: t.kind,
    status: t.status,
    watched_date: t.watched_date,
    rating: t.rating,
    notes: t.notes,
    seasons_done: (t.seasons_done || []).join(';'),
    genres: (t.genres || []).join(';'),
    countries: (t.countries || []).join(';'),
    language: t.language,
    collections: t.collections.join(';'),
    tmdb_id: t.tmdb_id,
    media_type: t.media_type,
    imdb_id: t.imdb_id,
  }));
  return toCsv(CSV_HEADERS, rows);
}
