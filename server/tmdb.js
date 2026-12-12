// Small TMDB API client. Responses are cached in SQLite so repeat lookups are instant
// and the app keeps working when TMDB is slow.
import { httpError } from './repo.js';

const DAY = 24 * 60 * 60 * 1000;
const ANIMATION_GENRE = 16;

export function createTmdb({ db, key, baseUrl = 'https://api.themoviedb.org/3', fetchImpl = fetch }) {
  const configured = Boolean(key);
  const cacheGet = db.prepare('SELECT json, fetched_at FROM tmdb_cache WHERE key = ?');
  const cacheSet = db.prepare(
    'INSERT INTO tmdb_cache (key, json, fetched_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET json = excluded.json, fetched_at = excluded.fetched_at',
  );

  async function get(path, params = {}, { ttl = DAY } = {}) {
    if (!configured) throw httpError(503, 'TMDB key missing: add TMDB_API_KEY to the .env file and restart.');
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ''));
    const cacheKey = `${path}?${qs}`;
    const hit = cacheGet.get(cacheKey);
    if (hit && Date.now() - hit.fetched_at < ttl) return JSON.parse(hit.json);

    const headers = { accept: 'application/json' };
    // v4 "read access token" (long JWT) goes in a header; the short v3 key goes in the URL.
    if (key.startsWith('eyJ')) headers.authorization = `Bearer ${key}`;
    else qs.set('api_key', key);

    let lastErr;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetchImpl(`${baseUrl}${path}?${qs}`, { headers, signal: AbortSignal.timeout(15000) });
        if (res.status === 429) {
          await sleep(1000 * (attempt + 1));
          continue;
        }
        if (res.status === 401) throw httpError(502, 'TMDB rejected the API key. Check TMDB_API_KEY in .env.');
        if (res.status === 404) return null;
        if (!res.ok) throw httpError(502, `TMDB error ${res.status}`);
        const data = await res.json();
        cacheSet.run(cacheKey, JSON.stringify(data), Date.now());
        return data;
      } catch (e) {
        lastErr = e;
        if (e.status === 502 && String(e.message).includes('rejected')) throw e;
        await sleep(400 * (attempt + 1));
      }
    }
    // Stale cache beats no answer when TMDB is down.
    if (hit) return JSON.parse(hit.json);
    throw lastErr?.status ? lastErr : httpError(502, `Could not reach TMDB (${lastErr?.message || 'unknown error'})`);
  }

  return {
    configured,
    get,
    async searchMulti(query, page = 1) {
      const data = await get('/search/multi', { query, page, include_adult: 'false' }, { ttl: DAY });
      return {
        page: data.page,
        total_pages: data.total_pages,
        results: (data.results || []).filter((r) => r.media_type === 'movie' || r.media_type === 'tv').map(searchResult),
      };
    },
    async search(mediaType, query, year) {
      const params = { query, include_adult: 'false' };
      if (year) params[mediaType === 'movie' ? 'year' : 'first_air_date_year'] = year;
      const data = await get(`/search/${mediaType}`, params, { ttl: 7 * DAY });
      return (data?.results || []).map((r) => searchResult({ ...r, media_type: mediaType }));
    },
    async details(mediaType, id, { ttl = 7 * DAY } = {}) {
      const data = await get(`/${mediaType}/${id}`, { append_to_response: 'external_ids' }, { ttl });
      return data ? detailsToMeta(mediaType, data) : null;
    },
    async findImdb(imdbId) {
      const data = await get(`/find/${imdbId}`, { external_source: 'imdb_id' }, { ttl: 30 * DAY });
      const m = data?.movie_results?.[0];
      if (m) return { media_type: 'movie', tmdb_id: m.id };
      const t = data?.tv_results?.[0];
      if (t) return { media_type: 'tv', tmdb_id: t.id };
      return null;
    },
  };
}

export function searchResult(r) {
  const date = r.media_type === 'movie' ? r.release_date : r.first_air_date;
  const genreIds = r.genre_ids || [];
  return {
    tmdb_id: r.id,
    media_type: r.media_type,
    title: r.media_type === 'movie' ? r.title : r.name,
    original_title: r.media_type === 'movie' ? r.original_title : r.original_name,
    year: date ? Number(date.slice(0, 4)) : null,
    release_date: date || null,
    overview: r.overview || '',
    poster_path: r.poster_path || null,
    genre_ids: genreIds,
    animated: genreIds.includes(ANIMATION_GENRE),
    popularity: r.popularity || 0,
    vote_count: r.vote_count || 0,
    language: r.original_language || null,
    origin_country: r.origin_country || [],
  };
}

export function deriveKind(mediaType, animated, hint) {
  if (hint === 'special') return 'special';
  if (mediaType === 'movie') return animated ? 'animated_movie' : 'movie';
  return animated ? 'animated_series' : 'series';
}

export function detailsToMeta(mediaType, d) {
  const date = mediaType === 'movie' ? d.release_date : d.first_air_date;
  const genres = (d.genres || []).map((g) => g.name);
  const animated = (d.genres || []).some((g) => g.id === ANIMATION_GENRE);
  const countries =
    mediaType === 'movie'
      ? [...new Set([...(d.origin_country || []), ...(d.production_countries || []).map((c) => c.iso_3166_1)])]
      : d.origin_country || [];
  const networks =
    mediaType === 'tv'
      ? (d.networks || []).map((n) => n.name)
      : (d.production_companies || []).map((c) => c.name).slice(0, 5);
  const seasons =
    mediaType === 'tv'
      ? (d.seasons || []).map((s) => ({
          season_number: s.season_number,
          name: s.name,
          episode_count: s.episode_count,
          air_date: s.air_date || null,
        }))
      : [];
  return {
    tmdb_id: d.id,
    media_type: mediaType,
    kind: deriveKind(mediaType, animated),
    title: mediaType === 'movie' ? d.title : d.name,
    original_title: mediaType === 'movie' ? d.original_title : d.original_name,
    year: date ? Number(date.slice(0, 4)) : null,
    release_date: date || null,
    overview: d.overview || '',
    poster_path: d.poster_path || null,
    backdrop_path: d.backdrop_path || null,
    genres,
    countries,
    language: d.original_language || null,
    networks,
    seasons,
    runtime: mediaType === 'movie' ? d.runtime || null : d.episode_run_time?.[0] || null,
    imdb_id: d.imdb_id || d.external_ids?.imdb_id || null,
    tmdb_rating: d.vote_average ?? null,
    details_fetched_at: new Date().toISOString(),
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
