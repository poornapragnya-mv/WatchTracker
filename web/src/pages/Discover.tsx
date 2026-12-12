import { useEffect, useMemo, useState } from 'react';
import { api, type Rec, type Upcoming, type Wrapped } from '../api';
import { Poster } from '../components/Poster';
import { countryName, useStore } from '../store';

type Tab = 'tonight' | 'new' | 'foryou' | 'wrapped';
const TABS: { id: Tab; label: string }[] = [
  { id: 'tonight', label: '🎲 Tonight' },
  { id: 'new', label: '🔔 New releases' },
  { id: 'foryou', label: '🧠 For you' },
  { id: 'wrapped', label: '📊 Wrapped' },
];

export function Discover({ go }: { go: (h: string) => void }) {
  const initial = (window.location.hash.split('/')[2] as Tab) || 'tonight';
  const [tab, setTab] = useState<Tab>(TABS.some((t) => t.id === initial) ? initial : 'tonight');
  const pick = (t: Tab) => {
    setTab(t);
    history.replaceState(null, '', `#/discover/${t}`);
  };
  useEffect(() => {
    const on = () => {
      const h = window.location.hash.split('/')[2] as Tab;
      if (TABS.some((t) => t.id === h)) setTab(h);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return (
    <div>
      <div className="seg discover-tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => pick(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'tonight' && <Tonight />}
      {tab === 'new' && <NewReleases />}
      {tab === 'foryou' && <ForYou />}
      {tab === 'wrapped' && <WrappedView go={go} />}
    </div>
  );
}

// ---------- Tonight ----------
const MOODS: { id: string; label: string; genres: string[] }[] = [
  { id: 'any', label: 'Anything', genres: [] },
  { id: 'scary', label: '😱 Scary', genres: ['Horror', 'Thriller'] },
  { id: 'laugh', label: '😂 Laugh', genres: ['Comedy'] },
  { id: 'action', label: '💥 Action', genres: ['Action', 'Adventure', 'Action & Adventure', 'War', 'War & Politics'] },
  { id: 'feel', label: '🥰 Feel-good', genres: ['Romance', 'Family', 'Music'] },
  { id: 'mind', label: '🌀 Mind-bending', genres: ['Mystery', 'Science Fiction', 'Sci-Fi & Fantasy', 'Fantasy'] },
];
const TYPES = [
  { id: 'any', label: 'Any type' },
  { id: 'movie', label: 'Movie' },
  { id: 'series', label: 'Series' },
  { id: 'anime', label: 'Anime' },
];

function Tonight() {
  const { titles, openTitle } = useStore();
  const [mood, setMood] = useState('any');
  const [type, setType] = useState('any');
  const [short, setShort] = useState(false);
  const [pickId, setPickId] = useState<number | null>(null);

  const pool = useMemo(() => {
    const g = MOODS.find((m) => m.id === mood)!.genres;
    return titles.filter((t) => {
      if (t.status !== 'plan') return false;
      if (g.length && !t.genres.some((x) => g.includes(x))) return false;
      const anime = t.kind === 'animated_series' || t.kind === 'animated_movie';
      if (type === 'movie' && t.media_type !== 'movie') return false;
      if (type === 'series' && (t.media_type !== 'tv' || anime)) return false;
      if (type === 'anime' && !anime) return false;
      if (short && t.media_type === 'movie' && (t.runtime || 999) > 120) return false;
      if (t.release_date && t.release_date > new Date().toISOString().slice(0, 10)) return false;
      return true;
    });
  }, [titles, mood, type, short]);

  const roll = () => {
    if (!pool.length) return setPickId(null);
    let next = pool[Math.floor(Math.random() * pool.length)];
    if (pool.length > 1 && next.id === pickId) next = pool[(pool.indexOf(next) + 1) % pool.length];
    setPickId(next.id);
  };
  useEffect(roll, [mood, type, short]); // eslint-disable-line react-hooks/exhaustive-deps
  // The library may load after this tab opens: pick as soon as there's something to pick from.
  useEffect(() => {
    if (pool.length && !pool.some((x) => x.id === pickId)) roll();
  }, [pool]); // eslint-disable-line react-hooks/exhaustive-deps
  const t = titles.find((x) => x.id === pickId) || null;

  return (
    <div className="tonight">
      <div className="seg">
        {MOODS.map((m) => (
          <button key={m.id} className={mood === m.id ? 'on' : ''} onClick={() => setMood(m.id)}>
            {m.label}
          </button>
        ))}
      </div>
      <div className="seg">
        {TYPES.map((m) => (
          <button key={m.id} className={type === m.id ? 'on' : ''} onClick={() => setType(m.id)}>
            {m.label}
          </button>
        ))}
        <button className={short ? 'on' : ''} onClick={() => setShort(!short)}>
          ⏱ Under 2h
        </button>
      </div>
      {!t ? (
        <div className="empty">Nothing on your watchlist matches. Try another mood. 🤷</div>
      ) : (
        <div className="pick-card">
          <button className="pick-poster" onClick={() => openTitle(t.id)}>
            <Poster path={t.poster_path} title={t.title} size="w342" />
          </button>
          <div className="pick-info">
            <div className="muted small">Tonight you're watching…</div>
            <h2>{t.title}</h2>
            <div className="muted">
              {t.year ?? 'TBA'} · {t.genres.slice(0, 3).join(', ')}
              {t.runtime ? ` · ${t.runtime} min${t.media_type === 'tv' ? '/ep' : ''}` : ''}
            </div>
            <p className="overview clamp">{t.overview}</p>
            <div className="toolbar">
              <button className="btn btn-accent" onClick={roll}>
                🎲 Another one
              </button>
              <button className="btn" onClick={() => openTitle(t.id)}>
                Details & where to watch
              </button>
            </div>
            <div className="muted small">{pool.length} on your watchlist match</div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- New releases ----------
function when(date: string) {
  const d = Math.round((Date.parse(date) - Date.parse(new Date().toISOString().slice(0, 10))) / 864e5);
  if (d === 0) return 'Today';
  if (d < 0) return d === -1 ? 'Out since yesterday' : `Out ${-d} days ago`;
  if (d === 1) return 'Tomorrow';
  if (d < 60) return `In ${d} days`;
  return new Date(date).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
}

function NewReleases() {
  const { openTitle } = useStore();
  const [items, setItems] = useState<Upcoming[] | null>(null);
  useEffect(() => {
    api.upcoming().then(setItems, () => setItems([]));
  }, []);
  if (!items) return <div className="empty">Loading…</div>;
  if (!items.length) return <div className="empty">Nothing new for the series and franchises you follow right now.</div>;
  const out = items.filter((i) => i.released);
  const soon = items.filter((i) => !i.released);
  const row = (i: Upcoming) => (
    <button key={i.key} className="rel-row" onClick={() => openTitle(i.id)}>
      <Poster path={i.poster_path} title={i.title} size="w185" />
      <span className="rel-text">
        <span className="rel-title">{i.title}</span>
        <span className="muted small">{i.what}</span>
      </span>
      <span className={`rel-when ${i.released ? 'out' : ''}`}>{when(i.date)}</span>
    </button>
  );
  return (
    <div>
      <p className="muted small">New seasons of series you've watched and new movies in your franchises. The Android app sends a notification when one comes out.</p>
      {out.length > 0 && (
        <>
          <h3>Out now</h3>
          <div className="rel-list">{out.map(row)}</div>
        </>
      )}
      {soon.length > 0 && (
        <>
          <h3>Coming soon</h3>
          <div className="rel-list">{[...soon].map(row)}</div>
        </>
      )}
    </div>
  );
}

// ---------- For you ----------
function ForYou() {
  const { reload, toast } = useStore();
  const [recs, setRecs] = useState<Rec[] | null>(null);
  const [added, setAdded] = useState<Set<string>>(new Set());
  const load = () => {
    setRecs(null);
    api.recommend().then(setRecs, (e) => (toast((e as Error).message), setRecs([])));
  };
  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps
  const add = async (r: Rec) => {
    try {
      await api.add(r.media_type, r.tmdb_id, 'plan');
      setAdded(new Set(added).add(`${r.media_type}:${r.tmdb_id}`));
      reload();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  return (
    <div>
      <div className="count-row">
        <p className="muted small">Picked from what you rated 8+. Tap + to add to your watchlist.</p>
        <button className="btn btn-small" onClick={load}>
          ↻ New picks
        </button>
      </div>
      {!recs ? (
        <div className="empty">Finding things you'll like…</div>
      ) : (
        <div className="grid">
          {recs.map((r) => {
            const k = `${r.media_type}:${r.tmdb_id}`;
            return (
              <div key={k} className="card rec-card">
                <div className="card-poster">
                  <Poster path={r.poster_path} title={r.title} />
                  <button className={`rec-add ${added.has(k) ? 'done' : ''}`} onClick={() => add(r)} disabled={added.has(k)} aria-label={`Add ${r.title} to watchlist`}>
                    {added.has(k) ? '✓' : '+'}
                  </button>
                  {r.tmdb_rating ? <span className="rating-chip">★ {r.tmdb_rating.toFixed(1)}</span> : null}
                </div>
                <div className="card-meta">
                  <div className="card-title">{r.title}</div>
                  <div className="card-sub">
                    {r.year ?? 'TBA'} · {r.media_type === 'tv' ? 'Series' : 'Movie'}
                  </div>
                  <div className="card-because">Because you liked {r.because[0]}</div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ---------- Wrapped ----------
const MONTHS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function WrappedView({ go }: { go: (h: string) => void }) {
  const { openTitle } = useStore();
  const [w, setW] = useState<Wrapped | null>(null);
  const [year, setYear] = useState<number | undefined>();
  useEffect(() => {
    api.wrapped(year).then(setW, () => setW(null));
  }, [year]);
  if (!w) return <div className="empty">Loading…</div>;
  const max = Math.max(1, ...w.months);
  return (
    <div className="wrapped">
      <div className="seg">
        {w.years.slice(0, 8).map((y) => (
          <button key={y} className={y === w.year ? 'on' : ''} onClick={() => setYear(y)}>
            {y}
          </button>
        ))}
      </div>
      {w.total === 0 ? (
        <div className="empty">No "date watched" in {w.year} yet.</div>
      ) : (
        <>
          <div className="wrap-hero">
            <div className="muted">Your {w.year} in watching</div>
            <div className="wrap-big">{w.hours.toLocaleString()} hours</div>
            <div className="muted">≈ {Math.round(w.hours / 24)} full days in front of a screen 🍿</div>
          </div>
          <div className="wrap-stats">
            <div>
              <b>{w.total}</b>
              <span>titles</span>
            </div>
            <div>
              <b>{w.movies}</b>
              <span>movies</span>
            </div>
            <div>
              <b>{w.series}</b>
              <span>series</span>
            </div>
            <div>
              <b>{w.anime}</b>
              <span>anime</span>
            </div>
          </div>
          <h3>Month by month</h3>
          <div className="wrap-months" aria-label={`Busiest month: ${MONTH_NAMES[w.busiest - 1]}`}>
            {w.months.map((n, i) => (
              <div key={i} className={`wrap-month ${i + 1 === w.busiest ? 'top' : ''}`} title={`${MONTH_NAMES[i]}: ${n}`}>
                <span className="wrap-n">{n || ''}</span>
                <span className="wrap-bar" style={{ height: `${(n / max) * 100}%` }} />
                <span className="wrap-m">{MONTHS[i]}</span>
              </div>
            ))}
          </div>
          <p className="muted small">Busiest month: {MONTH_NAMES[w.busiest - 1]}</p>
          <div className="wrap-cols">
            <div>
              <h3>Top genres</h3>
              <ol className="wrap-list">
                {w.genres.map((g) => (
                  <li key={g.key}>
                    {g.key} <span className="muted">{g.n}</span>
                  </li>
                ))}
              </ol>
            </div>
            <div>
              <h3>Top countries</h3>
              <ol className="wrap-list">
                {w.countries.map((g) => (
                  <li key={g.key}>
                    {countryName(g.key)} <span className="muted">{g.n}</span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
          {w.top.length > 0 && (
            <>
              <h3>Your favourites</h3>
              <div className="grid">
                {w.top.map((t) => (
                  <button key={t.id} className="card" onClick={() => openTitle(t.id)}>
                    <div className="card-poster">
                      <Poster path={t.poster_path} title={t.title} />
                      <span className="rating-chip">★ {t.rating}</span>
                    </div>
                    <div className="card-meta">
                      <div className="card-title">{t.title}</div>
                    </div>
                  </button>
                ))}
              </div>
            </>
          )}
          <p className="muted small">
            Based on each title's "date watched". Missing dates?{' '}
            <button className="link" onClick={() => go('#/')}>
              Set them in your library
            </button>
            .
          </p>
        </>
      )}
    </div>
  );
}

