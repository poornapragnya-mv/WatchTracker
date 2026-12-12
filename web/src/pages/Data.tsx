import { useEffect, useState } from 'react';
import { api, waitForJob, type BackupInfo } from '../api';
import { useStore } from '../store';
import type { Issue, Job } from '../types';

const fmtBytes = (n: number) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);

function JobStatus({ job, label }: { job: Job | null; label: string }) {
  if (!job) return null;
  if (job.status === 'running')
    return (
      <div className="notice">
        {label}… {job.total ? `${job.done} / ${job.total}` : 'starting'}
        <div className="progress">
          <div className="progress-bar" style={{ width: `${job.total ? (job.done / job.total) * 100 : 3}%` }} />
        </div>
      </div>
    );
  if (job.status === 'error') return <div className="notice error">Failed: {job.error}</div>;
  const r = job.result as Record<string, unknown>;
  const unmatched = (r.unmatched as string[]) || [];
  const uncertain = (r.uncertain as string[]) || [];
  return (
    <div className="notice ok">
      Done.{' '}
      {'linked' in r
        ? `${r.added} new titles, ${r.linked} placed in collections, ${r.watched} marked watched.`
        : `${r.added} added, ${r.updated} updated, ${r.unchanged} already there.`}{' '}
      {unmatched.length > 0 && `${unmatched.length} not matched.`} {uncertain.length > 0 && `${uncertain.length} to double-check.`}
      {(unmatched.length > 0 || uncertain.length > 0) && ' See "Needs fixing" below.'}
    </div>
  );
}

