import { useMemo, useState } from 'react';
import { TitleCard } from '../components/TitleCard';
import { stepCardSize, useCardSize } from '../cardSize';
import { collectionPath, countryName, descendants, useStore } from '../store';
import { KIND_LABEL, STATUS_LABEL, type Kind, type Status, type Title } from '../types';

type StatusFilter = 'tracked' | Status | 'untracked' | 'all';
type SortKey = 'title' | 'year' | 'watched_date' | 'rating' | 'added';

const SAVED = 'wt.library.filters';

export function Library({ go }: { go: (h: string) => void }) {
  const { titles, collections, loading, error } = useStore();
  const size = useCardSize();
  const initial = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem(SAVED) || '{}');
    } catch {
      return {};
    }
  }, []);
  const [text, setText] = useState('');
  const [status, setStatus] = useState<StatusFilter>(initial.status || 'tracked');
  const [kind, setKind] = useState<Kind | ''>(initial.kind || '');
  const [genre, setGenre] = useState('');
  const [country, setCountry] = useState('');
  const [year, setYear] = useState('');
  const [col, setCol] = useState('');
  const [network, setNetwork] = useState('');
  const [sort, setSort] = useState<SortKey>(initial.sort || 'title');
  const [desc, setDesc] = useState<boolean>(initial.desc || false);
  const [showFilters, setShowFilters] = useState(false);

  const remember = (patch: object) => localStorage.setItem(SAVED, JSON.stringify({ status, kind, sort, desc, ...patch }));

  const options = useMemo(() => {
    const g = new Set<string>();
    const c = new Set<string>();
    const y = new Set<number>();
    const n = new Map<string, number>();
    for (const t of titles) {
      t.genres.forEach((x) => g.add(x));
      t.countries.forEach((x) => c.add(x));
      if (t.year) y.add(t.year);
      t.networks.forEach((x) => n.set(x, (n.get(x) || 0) + 1));
    }
    return {
      genres: [...g].sort(),
      countries: [...c].sort((a, b) => countryName(a).localeCompare(countryName(b))),
      decades: [...new Set([...y].map((v) => Math.floor(v / 10) * 10))].sort((a, b) => b - a),
      networks: [...n.entries()].filter(([, k]) => k >= 1).sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k]) => k).sort(),
    };
  }, [titles]);

  const list = useMemo(() => {
    const colSet = col ? descendants(collections, Number(col)) : null;
    const q = text.trim().toLowerCase();
    const out = titles.filter((t) => {
      if (status === 'tracked' && !t.status) return false;
      if (status === 'untracked' && t.status) return false;
      if (status !== 'tracked' && status !== 'untracked' && status !== 'all' && t.status !== status) return false;
      if (kind && t.kind !== kind) return false;
      if (genre && !t.genres.includes(genre)) return false;
      if (country && !t.countries.includes(country)) return false;
      if (network && !t.networks.includes(network)) return false;
      if (year) {
        if (year.endsWith('s')) {
          const d = Number(year.slice(0, 4));
          if (!t.year || t.year < d || t.year > d + 9) return false;
        } else if (t.year !== Number(year)) return false;
      }
      if (colSet && !t.collection_ids.some((id) => colSet.has(id))) return false;
      if (q && !t.title.toLowerCase().includes(q) && !(t.original_title || '').toLowerCase().includes(q)) return false;
      return true;
    });
    const val = (t: Title): string | number => {
      switch (sort) {
        case 'year':
          return t.year ?? 9999;
        case 'watched_date':
          return t.watched_date || '';
        case 'rating':
          return t.rating ?? -1;
        case 'added':
          return t.created_at;
        default:
          return t.title.toLowerCase().replace(/^the /, '');
      }
    };
    out.sort((a, b) => {
      const x = val(a);
      const y = val(b);
      const r = x < y ? -1 : x > y ? 1 : a.title.localeCompare(b.title);
      return desc ? -r : r;
    });
    return out;
  }, [titles, collections, text, status, kind, genre, country, network, year, col, sort, desc]);

  const activeFilters = [kind, genre, country, year, col, network].filter(Boolean).length;

  if (loading) return <div className="empty">Loading your library…</div>;
  if (error) return <div className="empty error">Could not reach the server: {error}</div>;

  return (
    <div>
      <div className="toolbar">
        <input className="grow" type="search" placeholder="Filter my library…" value={text} onChange={(e) => setText(e.target.value)} />
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as StatusFilter);
            remember({ status: e.target.value });
          }}
        >
          <option value="tracked">My library</option>
          {(Object.keys(STATUS_LABEL) as Status[]).map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
            </option>
          ))}
          <option value="untracked">Not watched (collections only)</option>
          <option value="all">Everything</option>
        </select>
        <button className={`btn ${activeFilters ? 'btn-accent' : ''}`} onClick={() => setShowFilters((v) => !v)}>
          Filters{activeFilters ? ` (${activeFilters})` : ''}
        </button>
      </div>

      {showFilters && (
        <div className="filters">
          <select value={kind} onChange={(e) => (setKind(e.target.value as Kind | ''), remember({ kind: e.target.value }))}>
            <option value="">All types</option>
            {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </select>
          <select value={genre} onChange={(e) => setGenre(e.target.value)}>
            <option value="">All genres</option>
            {options.genres.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
          <select value={country} onChange={(e) => setCountry(e.target.value)}>
            <option value="">All countries</option>
            {options.countries.map((c) => (
              <option key={c} value={c}>
                {countryName(c)}
              </option>
            ))}
          </select>
          <select value={year} onChange={(e) => setYear(e.target.value)}>
            <option value="">Any year</option>
            {options.decades.map((d) => (
              <option key={d} value={`${d}s`}>
                {d}s
              </option>
            ))}
          </select>
          <select value={col} onChange={(e) => setCol(e.target.value)}>
            <option value="">Any collection</option>
            {collections
              .map((c) => ({ id: c.id, path: collectionPath(collections, c.id) }))
              .sort((a, b) => a.path.localeCompare(b.path))
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.path}
                </option>
              ))}
          </select>
          <select value={network} onChange={(e) => setNetwork(e.target.value)} title="Network or studio, e.g. Netflix">
            <option value="">Any network / studio</option>
            {options.networks.map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
          <select value={sort} onChange={(e) => (setSort(e.target.value as SortKey), remember({ sort: e.target.value }))}>
            <option value="title">Sort: Title</option>
            <option value="year">Sort: Year</option>
            <option value="watched_date">Sort: Date watched</option>
            <option value="rating">Sort: My rating</option>
            <option value="added">Sort: Recently added</option>
          </select>
          <button className="btn" onClick={() => (setDesc(!desc), remember({ desc: !desc }))}>
            {desc ? '↓ Desc' : '↑ Asc'}
          </button>
          {activeFilters > 0 && (
            <button className="btn btn-ghost" onClick={() => (setKind(''), setGenre(''), setCountry(''), setYear(''), setCol(''), setNetwork(''))}>
              Clear
            </button>
          )}
        </div>
      )}

      <div className="count-row">
        <span className="count muted">
          {list.length} {list.length === 1 ? 'title' : 'titles'}
        </span>
        <span className="size-ctl" title="Card size (or pinch with two fingers)">
          <button className="icon-btn small" onClick={() => stepCardSize(-1)} disabled={size.smallest} aria-label="Smaller cards, more per row">
            −
          </button>
          <span className="muted small">Size</span>
          <button className="icon-btn small" onClick={() => stepCardSize(1)} disabled={size.largest} aria-label="Bigger cards, fewer per row">
            +
          </button>
        </span>
      </div>
      {list.length === 0 ? (
        <div className="empty">
          {titles.length === 0 ? (
            <>
              <p>Your library is empty.</p>
              <div className="row center">
                <button className="btn btn-accent" onClick={() => go('#/search')}>
                  Search titles
                </button>
                <button className="btn" onClick={() => go('#/data')}>
                  Import Marvel &amp; DC starter list
                </button>
              </div>
            </>
          ) : (
            <p>Nothing matches these filters.</p>
          )}
        </div>
      ) : (
        <div className="grid">
          {list.map((t) => (
            <TitleCard key={t.id} t={t} />
          ))}
        </div>
      )}
    </div>
  );
}
