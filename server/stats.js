export function computeStats(repo) {
  const titles = repo.listTitles();
  const tracked = titles.filter((t) => t.status);
  const watched = titles.filter((t) => t.status === 'watched');
  const count = (list, keyFn) => {
    const m = new Map();
    for (const t of list) for (const k of [].concat(keyFn(t)).filter((x) => x != null && x !== '')) m.set(k, (m.get(k) || 0) + 1);
    return [...m.entries()].map(([key, n]) => ({ key, n })).sort((a, b) => b.n - a.n);
  };
  const byStatus = Object.fromEntries(['watched', 'watching', 'plan', 'dropped'].map((s) => [s, titles.filter((t) => t.status === s).length]));
  const ratings = watched.map((t) => t.rating).filter((r) => r != null);
  const cols = repo.listCollections();
  const roots = cols.filter((c) => c.parent_id == null);
  const progress = (c) => ({ id: c.id, name: c.name, ...repo.collectionProgress(c.id) });
  return {
    totals: {
      titles: titles.length,
      tracked: tracked.length,
      ...byStatus,
      movies_watched: watched.filter((t) => t.media_type === 'movie').length,
      series_watched: watched.filter((t) => t.media_type === 'tv').length,
      seasons_watched: titles.reduce((n, t) => n + (t.seasons_done?.length || 0), 0),
      avg_rating: ratings.length ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10 : null,
      minutes_watched: watched.filter((t) => t.media_type === 'movie').reduce((n, t) => n + (t.runtime || 0), 0),
    },
    by_kind: count(watched, (t) => t.kind),
    by_genre: count(watched, (t) => t.genres),
    by_country: count(watched, (t) => t.countries),
    by_release_year: count(watched, (t) => t.year).sort((a, b) => a.key - b.key),
    by_watched_year: count(watched, (t) => t.watched_date?.slice(0, 4)).sort((a, b) => String(a.key).localeCompare(String(b.key))),
    collections: roots.map((r) => ({
      ...progress(r),
      children: cols.filter((c) => c.parent_id === r.id).map(progress),
    })),
  };
}
