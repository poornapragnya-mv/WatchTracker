import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { Poster } from '../components/Poster';
import { StatusBadge } from '../components/TitleCard';
import { useStore } from '../store';
import type { SearchResult, Status } from '../types';

export function Search() {
  const { upsertTitle, openTitle, toast, tmdbReady, reload } = useStore();
  const [q, setQ] = useState(() => sessionStorage.getItem('wt.search') || '');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
  }, []);

  useEffect(() => {
    sessionStorage.setItem('wt.search', q);
    const term = q.trim();
    if (term.length < 2) {
      setResults([]);
      setPages(0);
      return;
    }
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const r = await api.search(term, 1);
        setResults(r.results);
        setPage(1);
        setPages(r.total_pages);
        setError(null);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setLoading(false);
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [q]);

  const more = async () => {
    setLoading(true);
    try {
      const r = await api.search(q.trim(), page + 1);
      setResults((x) => [...x, ...r.results]);
      setPage(page + 1);
    } finally {
      setLoading(false);
    }
  };

  const add = async (r: SearchResult, status: Status) => {
    const key = `${r.media_type}:${r.tmdb_id}`;
    setAdding(key);
    try {
      const { title } = await api.add(r.media_type, r.tmdb_id, status);
      upsertTitle(title);
      setResults((list) => list.map((x) => (x.tmdb_id === r.tmdb_id && x.media_type === r.media_type ? { ...x, library_id: title.id, status: title.status } : x)));
      toast(`Added "${title.title}"`);
      reload();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setAdding(null);
    }
  };

  return (
    <div>
      <div className="toolbar">
        <input ref={input} className="grow big" type="search" placeholder="Search any movie, series, anime, K-drama…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {tmdbReady === false && <div className="notice">The TMDB key is not set yet, so search can't work. See "Add your TMDB key" in the README.</div>}
      {error && <div className="notice error">{error}</div>}
      {loading && results.length === 0 && <div className="empty">Searching…</div>}
      {!loading && q.trim().length >= 2 && results.length === 0 && !error && <div className="empty">No results.</div>}
      <div className="results">
        {results.map((r) => {
          const key = `${r.media_type}:${r.tmdb_id}`;
          return (
            <div key={key} className="result">
              <div className="result-poster" onClick={() => r.library_id && openTitle(r.library_id)}>
                <Poster path={r.poster_path} title={r.title} size="w185" />
              </div>
              <div className="result-body">
                <div className="result-title">
                  {r.title} <span className="muted">({r.year ?? 'TBA'})</span>
                </div>
                <div className="muted small">
                  {r.media_type === 'tv' ? (r.animated ? 'Animated series' : 'Series') : r.animated ? 'Animated movie' : 'Movie'}
                </div>
                <p className="small clamp">{r.overview}</p>
                <div className="row">
                  {r.library_id && r.status ? (
                    <>
                      <StatusBadge status={r.status} />
                      <button className="btn btn-small" onClick={() => openTitle(r.library_id!)}>
                        Open
                      </button>
                    </>
                  ) : (
                    <>
                      <button className="btn btn-accent btn-small" disabled={adding === key} onClick={() => add(r, 'plan')}>
                        + Add
                      </button>
                      <button className="btn btn-small" disabled={adding === key} onClick={() => add(r, 'watched')}>
                        ✓ Watched
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {page < pages && results.length > 0 && (
        <div className="row center">
          <button className="btn" disabled={loading} onClick={more}>
            {loading ? 'Loading…' : 'More results'}
          </button>
        </div>
      )}
    </div>
  );
}
