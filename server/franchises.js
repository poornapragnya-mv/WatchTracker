// Build "Franchises / <name>" collections from TMDB movie collections (Harry Potter, The
// Conjuring, ...). Only franchises where you've watched (or are watching) at least one movie
// are created; "Plan to watch" alone doesn't count. Every movie of the franchise is added in
// release order, so the timeline shows what's left. Franchises you haven't started are removed,
// along with movies that were only there because of them. Safe to run again.
export async function buildFranchises({ repo, tmdb, library }, { onProgress = () => {} } = {}) {
  const seen = (t) => t.status === 'watched' || t.status === 'watching';
  const movies = repo.listTitles().filter((t) => t.media_type === 'movie' && t.tmdb_id && seen(t));
  const groups = new Map();
  let done = 0;
  for (const t of movies) {
    try {
      const d = await tmdb.get(`/movie/${t.tmdb_id}`, { append_to_response: 'external_ids' }, { ttl: 7 * 864e5 });
      const c = d?.belongs_to_collection;
      if (c) groups.set(c.id, c.name);
    } catch {
      /* skip this movie */
    }
    onProgress(++done, movies.length * 2);
  }

  const result = { franchises: [], added: 0, linked: 0 };
  const ids = [...groups.keys()];
  for (const [i, cid] of ids.entries()) {
    const c = await tmdb.get(`/collection/${cid}`, {}, { ttl: 7 * 864e5 }).catch(() => null);
    const parts = (c?.parts || []).filter((p) => p.release_date).sort((a, b) => a.release_date.localeCompare(b.release_date));
    if (parts.length >= 2) {
      const name = (c.name || groups.get(cid)).replace(/\s+Collection$/i, '').trim();
      const col = repo.ensureCollectionPath(`Franchises / ${name}`);
      for (const p of parts) {
        try {
          const { title, created } = await library.ensureTitle('movie', p.id);
          if (created) result.added++;
          if (repo.addToCollection(col.id, title.id)) result.linked++;
        } catch {
          /* one missing part shouldn't stop the rest */
        }
      }
      result.franchises.push(name);
    }
    onProgress(movies.length + Math.round(((i + 1) / ids.length) * movies.length), movies.length * 2);
  }
  result.franchises.sort();
  result.removed = pruneUnstarted(repo, seen);
  return result;
}

/** Drop franchise collections with nothing watched, then movies left in no collection and never touched. */
function pruneUnstarted(repo, seen) {
  const root = repo.listCollections().find((c) => c.name === 'Franchises' && c.parent_id == null);
  if (!root) return 0;
  let removed = 0;
  for (const c of repo.listCollections().filter((x) => x.parent_id === root.id)) {
    if (!repo.collectionItems(c.id).some(seen)) {
      repo.deleteCollection(c.id);
      removed++;
    }
  }
  repo.db
    .prepare(
      `DELETE FROM titles WHERE status IS NULL AND rating IS NULL AND (notes IS NULL OR notes = '')
       AND id NOT IN (SELECT title_id FROM collection_items)`,
    )
    .run();
  return removed;
}
