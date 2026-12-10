import { Poster } from './Poster';
import { KIND_LABEL, STATUS_LABEL, type Title } from '../types';
import { useStore } from '../store';

export function StatusBadge({ status }: { status: Title['status'] }) {
  if (!status) return null;
  return <span className={`badge badge-${status}`}>{STATUS_LABEL[status]}</span>;
}

export function TitleCard({ t }: { t: Title }) {
  const { openTitle } = useStore();
  const seasons = t.seasons.filter((s) => s.season_number > 0).length;
  return (
    <button className="card" onClick={() => openTitle(t.id)} title={t.title}>
      <div className="card-poster">
        <Poster path={t.poster_path} title={t.title} />
        <StatusBadge status={t.status} />
        {t.rating != null && <span className="rating-chip">★ {t.rating}</span>}
      </div>
      <div className="card-meta">
        <div className="card-title">{t.title}</div>
        <div className="card-sub">
          {t.year ?? 'TBA'} · {KIND_LABEL[t.kind]}
          {t.media_type === 'tv' && seasons > 0 && ` · ${t.seasons_done.filter((n) => n > 0).length}/${seasons} S`}
        </div>
      </div>
    </button>
  );
}
