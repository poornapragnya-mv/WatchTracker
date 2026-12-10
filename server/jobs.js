// Long imports run in the background; the page polls /api/jobs/:id for progress.
let nextId = 1;
const jobs = new Map();

export function startJob(type, fn) {
  for (const j of jobs.values()) {
    if (j.status === 'running') {
      const e = new Error('Another import is still running. Wait for it to finish.');
      e.status = 409;
      throw e;
    }
  }
  const job = { id: String(nextId++), type, status: 'running', done: 0, total: 0, result: null, error: null, started_at: new Date().toISOString() };
  jobs.set(job.id, job);
  Promise.resolve()
    .then(() => fn((done, total) => Object.assign(job, { done, total })))
    .then((result) => Object.assign(job, { status: 'done', result }))
    .catch((e) => Object.assign(job, { status: 'error', error: e.message || String(e) }));
  // keep memory small
  if (jobs.size > 20) jobs.delete(jobs.keys().next().value);
  return job;
}

export const getJob = (id) => jobs.get(String(id)) || null;
