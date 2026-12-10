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

export function CollectionView({ id, go }: { id: number; go: (h: string) => void }) {
  const { collections, titles, reload, upsertTitle, toast, openTitle } = useStore();
  const col = collections.find((c) => c.id === id);
  const [checklist, setChecklist] = useState(() => localStorage.getItem('wt.checklist') !== 'off');
  const [loaded, setLoaded] = useState(false);
  const [sub, setSub] = useState('');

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

  const all = sections.flatMap((s) => sectionItems[s.id] || []).map((tid) => byId.get(tid)).filter(Boolean) as Title[];
  const uniqueWatched = new Set(all.filter((t) => t.status === 'watched').map((t) => t.id)).size;
  const uniqueTotal = new Set(all.map((t) => t.id)).size;

  return (
    <div>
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
      <div className="col-title-row">
        <h2>{col.name}</h2>
        <Progress watched={uniqueWatched} total={uniqueTotal} />
      </div>
      <div className="toolbar">
        <label className="switch">
          <input
            type="checkbox"
            checked={checklist}
            onChange={(e) => {
              setChecklist(e.target.checked);
              localStorage.setItem('wt.checklist', e.target.checked ? 'on' : 'off');
            }}
          />
          Quick checklist mode
        </label>
        <span className="grow" />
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
            go(col.parent_id ? `#/collections/${col.parent_id}` : '#/collections');
          }}
        >
          Delete
        </button>
      </div>

      {!loaded && <div className="empty">Loading…</div>}
      {loaded && uniqueTotal === 0 && (
        <div className="empty">Empty. Open any title (Search or Library) and use "Add to collection".</div>
      )}

      {sections.map((s) => {
        const list = (sectionItems[s.id] || []).map((tid) => byId.get(tid)).filter(Boolean) as Title[];
        if (!list.length) return null;
        const w = list.filter((t) => t.status === 'watched').length;
        return (
          <section key={s.id} className="section">
            {children.length > 0 && (
              <div className="section-head">
                <button className="link h3" onClick={() => go(`#/collections/${s.id}`)}>
                  {s.name}
                </button>
                <span className="muted small">
                  {w} / {list.length}
                </span>
              </div>
            )}
            {checklist ? (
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
