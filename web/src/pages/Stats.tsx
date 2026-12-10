import { useEffect, useState } from 'react';
import { api, type Count, type Stats as StatsData } from '../api';
import { countryName, useStore } from '../store';
import { KIND_LABEL, type Kind } from '../types';

function Bars({ data, label = (k) => String(k), limit = 12 }: { data: Count[]; label?: (k: string | number) => string; limit?: number }) {
  const rows = data.slice(0, limit);
  const max = Math.max(1, ...rows.map((r) => r.n));
  if (!rows.length) return <div className="muted small">Nothing watched yet.</div>;
  return (
    <div className="bars">
      {rows.map((r) => (
        <div key={String(r.key)} className="bar-row">
          <span className="bar-label">{label(r.key)}</span>
          <span className="bar-track">
            <span className="bar-fill" style={{ width: `${(r.n / max) * 100}%` }} />
          </span>
          <span className="bar-n">{r.n}</span>
        </div>
      ))}
    </div>
  );
}

function YearColumns({ data: raw }: { data: Count[] }) {
  if (!raw.length) return <div className="muted small">Nothing yet.</div>;
  // fill gaps so the x-axis is a real timeline
  const byYear = new Map(raw.map((d) => [Number(d.key), d.n]));
  const first = Number(raw[0].key);
  const last = Number(raw[raw.length - 1].key);
  const data: Count[] = [];
  for (let y = first; y <= last; y++) data.push({ key: y, n: byYear.get(y) || 0 });
  const max = Math.max(...data.map((d) => d.n));
  return (
    <div className="columns" role="img" aria-label="Watched titles by release year">
      {data.map((d) => (
        <div key={String(d.key)} className="column" title={`${d.key}: ${d.n}`}>
          <span className="column-fill" style={{ height: `${(d.n / max) * 100}%` }} />
        </div>
      ))}
      <div className="columns-axis">
        <span>{data[0].key}</span>
        <span>{data[data.length - 1].key}</span>
      </div>
    </div>
  );
}

export function Stats() {
  const { titles } = useStore();
  const [s, setS] = useState<StatsData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    api.stats().then(setS).catch((e) => setErr(e.message));
  }, [titles]);
  if (err) return <div className="empty error">{err}</div>;
  if (!s) return <div className="empty">Loading…</div>;
  const t = s.totals;
  const hours = Math.round(t.minutes_watched / 60);
  return (
    <div className="stats">
      <div className="tiles">
        <div className="tile">
          <b>{t.watched}</b>
          <span>watched</span>
        </div>
        <div className="tile">
          <b>{t.movies_watched}</b>
          <span>movies</span>
        </div>
        <div className="tile">
          <b>{t.series_watched}</b>
          <span>series</span>
        </div>
        <div className="tile">
          <b>{t.seasons_watched}</b>
          <span>seasons</span>
        </div>
        <div className="tile">
          <b>{t.watching}</b>
          <span>watching</span>
        </div>
        <div className="tile">
          <b>{t.plan}</b>
          <span>plan to watch</span>
        </div>
        <div className="tile">
          <b>{t.avg_rating ?? '–'}</b>
          <span>avg rating</span>
        </div>
        <div className="tile">
          <b>{hours}</b>
          <span>hours of movies</span>
        </div>
      </div>

      <section className="panel">
        <h3>Collection progress</h3>
        {s.collections.length === 0 && <div className="muted small">No collections yet.</div>}
        {s.collections.map((c) => (
          <div key={c.id} className="col-progress">
            <div className="row between">
              <b>{c.name}</b>
              <span>
                {c.watched} / {c.total}
              </span>
            </div>
            <div className="progress big">
              <div className="progress-bar" style={{ width: `${c.total ? (c.watched / c.total) * 100 : 0}%` }} />
            </div>
            <div className="mini-grid">
              {c.children.map((k) => (
                <div key={k.id} className="row between small">
                  <span>{k.name}</span>
                  <span className="muted">
                    {k.watched}/{k.total}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </section>

      <div className="panels">
        <section className="panel">
          <h3>By type</h3>
          <Bars data={s.by_kind} label={(k) => KIND_LABEL[k as Kind] || String(k)} />
        </section>
        <section className="panel">
          <h3>By genre</h3>
          <Bars data={s.by_genre} />
        </section>
        <section className="panel">
          <h3>By country</h3>
          <Bars data={s.by_country} label={(k) => countryName(String(k))} />
        </section>
        <section className="panel">
          <h3>By year watched</h3>
          <Bars data={s.by_watched_year} limit={20} />
        </section>
        <section className="panel span2">
          <h3>By release year</h3>
          <YearColumns data={s.by_release_year} />
        </section>
      </div>
    </div>
  );
}
