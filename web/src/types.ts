export type Status = 'watched' | 'watching' | 'plan' | 'dropped';
export type Kind = 'movie' | 'series' | 'animated_movie' | 'animated_series' | 'special';
export type MediaType = 'movie' | 'tv';

export interface Season {
  season_number: number;
  name: string;
  episode_count: number;
  air_date: string | null;
}

export interface Title {
  id: number;
  tmdb_id: number | null;
  media_type: MediaType;
  kind: Kind;
  title: string;
  original_title: string | null;
  year: number | null;
  release_date: string | null;
  overview: string;
  poster_path: string | null;
  backdrop_path: string | null;
  genres: string[];
  countries: string[];
  language: string | null;
  networks: string[];
  seasons: Season[];
  runtime: number | null;
  imdb_id: string | null;
  tmdb_rating: number | null;
  status: Status | null;
  watched_date: string | null;
  rating: number | null;
  notes: string;
  seasons_done: number[];
  collection_ids: number[];
  created_at: string;
  updated_at: string;
}

export interface SearchResult {
  tmdb_id: number;
  media_type: MediaType;
  title: string;
  year: number | null;
  overview: string;
  poster_path: string | null;
  animated: boolean;
  library_id: number | null;
  status: Status | null;
}

export interface Collection {
  id: number;
  name: string;
  parent_id: number | null;
  position: number;
  total: number;
  watched: number;
  progress: { total: number; watched: number };
}

export interface Job {
  id: string;
  type: string;
  status: 'running' | 'done' | 'error';
  done: number;
  total: number;
  error: string | null;
  result: Record<string, unknown> | null;
}

export interface Issue {
  id: number;
  source: string;
  raw: string;
  reason: string;
  collection_id: number | null;
  collection_name: string | null;
}

export const STATUS_LABEL: Record<Status, string> = {
  watched: 'Watched',
  watching: 'Watching',
  plan: 'Plan to watch',
  dropped: 'Dropped',
};

export const KIND_LABEL: Record<Kind, string> = {
  movie: 'Movie',
  series: 'Series',
  animated_movie: 'Animated movie',
  animated_series: 'Animated series',
  special: 'Special',
};
