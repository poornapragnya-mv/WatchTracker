// Screenshot -> watchlist. The phone app uploads each new screenshot; we read its text with
// Tesseract OCR, pull out things that look like movie/series names, and add confident TMDB
// matches as "Plan to watch" in the "From screenshots" collection. The image is deleted
// right after OCR; only the recognised text is kept in data/snaps/log.jsonl.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { httpError } from './repo.js';
import { similarity, normalize } from './match.js';

export const SNAP_COLLECTION = 'From screenshots';

// Instagram / YouTube / TikTok UI text that is never a title.
const NOISE =
  /(^@)|https?:|www\.|\.com\b|\b(follow(ing|ers)?|likes?|comments?|share|reply|replies|views?|reels?|original audio|sponsored|see (more|translation)|suggested|add comment|send message|liked by|ago|subscribe|watch more|link in bio|save this|tag (a|your))\b|^\d+[\d.,]*\s*[km]?$/i;
const STOP = new Set(['the', 'a', 'an', 'and', 'of', 'to', 'in', 'on', 'for', 'is', 'it', 'this', 'that', 'you', 'my', 'me', 'i', 'we', 'with', 'be', 'so', 'if', 'at', 'or', 'are', 'was', 'his', 'her', 'its']);

/** Lines/hashtags/quotes from OCR text that might be titles. strong = came from a title-like pattern. */
export function extractCandidates(text) {
  const out = [];
  const add = (name, strong, year = null) => {
    name = String(name || '')
      .replace(/^[\s\-–—•*·>|:"'“”‘’]+|[\s\-–—•*·|:"'“”‘’.,!?]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (name.length < 2 || name.length > 60) return;
    const words = normalize(name).split(' ').filter(Boolean);
    if (!words.length || words.length > 9 || words.every((w) => STOP.has(w))) return;
    // A lone word in a caption ("Kimi", "Home", "Us") is far more often not a title: needs a title pattern.
    if (!strong && words.length === 1) return;
    out.push({ name, strong, year });
  };

  // "Movie: Talk to Me", "Film name - Barbarian", "Title: X", "Watch: X"
  for (const m of text.matchAll(/\b(?:movie|film|series|show|anime|title|watch|name)\s*(?:name|title)?\s*[:\-–—]\s*([^\n]{2,60})/gi)) add(m[1], true);
  // Quoted: "Hereditary", “Talk to Me”, 『...』
  for (const m of text.matchAll(/["“『「]([^"”』」\n]{2,60})["”』」]/g)) add(m[1], true);
  // Name (2022)
  for (const m of text.matchAll(/([A-Z0-9][^\n()]{1,58}?)\s*\((19|20)(\d{2})\)/g)) add(m[1], true, Number(m[2] + m[3]));
  // #TalkToMe -> Talk To Me (only CamelCase tags can be split reliably)
  for (const m of text.matchAll(/#([A-Za-z0-9]+)/g)) if (/[a-z][A-Z]/.test(m[1])) add(m[1].replace(/([a-z0-9])([A-Z])/g, '$1 $2'), false);
  // Every other short line, weakly.
  for (let line of text.split('\n')) {
    line = line.trim();
    if (!line || NOISE.test(line) || /^#/.test(line)) continue;
    const letters = line.replace(/[^A-Za-z]/g, '').length;
    if (letters < line.length * 0.5) continue; // mostly symbols / OCR garbage
    add(line, false);
  }
  const seen = new Set();
  return out
    .filter((c) => {
      const k = normalize(c.name);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => Number(b.strong) - Number(a.strong))
    .slice(0, 20);
}

function ocr(file) {
  return new Promise((resolve, reject) =>
    execFile('tesseract', [file, 'stdout', '-l', 'eng', '--psm', '3'], { timeout: 60000, maxBuffer: 4 << 20 }, (err, stdout) => {
      if (err) return reject(err.code === 'ENOENT' ? httpError(503, 'Tesseract OCR is not installed on the server.') : err);
      resolve(stdout);
    }),
  );
}

/** Pick a TMDB match only when it is near-exact and well known, so random UI text can't sneak in. */
async function matchName(tmdb, c) {
  const data = await tmdb.searchMulti(c.name);
  let best = null;
  for (const r of data.results.slice(0, 8)) {
    const sim = Math.max(similarity(c.name, r.title), similarity(c.name, r.original_title || ''));
    const oneWord = normalize(c.name).split(' ').length === 1;
    const minVotes = c.strong ? 15 : oneWord ? 1500 : 250;
    if (sim < (c.strong ? 0.85 : 0.95) || (r.vote_count || 0) < minVotes) continue;
    if (c.year && r.year && Math.abs(r.year - c.year) > 1) continue;
    if (!best || r.vote_count > best.vote_count) best = r;
  }
  return best;
}

export function createSnaps({ repo, tmdb, library, dataDir }) {
  const dir = path.join(dataDir, 'snaps');
  const logFile = path.join(dir, 'log.jsonl');
  let queue = Promise.resolve();

  async function process(base64) {
    fs.mkdirSync(dir, { recursive: true });
    const buf = Buffer.from(String(base64 || ''), 'base64');
    if (buf.length < 100) throw httpError(400, 'No image');
    const file = path.join(dir, `snap-${Date.now()}.img`);
    fs.writeFileSync(file, buf);
    let text = '';
    try {
      text = await ocr(file);
    } finally {
      fs.rm(file, () => {});
    }
    const candidates = extractCandidates(text);
    const added = [];
    const known = [];
    const col = repo.ensureCollectionPath(SNAP_COLLECTION);
    for (const c of candidates) {
      let m = null;
      try {
        m = await matchName(tmdb, c);
      } catch {
        continue;
      }
      if (!m) continue;
      const { title, created } = await library.ensureTitle(m.media_type, m.tmdb_id);
      if (!title.status) repo.updateUser(title.id, { status: 'plan' });
      repo.addToCollection(col.id, title.id);
      (created || !title.status ? added : known).push({ id: title.id, title: title.title, year: title.year, status: title.status || 'plan' });
      if (added.length + known.length >= 5) break;
    }
    const entry = { at: new Date().toISOString(), text: text.slice(0, 600), candidates: candidates.map((c) => c.name), added, known };
    fs.appendFileSync(logFile, JSON.stringify(entry) + '\n');
    return entry;
  }

  return {
    // One OCR at a time: the server is a phone.
    submit(base64) {
      const run = queue.then(() => process(base64));
      queue = run.catch(() => {});
      return run;
    },
    recent(n = 30) {
      if (!fs.existsSync(logFile)) return [];
      return fs.readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).slice(-n).reverse().map((l) => JSON.parse(l));
    },
  };
}
