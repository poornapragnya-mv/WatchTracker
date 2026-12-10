// SQLite storage using Node's built-in driver (no native modules to compile on the phone).
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const MIGRATIONS = [
  // v1: initial schema
  `
  CREATE TABLE titles (
    id INTEGER PRIMARY KEY,
    tmdb_id INTEGER,
    media_type TEXT NOT NULL CHECK (media_type IN ('movie','tv')),
    kind TEXT NOT NULL DEFAULT 'movie',
    title TEXT NOT NULL,
    original_title TEXT,
    year INTEGER,
    release_date TEXT,
    overview TEXT DEFAULT '',
    poster_path TEXT,
    backdrop_path TEXT,
    genres TEXT NOT NULL DEFAULT '[]',
    countries TEXT NOT NULL DEFAULT '[]',
    language TEXT,
    networks TEXT NOT NULL DEFAULT '[]',
    seasons TEXT NOT NULL DEFAULT '[]',
    runtime INTEGER,
    imdb_id TEXT,
    tmdb_rating REAL,
    details_fetched_at TEXT,
    status TEXT CHECK (status IN ('watched','watching','plan','dropped')),
    watched_date TEXT,
    rating REAL,
    notes TEXT NOT NULL DEFAULT '',
    seasons_done TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
  );
  CREATE UNIQUE INDEX ux_titles_tmdb ON titles(media_type, tmdb_id) WHERE tmdb_id IS NOT NULL;
  CREATE INDEX ix_titles_imdb ON titles(imdb_id);

  CREATE TABLE collections (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    parent_id INTEGER REFERENCES collections(id) ON DELETE CASCADE,
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
  );

  CREATE TABLE collection_items (
    collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
    title_id INTEGER NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
    position INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (collection_id, title_id)
  );
  CREATE INDEX ix_ci_title ON collection_items(title_id);

  CREATE TABLE import_issues (
    id INTEGER PRIMARY KEY,
    source TEXT NOT NULL,
    raw TEXT NOT NULL,
    reason TEXT NOT NULL,
    collection_id INTEGER REFERENCES collections(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
  );

  CREATE TABLE tmdb_cache (
    key TEXT PRIMARY KEY,
    json TEXT NOT NULL,
    fetched_at INTEGER NOT NULL
  );

  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
  `,
];

export function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  const version = db.prepare('PRAGMA user_version').get().user_version;
  for (let v = version; v < MIGRATIONS.length; v++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
  return db;
}

export function tx(db, fn) {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