export function Data({ go }: { go: (h: string) => void }) {
  const { reload, tmdbReady, toast } = useStore();
  const [job, setJob] = useState<Job | null>(null);
  const [jobLabel, setJobLabel] = useState('');
  const [text, setText] = useState('');
  const [root, setRoot] = useState('');
  const [issues, setIssues] = useState<Issue[]>([]);
  const [backup, setBackup] = useState<BackupInfo | null>(null);

  const loadSide = () => {
    api.issues().then(setIssues).catch(() => {});
    api.backups().then(setBackup).catch(() => {});
  };
  useEffect(loadSide, []);

  const run = async (label: string, start: () => Promise<{ job: Job }>) => {
    try {
      setJobLabel(label);
      const { job: j } = await start();
      setJob(j);
      await waitForJob(j.id, setJob);
    } catch (e) {
      toast((e as Error).message);
      setJob(null);
    } finally {
      reload();
      loadSide();
    }
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    const content = await file.text();
    run(`Importing ${file.name}`, async () => {
      const r = await api.importFile(content, file.name);
      toast(`Detected: ${r.format} (${r.count} rows)`);
      return r;
    });
  };

  const busy = job?.status === 'running';

  return (
    <div className="data-page">
      <JobStatus job={job} label={jobLabel} />

      <section className="panel">
        <h3>Back up</h3>
        <p className="muted small">Your library lives in one database file on the server phone. Download a copy now and then and keep it somewhere safe.</p>
        <div className="row wrap">
          <a className="btn btn-accent" href="/api/export.json" download>
            Export JSON (full backup)
          </a>
          <a className="btn" href="/api/export.csv" download>
            Export CSV (spreadsheets)
          </a>
          <a className="btn" href="/api/export.db" download>
            Download database file
          </a>
        </div>
        {backup && (
          <div className="small muted backup-info">
            <div>
              Automatic daily backups: <b>{backup.backups.length}</b> kept in <code>{backup.dir}</code>
              {backup.last ? ` (last: ${backup.last})` : ''}.{' '}
              <button
                className="link"
                onClick={async () => {
                  const r = await api.backupNow();
                  toast(`Saved ${r.file}`);
                  loadSide();
                }}
              >
                Back up now
              </button>
            </div>
            <div>
              Database {fmtBytes(backup.db_bytes)} · {backup.posters.count} cached posters ({fmtBytes(backup.posters.bytes)})
            </div>
            {backup.addresses.length > 0 && <div>Open from other devices: {backup.addresses.join('  ·  ')}</div>}
          </div>
        )}
      </section>

      <section className="panel">
        <h3>Import</h3>
        <p className="muted small">
          Accepts this app's JSON/CSV backups, Letterboxd (ratings.csv, watched.csv, diary.csv, watchlist.csv), IMDb (ratings or watchlist CSV), Trakt
          exports, or any CSV with a "title" column. Imports merge: nothing is deleted and duplicates are skipped.
        </p>
        <label className={`btn ${busy ? 'disabled' : ''}`}>
          Choose a file…
          <input type="file" accept=".json,.csv,text/csv,application/json" hidden disabled={busy} onChange={(e) => (onFile(e.target.files?.[0]), (e.target.value = ''))} />
        </label>
      </section>

      <section className="panel">
        <h3>Marvel &amp; DC starter list</h3>
        <p className="muted small">Creates the "Marvel" and "DC" collections with their sections, fetches posters and details from TMDB, and ticks the ones you've seen. Safe to run again: nothing duplicates.</p>
        <button className="btn btn-accent" disabled={busy || tmdbReady === false} onClick={() => run('Importing starter list', () => api.importChecklist({ starter: true }))}>
          Import starter list
        </button>
        {tmdbReady === false && <div className="notice error small">Add your TMDB key first (see README).</div>}
      </section>

      <section className="panel">
        <h3>Franchise collections</h3>
        <p className="muted small">
          Finds every movie series you've watched something from (Harry Potter, The Conjuring, ...) and makes a collection with all its movies in release
          order, under "Franchises". Run it again after imports to pick up new ones.
        </p>
        <button className="btn btn-accent" disabled={busy || tmdbReady === false} onClick={() => run('Building franchise collections', () => api.buildFranchises())}>
          Build franchise collections
        </button>
      </section>

      <section className="panel">
        <h3>Paste your own checklist</h3>
        <p className="muted small">
          Same format as the starter list: an ALL-CAPS line starts a collection (e.g. HORROR), a normal line starts a section, and each title is a line
          starting with ☐ (not watched) or ☑ (watched), like <code>☑ The Conjuring (2013)</code>.
        </p>
        <input placeholder="Collection name if your list has no ALL-CAPS heading" value={root} onChange={(e) => setRoot(e.target.value)} />
        <textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder={'HORROR\nConjuring universe\n☑ The Conjuring (2013)\n☐ Annabelle (2014)'} />
        <button className="btn" disabled={busy || !text.trim()} onClick={() => run('Importing checklist', () => api.importChecklist({ text, root: root.trim() || undefined }))}>
          Import checklist
        </button>
      </section>

      <section className="panel">
        <div className="row between">
          <h3>Needs fixing ({issues.length})</h3>
          {issues.length > 0 && (
            <button
              className="btn btn-ghost btn-small"
              onClick={async () => {
                if (!confirm('Clear the whole list?')) return;
                await api.clearIssues();
                loadSide();
              }}
            >
              Clear all
            </button>
          )}
        </div>
        {issues.length === 0 ? (
          <div className="muted small">Nothing to fix. 🎉</div>
        ) : (
          <>
            <p className="muted small">
              Search the title yourself and add it (open it after adding to put it in the right collection), then dismiss the line. "Double-check" lines were
              matched; open the title to make sure it's the right one.
            </p>
            <ul className="issues">
              {issues.map((i) => (
                <li key={i.id}>
                  <div>
                    <div>{i.raw}</div>
                    <div className="muted small">
                      {i.reason}
                      {i.collection_name ? ` · ${i.collection_name}` : ''} · {i.source}
                    </div>
                  </div>
                  <div className="row">
                    <button
                      className="btn btn-small"
                      onClick={() => {
                        const q = i.raw.replace(/^[☐☑]\s*/, '').replace(/\s*->.*$/, '').replace(/\s*\(.*$/, '');
                        sessionStorage.setItem('wt.search', q);
                        go('#/search');
                      }}
                    >
                      Search
                    </button>
                    <button
                      className="btn btn-ghost btn-small"
                      onClick={async () => {
                        await api.deleteIssue(i.id);
                        loadSide();
                      }}
                    >
                      Dismiss
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}
