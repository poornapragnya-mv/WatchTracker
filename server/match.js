// Matching a free-text title (+ optional year/type hints) to the best TMDB result.

export function normalize(s) {
  return String(s || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
    // "Fantastic Four" vs TMDB's "Fantastic 4"
    .replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/g, (w) => NUMBERS[w]);
}

const NUMBERS = { one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10' };

// Drop studio prefixes and "the": "Marvel's Avengers Assemble" vs "Avengers Assemble".
const stripThe = (s) => s.replace(/^(marvels|marvel studios|dcs) /, '').replace(/^the /, '');

export function similarity(a, b) {
  const x = normalize(a);
  const y = normalize(b);
  if (!x || !y) return 0;
  if (x === y || stripThe(x) === stripThe(y)) return 1;
  const [sx, sy] = [stripThe(x), stripThe(y)];
  // "Shang-Chi" vs "Shang-Chi and the Legend of the Ten Rings", "X2 X-Men United" vs "X2"
  if (sy.startsWith(sx + ' ') || sx.startsWith(sy + ' ')) {
    const shorter = Math.min(sx.length, sy.length);
    return shorter >= 4 ? 0.85 : 0.6;
  }
  // "The Dark Knight Returns, Part 1" vs "Batman: The Dark Knight Returns, Part 1"
  if ((sy.endsWith(' ' + sx) && sx.length >= 8) || (sx.endsWith(' ' + sy) && sy.length >= 8)) return 0.85;
  const tx = new Set(sx.split(' '));
  const ty = new Set(sy.split(' '));
  let inter = 0;
  for (const t of tx) if (ty.has(t)) inter++;
  return (inter / (tx.size + ty.size - inter)) * 0.8;
}

/**
 * item: { name, year, mediaHint: 'movie'|'tv'|null, animated: true|false|null, isSeason, yearIsStart }
 * cand: searchResult() shape from tmdb.js
 */
export function scoreCandidate(item, cand) {
  const sim = Math.max(similarity(item.name, cand.title), similarity(item.name, cand.original_title) - 0.05);
  let score = sim * 2;
  let yearScore = 0;
  if (item.year && !item.isSeason) {
    if (!cand.year) yearScore = item.year >= new Date().getFullYear() ? 0.3 : -0.3;
    else {
      const diff = Math.abs(cand.year - item.year);
      yearScore = diff === 0 ? 1 : diff === 1 ? 0.6 : diff === 2 ? 0.1 : -0.8;
    }
  }
  score += yearScore;
  if (item.mediaHint) score += item.mediaHint === cand.media_type ? 0.6 : -0.6;
  if (item.animated === true) score += cand.animated ? 0.4 : -0.4;
  if (item.animated === false && cand.animated) score -= 0.3;
  score += Math.min(Math.log10((cand.vote_count || 0) + 1) * 0.05, 0.2);
  return { score, sim, yearScore };
}

export function pickBest(item, candidates) {
  const seen = new Set();
  const scored = [];
  for (const c of candidates) {
    const k = `${c.media_type}:${c.tmdb_id}`;
    if (seen.has(k)) continue;
    seen.add(k);
    scored.push({ cand: c, ...scoreCandidate(item, c) });
  }
  scored.sort((a, b) => b.score - a.score);
  const best = scored[0];
  if (!best || best.sim < 0.55 || best.score < 1.5) return { match: null, alternatives: scored.slice(0, 3) };
  const confident = best.sim >= 0.84 && (item.isSeason || !item.year || best.yearScore >= 0.6);
  return { match: best.cand, confident, score: best.score, alternatives: scored.slice(1, 3) };
}

/** Look up an item on TMDB, trying the hinted type first and falling back to the other one. */
export async function lookup(tmdb, item) {
  const types = item.mediaHint ? [item.mediaHint, item.mediaHint === 'movie' ? 'tv' : 'movie'] : ['movie', 'tv'];
  let candidates = [];
  for (const [i, type] of types.entries()) {
    if (item.year && !item.isSeason) candidates.push(...(await tmdb.search(type, item.name, item.year)));
    candidates.push(...(await tmdb.search(type, item.name)));
    // Only fall back to the other type when the hinted one found nothing usable.
    if (i === 0 && item.mediaHint) {
      const r = pickBest(item, candidates);
      if (r.match && r.confident) return r;
    }
  }
  return pickBest(item, candidates);
}
