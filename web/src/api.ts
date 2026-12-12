// Every call to the server goes through here. To sync to a hosted backend later,
// only the base URL (and maybe auth headers) would change.
import type { Collection, Issue, Job, SearchResult, Title } from './types';

const BASE = '';

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(BASE + url, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  return data as T;
}

export const api = {
  health: () => call<{ ok: boolean; tmdb: boolean }>('GET', '/api/health'),
  search: (q: string, page = 1) =>
    call<{ results: SearchResult[]; page: number; total_pages: number }>('GET', `/api/search?q=${encodeURIComponent(q)}&page=${page}`),
  titles: () => call<{ titles: Title[] }>('GET', '/api/titles').then((r) => r.titles),
  add: (media_type: string, tmdb_id: number, status?: string | null, collection_id?: number) =>
    call<{ title: Title; created: boolean }>('POST', '/api/titles', { media_type, tmdb_id, status, collection_id }),
  update: (id: number, patch: Partial<Title>) => call<{ title: Title }>('PATCH', `/api/titles/${id}`, patch).then((r) => r.title),
  remove: (id: number) => call('DELETE', `/api/titles/${id}`),
  refresh: (id: number) => call<{ title: Title }>('POST', `/api/titles/${id}/refresh`).then((r) => r.title),
  collections: () => call<{ collections: Collection[] }>('GET', '/api/collections').then((r) => r.collections),
  createCollection: (name: string, parent_id: number | null = null) =>
    call<{ collection: Collection }>('POST', '/api/collections', { name, parent_id }).then((r) => r.collection),
  renameCollection: (id: number, name: string) => call('PATCH', `/api/collections/${id}`, { name }),
  deleteCollection: (id: number) => call('DELETE', `/api/collections/${id}`),
  collectionItems: (id: number) => call<{ items: Title[] }>('GET', `/api/collections/${id}/items`).then((r) => r.items),
  addToCollection: (id: number, title_id: number) => call('POST', `/api/collections/${id}/items`, { title_id }),
  removeFromCollection: (id: number, title_id: number) => call('DELETE', `/api/collections/${id}/items/${title_id}`),
  stats: () => call<Stats>('GET', '/api/stats'),
  issues: () => call<{ issues: Issue[] }>('GET', '/api/issues').then((r) => r.issues),
  deleteIssue: (id: number) => call('DELETE', `/api/issues/${id}`),
  clearIssues: () => call('DELETE', '/api/issues'),
  importFile: (content: string, filename: string) =>
    call<{ job: Job; format: string; count: number }>('POST', '/api/import', { content, filename }),
  buildFranchises: () => call<{ job: Job }>('POST', '/api/franchises'),
  importChecklist: (body: { text?: string; starter?: boolean; root?: string }) => call<{ job: Job }>('POST', '/api/checklist', body),
  job: (id: string) => call<{ job: Job }>('GET', `/api/jobs/${id}`).then((r) => r.job),
  backups: () => call<BackupInfo>('GET', '/api/backups'),
  providers: (id: number) => call<Providers>('GET', `/api/titles/${id}/providers`),
  upcoming: () => call<{ items: Upcoming[] }>('GET', '/api/upcoming').then((r) => r.items),
  recommend: () => call<{ results: Rec[] }>('GET', '/api/recommend').then((r) => r.results),
  wrapped: (year?: number) => call<Wrapped>('GET', `/api/wrapped${year ? `?year=${year}` : ''}`),
  backupNow: () => call<{ file: string }>('POST', '/api/backups'),
};

export interface Provider {
  name: string;
  logo: string | null;
}
export interface Providers {
  region: string;
  link: string | null;
  stream: Provider[];
  free: Provider[];
  rent: Provider[];
  buy: Provider[];
}
export interface Upcoming {
  key: string;
  id: number;
  title: string;
  what: string;
  date: string;
  poster_path: string | null;
  kind: 'season' | 'movie';
  released: boolean;
}
export interface Rec {
  tmdb_id: number;
  media_type: 'movie' | 'tv';
  title: string;
  year: number | null;
  poster_path: string | null;
  overview: string;
  tmdb_rating: number | null;
  because: string[];
}
export interface Wrapped {
  year: number;
  years: number[];
  total: number;
  movies: number;
  series: number;
  anime: number;
  hours: number;
  genres: { key: string; n: number }[];
  countries: { key: string; n: number }[];
  months: number[];
  busiest: number;
  top: { id: number; title: string; year: number | null; rating: number; poster_path: string | null }[];
}

export async function waitForJob(id: string, onProgress: (j: Job) => void): Promise<Job> {
  for (;;) {
    const j = await api.job(id);
    onProgress(j);
    if (j.status !== 'running') return j;
    await new Promise((r) => setTimeout(r, 700));
  }
}

export const posterUrl = (path: string | null, size: 'w185' | 'w342' | 'w500' = 'w342') => (path ? `/img/${size}${path}` : null);

export interface Count {
  key: string | number;
  n: number;
}
export interface Stats {
  totals: {
    titles: number;
    tracked: number;
    watched: number;
    watching: number;
    plan: number;
    dropped: number;
    movies_watched: number;
    series_watched: number;
    seasons_watched: number;
    avg_rating: number | null;
    minutes_watched: number;
  };
  by_kind: Count[];
  by_genre: Count[];
  by_country: Count[];
  by_release_year: Count[];
  by_watched_year: Count[];
  collections: { id: number; name: string; total: number; watched: number; children: { id: number; name: string; total: number; watched: number }[] }[];
}
export interface BackupInfo {
  dir: string;
  backups: { file: string; bytes: number }[];
  last: string | null;
  posters: { count: number; bytes: number };
  db_bytes: number;
  addresses: string[];
}
