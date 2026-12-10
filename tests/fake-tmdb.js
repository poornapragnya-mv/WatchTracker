// A tiny in-memory stand-in for the TMDB API so tests run offline and deterministically.
import { normalize } from '../server/match.js';

let nextId = 1000;
const M = (title, year, extra = {}) => ({ id: nextId++, media_type: 'movie', title, year, ...extra });
const T = (name, year, extra = {}) => ({ id: nextId++, media_type: 'tv', title: name, year, ...extra });
const ANIM = { genres: [{ id: 16, name: 'Animation' }] };

export const CATALOG = [
  M('Iron Man', 2008, { imdb: 'tt0371746', runtime: 126 }),
  M('Iron Man 2', 2010),
  M('The Punisher', 2004),
  T('Marvel’s The Punisher', 2017),
  T('The Punisher', 1989),
  M('Supergirl', 2026),
  T('Supergirl', 2015, { seasons: 6 }),
  M('Supergirl', 1984),
  T('Spider-Man', 2017, ANIM),
  T('Spider-Man', 1994, ANIM),
  M('Spider-Man', 2002, { imdb: 'tt0145487' }),
  T('Loki', 2021, { seasons: 2 }),
  M('Werewolf by Night', 2022),
  M('Shang-Chi and the Legend of the Ten Rings', 2021),
  M('X2', 2003),
  M('Batman: The Dark Knight Returns, Part 1', 2012, ANIM),
  M('Batman: The Dark Knight Returns, Part 2', 2013, ANIM),
  M('Parasite', 2019, { imdb: 'tt6751668', country: 'KR' }),
  T('Crash Landing on You', 2019, { country: 'KR', seasons: 1, imdb: 'tt10850932' }),
];

const GENRE_NAMES = { 16: 'Animation', 28: 'Action' };

export function fakeFetch(calls = []) {
  return async (url) => {
    const u = new URL(url);
    calls.push(u.pathname + u.search);
    if (u.hostname === 'img.test') return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), { status: 200 });
    const p = u.pathname.replace(/^\/3/, '');
    const json = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json' } });
    let m;
    if ((m = p.match(/^\/search\/(movie|tv|multi)$/))) {
      const q = normalize(u.searchParams.get('query'));
      const year = Number(u.searchParams.get('year') || u.searchParams.get('first_air_date_year')) || null;
      const res = CATALOG.filter((c) => (m[1] === 'multi' || c.media_type === m[1]) && normalize(c.title).includes(q.replace(/^the /, '')))
        .filter((c) => !year || c.year === year)
        .map(toSearch);
      return json({ page: 1, total_pages: 1, results: res });
    }
    if ((m = p.match(/^\/(movie|tv)\/(\d+)$/))) {
      const c = CATALOG.find((x) => x.media_type === m[1] && x.id === Number(m[2]));
      return c ? json(toDetails(c)) : json({ status_message: 'not found' }, 404);
    }
    if ((m = p.match(/^\/find\/(tt\d+)$/))) {
      const c = CATALOG.find((x) => x.imdb === m[1]);
      return json({ movie_results: c?.media_type === 'movie' ? [toSearch(c)] : [], tv_results: c?.media_type === 'tv' ? [toSearch(c)] : [] });
    }
    return json({}, 404);
  };
}

function toSearch(c) {
  const date = `${c.year}-05-01`;
  const base = { id: c.id, media_type: c.media_type, overview: `About ${c.title}`, poster_path: `/p${c.id}.jpg`, genre_ids: (c.genres || [{ id: 28 }]).map((g) => g.id), popularity: 10, vote_count: 100 };
  return c.media_type === 'movie' ? { ...base, title: c.title, original_title: c.title, release_date: date } : { ...base, name: c.title, original_name: c.title, first_air_date: date };
}

function toDetails(c) {
  const s = toSearch(c);
  const genres = (c.genres || [{ id: 28 }]).map((g) => ({ id: g.id, name: GENRE_NAMES[g.id] }));
  const country = c.country || 'US';
  if (c.media_type === 'movie')
    return { ...s, genres, runtime: c.runtime || 100, imdb_id: c.imdb || null, production_countries: [{ iso_3166_1: country }], origin_country: [country], original_language: 'en', vote_average: 7.5, production_companies: [{ name: 'Studio' }] };
  return {
    ...s,
    genres,
    origin_country: [country],
    original_language: country === 'KR' ? 'ko' : 'en',
    networks: [{ name: 'Network' }],
    external_ids: { imdb_id: c.imdb || null },
    seasons: Array.from({ length: c.seasons || 1 }, (_, i) => ({ season_number: i + 1, name: `Season ${i + 1}`, episode_count: 6, air_date: `${c.year + i}-01-01` })),
    episode_run_time: [45],
    vote_average: 8,
  };
}
