// "Discover" features: where to stream, new releases, recommendations, yearly Wrapped, and a
// daily refresh that keeps series seasons and franchise movies up to date.
import { buildFranchises } from './franchises.js';

const DAY = 864e5;
const today = () => new Date().toISOString().slice(0, 10);
const daysFrom = (iso, n) => new Date(Date.parse(iso) + n * DAY).toISOString().slice(0, 10);

export function createDiscover({ repo, tmdb, library, log = () => {} }) {
  /** Streaming / rent / buy options in Japan (data from JustWatch via TMDB). */
  async function providers(title, region = 'JP') {
    if (!title.tmdb_id) return { region, link: null, stream: [], free: [], rent: [], buy: [] };
    const d = await tmdb.get(`/${title.media_type}/${title.tmdb_id}/watch/providers`, {}, { ttl: 3 * DAY });
    const r = d?.results?.[region] || {};
    const pick = (list) => (list || []).sort((a, b) => a.display_priority - b.display_priority).map((p) => ({ name: p.provider_name, logo: p.logo_path }));
    return { region, link: r.link || null, stream: pick(r.flatrate), free: pick([...(r.free || []), ...(r.ads || [])]), rent: pick(r.rent), buy: pick(r.buy) };
  }

  /**
   * New and upcoming things you care about: new seasons of series you've watched or are
   * watching, and movies in your franchise collections, from 45 days ago onwards.
   */
  function upcoming() {
    const from = daysFrom(today(), -45);
    const titles = repo.listTitles();
    const out = [];
    for (const t of titles) {
      if (t.media_type !== 'tv' || !['watched', 'watching'].includes(t.status)) continue;
      for (const s of t.seasons || []) {
        if (s.season_number > 0 && s.air_date && s.air_date >= from && !(t.seasons_done || []).includes(s.season_number)) {
          out.push({ key: `tv:${t.id}:s${s.season_number}`, id: t.id, title: t.title, what: s.name || `Season ${s.season_number}`, date: s.air_date, poster_path: t.poster_path, kind: 'season' });
        }
      }
    }
    const franchiseRoot = repo.listCollections().find((c) => c.name === 'Franchises' && c.parent_id == null);
    if (franchiseRoot) {
      const subs = repo.listCollections().filter((c) => c.parent_id === franchiseRoot.id);
      for (const c of subs) {
        for (const t of repo.collectionItems(c.id)) {
          if (t.status === 'watched' || !t.release_date || t.release_date < from) continue;
          out.push({ key: `movie:${t.id}`, id: t.id, title: t.title, what: `New in ${c.name}`, date: t.release_date, poster_path: t.poster_path, kind: 'movie' });
        }
      }
    }
    const seen = new Set();
    return out
      .filter((x) => (seen.has(x.key) ? false : seen.add(x.key)))
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((x) => ({ ...x, released: x.date <= today() }));
  }

  /** "Because you liked X": TMDB recommendations from your best-rated titles, minus what you already track. */
  async function recommend({ limit = 40 } = {}) {
    const titles = repo.listTitles();
    const tracked = new Set(titles.filter((t) => t.status).map((t) => `${t.media_type}:${t.tmdb_id}`));
    const seeds = titles
      .filter((t) => t.tmdb_id && t.status === 'watched' && (t.rating ?? 0) >= 8)
      .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || String(b.watched_date || '').localeCompare(String(a.watched_date || '')))
      .slice(0, 60);
    // Shuffle a little so the list changes between visits, but stay weighted to top ratings.
    const picked = seeds.sort(() => Math.random() - 0.4).slice(0, 18);
    const scores = new Map();
    for (const s of picked) {
      const d = await tmdb.get(`/${s.media_type}/${s.tmdb_id}/recommendations`, {}, { ttl: 7 * DAY }).catch(() => null);
      for (const [i, r] of (d?.results || []).slice(0, 12).entries()) {
        const k = `${s.media_type}:${r.id}`;
        if (tracked.has(k) || (r.vote_count || 0) < 50) continue;
        const cur = scores.get(k) || { r: { ...r, media_type: s.media_type }, score: 0, because: [] };
        cur.score += (12 - i) / 12 + (s.rating - 7) * 0.3;
        if (cur.because.length < 2) cur.because.push(s.title);
        scores.set(k, cur);
      }
    }
    return [...scores.values()]
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map(({ r, because }) => {
        const date = r.release_date || r.first_air_date || '';
        return {
          tmdb_id: r.id,
          media_type: r.media_type,
          title: r.title || r.name,
          year: date ? Number(date.slice(0, 4)) : null,
          poster_path: r.poster_path || null,
          overview: r.overview || '',
          tmdb_rating: r.vote_average ?? null,
          because,
        };
      });
  }

  /** Your year in watching. Uses the "date watched" of each title. */
  function wrapped(year) {
    const all = repo.listTitles().filter((t) => t.status === 'watched' || t.status === 'watching');
    const years = [...new Set(all.map((t) => (t.watched_date || '').slice(0, 4)).filter(Boolean))].sort().reverse();
    year = String(year || years[0] || new Date().getFullYear());
    const list = all.filter((t) => (t.watched_date || '').startsWith(year));
    const minutesOf = (t) => {
      if (t.media_type === 'movie') return t.runtime || 0;
      const eps = (t.seasons || [])
        .filter((s) => s.season_number > 0 && (t.status === 'watched' || (t.seasons_done || []).includes(s.season_number)))
        .reduce((n, s) => n + (s.episode_count || 0), 0);
      return eps * (t.runtime || 24);
    };
    const count = (fn) => {
      const m = new Map();
      for (const t of list) for (const k of fn(t)) m.set(k, (m.get(k) || 0) + 1);
      return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([key, n]) => ({ key, n }));
    };
    const months = Array.from({ length: 12 }, (_, i) => list.filter((t) => Number(t.watched_date.slice(5, 7)) === i + 1).length);
    const minutes = list.reduce((n, t) => n + minutesOf(t), 0);
    const top = list.filter((t) => t.rating != null).sort((a, b) => b.rating - a.rating || (b.tmdb_rating || 0) - (a.tmdb_rating || 0)).slice(0, 8);
    return {
      year: Number(year),
      years: years.map(Number),
      total: list.length,
      movies: list.filter((t) => t.media_type === 'movie').length,
      series: list.filter((t) => t.media_type === 'tv').length,
      anime: list.filter((t) => t.kind === 'animated_series' || t.kind === 'animated_movie').length,
      hours: Math.round(minutes / 60),
      genres: count((t) => t.genres || []),
      countries: count((t) => t.countries?.slice(0, 1) || []),
      months,
      busiest: months.indexOf(Math.max(...months)) + 1,
      top: top.map((t) => ({ id: t.id, title: t.title, year: t.year, rating: t.rating, poster_path: t.poster_path })),
    };
  }

  /** Daily: refresh seasons of series you follow, then pick up new franchise movies. */
  async function refreshDaily() {
    const series = repo.listTitles().filter((t) => t.media_type === 'tv' && t.tmdb_id && ['watched', 'watching'].includes(t.status));
    let n = 0;
    for (const t of series) {
      try {
        await library.refresh(t.id, { maxAgeMs: 20 * 3600 * 1000 });
        n++;
      } catch {
        /* keep going */
      }
    }
    const f = await buildFranchises({ repo, tmdb, library }).catch(() => null);
    log(`[daily] refreshed ${n} series, ${f ? f.added : 0} new franchise movies`);
  }

  function startDaily() {
    const run = () => refreshDaily().catch((e) => log(`[daily] ${e.message}`));
    setTimeout(run, 3 * 60 * 1000).unref();
    return setInterval(run, DAY).unref();
  }

  return { providers, upcoming, recommend, wrapped, refreshDaily, startDaily };
}
