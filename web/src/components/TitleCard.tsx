import { Poster } from './Poster';
import { KIND_LABEL, STATUS_LABEL, type Title } from '../types';
import { useStore } from '../store';

export function StatusBadge({ status }: { status: Title['status'] }) {
  if (!status) return null;
  return <span className={`badge badge-${status}`}>{STATUS_LABEL[status]}</span>;
}

/** "All 3 seasons", "2 of 4 seasons", "Season 1 of 3": how far into a series you are. */
export function seasonProgress(t: Title): { text: string; done: number; total: number } | null {
  if (t.media_type !== 'tv') return null;
  const total = t.seasons.filter((s) => s.season_number > 0).length;
  if (!total) return null;
  const done = t.seasons_done.filter((n) => n > 0).length;
  const plural = total === 1 ? 'season' : 'seasons';
  if (t.status === 'watched' && (done === 0 || done >= total)) return { text: total === 1 ? 'Complete' : `All ${total} seasons`, done: total, total };
  if (done >= total) return { text: `All ${total} ${plural}`, done, total };
  if (done > 0) return { text: done === 1 ? `Season 1 of ${total}` : `${done} of ${total} seasons`, done, total };
  return { text: `${total} ${plural}`, done: 0, total };
}

export function TitleCard({ t }: { t: Title }) {
  const { openTitle } = useStore();
  const sp = seasonProgress(t);
  const showBar = sp && t.status && t.status !== 'plan';
  return (
    <button className="card" onClick={() => openTitle(t.id)} title={t.title}>
      <div className="card-poster">
        <Poster path={t.poster_path} title={t.title} />
        <StatusBadge status={t.status} />
        {t.rating != null && <span className="rating-chip">★ {t.rating}</span>}
        {showBar && (
          <span className={`season-bar ${sp.done >= sp.total ? 'full' : ''}`} aria-hidden="true">
            <span style={{ width: `${(sp.done / sp.total) * 100}%` }} />
          </span>
        )}
      </div>
      <div className="card-meta">
        <div className="card-title">{t.title}</div>
        <div className="card-sub">
          {t.year ?? 'TBA'} · {KIND_LABEL[t.kind]}
        </div>
        {sp && <div className={`card-seasons ${sp.done >= sp.total ? 'full' : ''}`}>{sp.text}</div>}
      </div>
    </button>
  );
}
