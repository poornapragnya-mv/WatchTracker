import { useEffect, useState } from 'react';
import { api, type Providers } from '../api';
import { collectionPath, countryName, languageName, useStore } from '../store';
import { KIND_LABEL, STATUS_LABEL, type Kind, type Status, type Title } from '../types';
import { Poster } from './Poster';

export function TitleModal() {
  const { openId, openTitle, titles, collections, upsertTitle, dropTitle, reload, toast } = useStore();
  const t = titles.find((x) => x.id === openId) || null;
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [addCol, setAddCol] = useState('');
  const [prov, setProv] = useState<Providers | null>(null);

  useEffect(() => {
    setNotes(t?.notes || '');
    setAddCol('');
    setProv(null);
    if (t?.tmdb_id) api.providers(t.id).then(setProv, () => setProv(null));
  }, [t?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && openTitle(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openTitle]);

  if (!t) return null;

  const save = async (patch: Partial<Title>) => {
    try {
      upsertTitle(await api.update(t.id, patch));
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const toggleSeason = (n: number) => {
    const set = new Set(t.seasons_done);
    set.has(n) ? set.delete(n) : set.add(n);
    save({ seasons_done: [...set] });
  };

  const regularSeasons = t.seasons.filter((s) => s.season_number > 0);
  const specials = t.seasons.filter((s) => s.season_number === 0);
  const inCols = t.collection_ids.map((id) => ({ id, path: collectionPath(collections, id) })).filter((c) => c.path);

  return (
    <div className="modal-backdrop" onClick={() => openTitle(null)}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={t.title} onClick={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={() => openTitle(null)} aria-label="Close">
          ✕
        </button>
        <div className="modal-head">
          <div className="modal-poster">
            <Poster path={t.poster_path} title={t.title} size="w500" />
          </div>
          <div className="modal-info">
            <h2>{t.title}</h2>
            {t.original_title && t.original_title !== t.title && <div className="muted">{t.original_title}</div>}
            <div className="chips">
              <span className="chip">{t.year ?? 'TBA'}</span>
              <span className="chip">{KIND_LABEL[t.kind]}</span>
              {t.runtime ? <span className="chip">{t.media_type === 'tv' ? `${t.runtime} min/ep` : `${t.runtime} min`}</span> : null}
              {t.tmdb_rating ? <span className="chip">TMDB {t.tmdb_rating.toFixed(1)}</span> : null}
            </div>
            <div className="chips">
              {t.genres.map((g) => (
                <span key={g} className="chip chip-soft">
                  {g}
                </span>
              ))}
            </div>
            <div className="muted small">
              {t.countries.map(countryName).join(', ')}
              {t.language ? ` · ${languageName(t.language)}` : ''}
              {t.networks.length ? ` · ${t.networks.slice(0, 3).join(', ')}` : ''}
            </div>
            <p className="overview">{t.overview || 'No overview available.'}</p>
            <WhereToWatch p={prov} />
          </div>
        </div>

        <div className="form-grid">
          <label>
            Status
            <div className="seg">
              {(Object.keys(STATUS_LABEL) as Status[]).map((s) => (
                <button key={s} className={t.status === s ? 'on' : ''} onClick={() => save({ status: t.status === s ? null : s })}>
                  {STATUS_LABEL[s]}
                </button>
              ))}
            </div>
          </label>
          <label>
            My rating
            <div className="rating-row">
              {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                <button key={n} className={t.rating != null && n <= t.rating ? 'star on' : 'star'} onClick={() => save({ rating: t.rating === n ? null : n })} aria-label={`${n} out of 10`}>
                  ★
                </button>
              ))}
              <span className="muted">{t.rating != null ? `${t.rating}/10` : 'not rated'}</span>
            </div>
          </label>
          <label>
            Date watched
            <input type="date" value={t.watched_date || ''} onChange={(e) => save({ watched_date: e.target.value || null })} />
          </label>
          <label>
            Type
            <select value={t.kind} onChange={(e) => save({ kind: e.target.value as Kind })}>
              {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </select>
          </label>
          <label className="span2">
            Notes
            <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== t.notes && save({ notes })} placeholder="Anything you want to remember…" />
          </label>
        </div>

        {t.media_type === 'tv' && (regularSeasons.length > 0 || specials.length > 0) && (
          <section>
            <h3>
              Seasons finished <span className="muted small">({t.seasons_done.filter((n) => n > 0).length}/{regularSeasons.length})</span>
            </h3>
            <div className="season-grid">
              {[...regularSeasons, ...specials].map((s) => (
                <label key={s.season_number} className={`season ${t.seasons_done.includes(s.season_number) ? 'on' : ''}`}>
                  <input type="checkbox" checked={t.seasons_done.includes(s.season_number)} onChange={() => toggleSeason(s.season_number)} />
                  <span>{s.season_number === 0 ? 'Specials' : `S${s.season_number}`}</span>
                  <span className="muted small">
                    {s.episode_count} ep{s.air_date ? ` · ${s.air_date.slice(0, 4)}` : ''}
                  </span>
                </label>
              ))}
            </div>
          </section>
        )}

        <section>
          <h3>Collections</h3>
          <div className="chips">
            {inCols.length === 0 && <span className="muted small">Not in any collection yet.</span>}
            {inCols.map((c) => (
              <span key={c.id} className="chip chip-removable">
                {c.path}
                <button
                  aria-label={`Remove from ${c.path}`}
                  onClick={async () => {
                    await api.removeFromCollection(c.id, t.id);
                    upsertTitle({ ...t, collection_ids: t.collection_ids.filter((x) => x !== c.id) });
                    reload();
                  }}
                >
                  ✕
                </button>
              </span>
            ))}
          </div>
          <div className="row">
            <select value={addCol} onChange={(e) => setAddCol(e.target.value)}>
              <option value="">Add to collection…</option>
              {collections
                .filter((c) => !t.collection_ids.includes(c.id))
                .map((c) => ({ id: c.id, path: collectionPath(collections, c.id) }))
                .sort((a, b) => a.path.localeCompare(b.path))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.path}
                  </option>
                ))}
            </select>
            <button
              className="btn"
              disabled={!addCol}
              onClick={async () => {
                const id = Number(addCol);
                await api.addToCollection(id, t.id);
                upsertTitle({ ...t, collection_ids: [...t.collection_ids, id] });
                setAddCol('');
                reload();
              }}
            >
              Add
            </button>
          </div>
        </section>

        <div className="modal-actions">
          {t.tmdb_id && (
            <a className="btn btn-ghost" href={`https://www.themoviedb.org/${t.media_type}/${t.tmdb_id}`} target="_blank" rel="noreferrer">
              View on TMDB
            </a>
          )}
          <button
            className="btn btn-ghost"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                upsertTitle(await api.refresh(t.id));
                toast('Details refreshed from TMDB');
              } catch (e) {
                toast((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            Refresh details
          </button>
          <button
            className="btn btn-danger"
            onClick={async () => {
              if (!confirm(`Remove "${t.title}" from your library and all collections?`)) return;
              await api.remove(t.id);
              dropTitle(t.id);
              openTitle(null);
              reload();
            }}
          >
            Remove
          </button>
        </div>
      </div>
    </div>
  );
}

function WhereToWatch({ p }: { p: Providers | null }) {
  if (!p) return null;
  const groups: [string, Providers['stream']][] = [
    ['Stream', p.stream],
    ['Free', p.free],
    ['Rent', p.rent],
    ['Buy', p.buy],
  ];
  const any = groups.some(([, l]) => l.length);
  return (
    <div className="wtw">
      <div className="wtw-head">
        📺 Where to watch in Japan
        {p.link && (
          <a href={p.link} target="_blank" rel="noreferrer" className="muted small">
            JustWatch ↗
          </a>
        )}
      </div>
      {!any && <div className="muted small">Not on any streaming service in Japan right now.</div>}
      {groups
        .filter(([, l]) => l.length)
        .map(([label, list]) => (
          <div key={label} className="wtw-row">
            <span className="wtw-label">{label}</span>
            {list.slice(0, 8).map((x) => (
              <span key={x.name} className="chip">
                {x.name}
              </span>
            ))}
          </div>
        ))}
    </div>
  );
}
