import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { Poster } from '../components/Poster';
import { TitleCard } from '../components/TitleCard';
import { collectionPath, useStore } from '../store';
import type { Collection, Title } from '../types';

function Progress({ watched, total }: { watched: number; total: number }) {
  const pct = total ? Math.round((watched / total) * 100) : 0;
  return (
    <div className="progress" title={`${watched} of ${total} watched`}>
      <div className="progress-bar" style={{ width: `${pct}%` }} />
      <span>
        {watched} / {total}
      </span>
    </div>
  );
}

export function Collections({ go }: { go: (h: string) => void }) {
  const { collections, reload, toast } = useStore();
  const [name, setName] = useState('');
  const roots = collections.filter((c) => c.parent_id == null);

  const create = async () => {
    if (!name.trim()) return;
    try {
      await api.createCollection(name.trim());
      setName('');
      reload();
    } catch (e) {
      toast((e as Error).message);
    }
  };

  return (
    <div>
      <div className="toolbar">
        <input className="grow" placeholder='New collection, e.g. "K-dramas" or "Horror"' value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && create()} />
        <button className="btn btn-accent" onClick={create}>
          Create
        </button>
      </div>
      {roots.length === 0 && (
        <div className="empty">
          <p>No collections yet.</p>
          <button className="btn" onClick={() => go('#/data')}>
            Import the Marvel &amp; DC starter list
          </button>
        </div>
      )}
      <div className="col-list">
        {roots.map((r) => (
          <div key={r.id} className="col-card">
            <button className="col-head" onClick={() => go(`#/collections/${r.id}`)}>
              <span className="col-name">{r.name}</span>
              <Progress {...r.progress} />
            </button>
            {collections.filter((c) => c.parent_id === r.id).length > 0 && (
              <div className="col-children">
                {collections
                  .filter((c) => c.parent_id === r.id)
                  .map((c) => (
                    <button key={c.id} className="col-child" onClick={() => go(`#/collections/${c.id}`)}>
                      <span>{c.name}</span>
                      <Progress {...c.progress} />
                    </button>
                  ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

type View = 'grid' | 'check' | 'timeline';
type Show = 'all' | 'todo' | 'done';
type Order = 'release' | 'list';

function loadView(): View {
  try {
    const v = localStorage.getItem('wt.view');
    if (v === 'grid' || v === 'check' || v === 'timeline') return v;
    return localStorage.getItem('wt.checklist') === 'off' ? 'grid' : 'check';
  } catch {
    return 'check';
  }
}

const releaseKey = (t: Title) => t.release_date || (t.year ? `${t.year}-12-31` : '9999');

const KIND_SHORT: Record<string, string> = {
  movie: 'Movie',
  series: 'Series',
  animated_movie: 'Animated movie',
  animated_series: 'Animated series',
  special: 'Special',
};

function Timeline({ list, nextId, toggle, openTitle }: { list: { t: Title; n: number }[]; nextId?: number; toggle: (t: Title) => void; openTitle: (id: number) => void }) {
  return (
    <ol className="timeline">
      {list.map(({ t, n }) => {
        const done = t.status === 'watched';
        const next = t.id === nextId;
        return (
          <li key={t.id} className={`tl-item ${done ? 'done' : ''} ${next ? 'next' : ''}`}>
            <button className="tl-dot" onClick={() => toggle(t)} aria-pressed={done} aria-label={`${t.title}: ${done ? 'watched' : 'not watched'}. Tap to toggle.`}>
              {done ? '✓' : n}
            </button>
            <button className="tl-card" onClick={() => openTitle(t.id)}>
              <Poster path={t.poster_path} title={t.title} size="w185" />
              <span className="tl-text">
                {next && <span className="tl-badge">Up next</span>}
                <span className="tl-title">{t.title}</span>
                <span className="muted small">
                  {t.release_date || t.year || 'TBA'} · {KIND_SHORT[t.kind] || t.kind}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

export function CollectionView({ id, go }: { id: number; go: (h: string) => void }) {
  const { collections, titles, reload, upsertTitle, toast, openTitle } = useStore();
  const col = collections.find((c) => c.id === id);
  const [view, setViewState] = useState<View>(loadView);
  const [show, setShow] = useState<Show>('all');
  const [order, setOrder] = useState<Order>('release');
  const [loaded, setLoaded] = useState(false);
  const [sub, setSub] = useState('');

  const setView = (v: View) => {
    setViewState(v);
    try {
      localStorage.setItem('wt.view', v);
    } catch {
      /* private mode: fine */
    }
  };

  const children = collections.filter((c) => c.parent_id === id);
  const sections: Collection[] = children.length ? children : col ? [col] : [];

  // Keep items fresh: collection membership comes from the server, title data from the store.
  const [sectionItems, setSectionItems] = useState<Record<number, number[]>>({});
  useEffect(() => {
    let alive = true;
    Promise.all(sections.map((s) => api.collectionItems(s.id).then((list) => [s.id, list.map((t) => t.id)] as const))).then((pairs) => {
      if (!alive) return;
      setSectionItems(Object.fromEntries(pairs));
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, [id, collections.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const byId = useMemo(() => new Map(titles.map((t) => [t.id, t])), [titles]);

  if (!col) return <div className="empty">Collection not found.</div>;

  const back = () => go(col.parent_id ? `#/collections/${col.parent_id}` : '#/collections');

  const toggle = async (t: Title) => {
    const next = t.status === 'watched' ? null : 'watched';
    upsertTitle({ ...t, status: next });
    try {
      upsertTitle(await api.update(t.id, { status: next }));
      reload();
    } catch (e) {
      upsertTitle(t);
      toast((e as Error).message);
    }
  };

  const pass = (t: Title) => (show === 'all' ? true : show === 'done' ? t.status === 'watched' : t.status !== 'watched');

  const all = sections.flatMap((s) => sectionItems[s.id] || []).map((tid) => byId.get(tid)).filter(Boolean) as Title[];
  const unique = [...new Map(all.map((t) => [t.id, t])).values()];
  const uniqueWatched = unique.filter((t) => t.status === 'watched').length;
  const uniqueTotal = unique.length;

  // One combined watch order across every sub-section: movies, series and animation together.
  const ordered = order === 'release' ? [...unique].sort((a, b) => releaseKey(a).localeCompare(releaseKey(b))) : unique;
  const nextId = ordered.find((t) => t.status !== 'watched')?.id;
  const timeline = ordered.map((t, i) => ({ t, n: i + 1 })).filter(({ t }) => pass(t));

  return (
    <div>
      <div className="col-nav">
        <button className="btn back-btn" onClick={back} aria-label="Back">
          ← Back
        </button>
        <div className="crumbs">
          <button className="link" onClick={() => go('#/collections')}>
            Collections
          </button>
          {col.parent_id && (
            <>
              {' / '}
              <button className="link" onClick={() => go(`#/collections/${col.parent_id}`)}>
                {collectionPath(collections, col.parent_id)}
              </button>
            </>
          )}
        </div>
      </div>
      <div className="col-title-row">
        <h2>{col.name}</h2>
        <Progress watched={uniqueWatched} total={uniqueTotal} />
      </div>

      <div className="view-bar">
        <div className="seg" role="group" aria-label="View">
          <button className={view === 'check' ? 'on' : ''} onClick={() => setView('check')}>
            ✓ Checklist
          </button>
          <button className={view === 'grid' ? 'on' : ''} onClick={() => setView('grid')}>
            ▦ Cards
          </button>
          <button className={view === 'timeline' ? 'on' : ''} onClick={() => setView('timeline')}>
            ⟟ Timeline
          </button>
        </div>
        <div className="seg" role="group" aria-label="Show">
          <button className={show === 'all' ? 'on' : ''} onClick={() => setShow('all')}>
            All
          </button>
          <button className={show === 'todo' ? 'on' : ''} onClick={() => setShow('todo')}>
            Not watched
          </button>
          <button className={show === 'done' ? 'on' : ''} onClick={() => setShow('done')}>
            Watched
          </button>
        </div>
        {view === 'timeline' && (
          <div className="seg" role="group" aria-label="Order">
            <button className={order === 'release' ? 'on' : ''} onClick={() => setOrder('release')}>
              Release order
            </button>
            <button className={order === 'list' ? 'on' : ''} onClick={() => setOrder('list')}>
              List order
            </button>
          </div>
        )}
      </div>

      <details className="col-manage">
        <summary>Manage collection</summary>
        <div className="toolbar">
          {col.parent_id == null && (
            <>
              <input placeholder="New sub-section" value={sub} onChange={(e) => setSub(e.target.value)} />
              <button
                className="btn"
                onClick={async () => {
                  if (!sub.trim()) return;
                  await api.createCollection(sub.trim(), col.id);
                  setSub('');
                  reload();
                }}
              >
                Add
              </button>
            </>
          )}
          <button
            className="btn btn-ghost"
            onClick={async () => {
              const n = prompt('Rename collection', col.name);
              if (n && n.trim()) {
                await api.renameCollection(col.id, n.trim());
                reload();
              }
            }}
          >
            Rename
          </button>
          <button
            className="btn btn-danger"
            onClick={async () => {
              if (!confirm(`Delete the collection "${col.name}"${children.length ? ' and its sub-sections' : ''}? The titles stay in your library.`)) return;
              await api.deleteCollection(col.id);
              await reload();
              back();
            }}
          >
            Delete
          </button>
        </div>
      </details>

      {!loaded && <div className="empty">Loading…</div>}
      {loaded && uniqueTotal === 0 && (
        <div className="empty">Empty. Open any title (Search or Library) and use "Add to collection".</div>
      )}

      {loaded && view === 'timeline' && uniqueTotal > 0 && (
        <>
          <p className="muted small">
            Everything in {col.name} in one line, oldest first. Tap a circle to mark it watched, tap a title for details.
          </p>
          {timeline.length ? <Timeline list={timeline} nextId={nextId} toggle={toggle} openTitle={openTitle} /> : <div className="empty">Nothing here with this filter. 🎉</div>}
        </>
      )}

      {view !== 'timeline' &&
        sections.map((s) => {
          const full = (sectionItems[s.id] || []).map((tid) => byId.get(tid)).filter(Boolean) as Title[];
          const list = full.filter(pass);
          if (!list.length) return null;
          const w = full.filter((t) => t.status === 'watched').length;
          return (
            <section key={s.id} className="section">
              {children.length > 0 && (
                <div className="section-head">
                  <button className="link h3" onClick={() => go(`#/collections/${s.id}`)}>
                    {s.name}
                  </button>
                  <span className="muted small">
                    {w} / {full.length}
                  </span>
                </div>
              )}
              {view === 'check' ? (
                <div className="grid grid-check">
                  {list.map((t) => (
                    <div key={t.id} className={`check-card ${t.status === 'watched' ? 'done' : ''}`}>
                      <button className="check-poster" onClick={() => toggle(t)} aria-pressed={t.status === 'watched'} aria-label={`${t.title}: ${t.status === 'watched' ? 'watched' : 'not watched'}`}>
                        <Poster path={t.poster_path} title={t.title} size="w185" />
                        <span className="tick">{t.status === 'watched' ? '✓' : ''}</span>
                      </button>
                      <button className="check-label" onClick={() => openTitle(t.id)}>
                        {t.title}
                        <span className="muted"> {t.year ?? 'TBA'}</span>
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="grid">
                  {list.map((t) => (
                    <TitleCard key={t.id} t={t} />
                  ))}
                </div>
              )}
            </section>
          );
        })}
    </div>
  );
}
