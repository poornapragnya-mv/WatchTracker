// Parses a pasted checklist like:
//   MARVEL
//   MCU movies
//   ☐ Iron Man (2008)
//   ☑ Loki season 1 (2021)
// into collections + items with matching hints.

const BOX = /^\s*(?:[-*]\s*)?(☐|☑|✅|✔|\[ \]|\[x\]|\[X\])\s*(.+?)\s*$/;
const HINT_WORDS = {
  series: { mediaHint: 'tv' },
  'tv series': { mediaHint: 'tv' },
  show: { mediaHint: 'tv' },
  special: { mediaHint: 'movie', kindHint: 'special' },
  'tv special': { mediaHint: 'movie', kindHint: 'special' },
  movie: { mediaHint: 'movie' },
  film: { mediaHint: 'movie' },
  animated: { animated: true },
  netflix: { mediaHint: 'tv', network: 'Netflix' },
  hbo: { mediaHint: 'tv', network: 'HBO' },
  'disney+': { mediaHint: 'tv' },
  'prime video': { mediaHint: 'tv' },
};

export function isHeading(line) {
  const t = line.trim();
  return t.length > 0 && t.length <= 40 && /[A-Z]/.test(t) && t === t.toUpperCase() && !BOX.test(t);
}

export function sectionHints(name) {
  const s = name.toLowerCase();
  const hints = { mediaHint: null, animated: null };
  if (/\banimat/.test(s)) hints.animated = true;
  if (/\b(series|tv|shows?)\b/.test(s)) hints.mediaHint = 'tv';
  else if (/\b(movies?|films?)\b/.test(s)) hints.mediaHint = 'movie';
  if (hints.animated === null && hints.mediaHint) hints.animated = false;
  return hints;
}

/** Parse the text of one checklist line (without the box). Returns one or more items. */
export function parseItem(text) {
  let name = text.trim();
  let year = null;
  let ranged = false;
  const paren = name.match(/\(([^()]*)\)\s*$/);
  if (paren) {
    const inside = paren[1];
    const y = inside.match(/(18|19|20)\d{2}/);
    if (y) {
      year = Number(y[0]);
      ranged = /\d{2}\s*[–—-]/.test(inside);
      name = name.slice(0, paren.index).trim();
    }
  }
  const explicit = {};
  // trailing ", series" / ", special" / ", Netflix" hints (can repeat)
  for (;;) {
    const m = name.match(/,\s*([^,]+)$/);
    if (!m) break;
    const word = m[1].trim().toLowerCase();
    if (!(word in HINT_WORDS)) break;
    Object.assign(explicit, HINT_WORDS[word]);
    name = name.slice(0, m.index).trim();
  }
  let season = null;
  const sm = name.match(/\s+season\s+(\d+)$/i);
  if (sm) {
    season = Number(sm[1]);
    name = name.slice(0, sm.index).trim();
    explicit.mediaHint = 'tv';
  }
  if (/\b(holiday )?special\b/i.test(name) && !explicit.kindHint) Object.assign(explicit, { kindHint: 'special' });
  const base = { name, year, season, isSeason: season != null, ranged, explicit };
  // "The Dark Knight Returns, Parts 1 and 2 (2012–13)" -> two movies
  const parts = name.match(/^(.*?)[,:]?\s+Parts?\s+(\d+)\s*(?:and|&|-|–)\s*(\d+)$/i);
  if (parts) {
    const [, stem, a, b] = parts;
    const range = paren?.[1].match(/(\d{4})\s*[–—-]\s*(\d{2,4})/);
    let endYear = year;
    if (range) endYear = range[2].length === 4 ? Number(range[2]) : Number(range[1].slice(0, 2) + range[2]);
    return [
      { ...base, name: `${stem}, Part ${a}`, explicit: { ...explicit, mediaHint: 'movie' }, ranged: false },
      { ...base, name: `${stem}, Part ${b}`, year: endYear || year, explicit: { ...explicit, mediaHint: 'movie' }, ranged: false },
    ];
  }
  return [base];
}

/**
 * Returns { groups: [{ path: ['MARVEL','MCU movies'], items: [{raw, checked, name, year, season, mediaHint, animated, kindHint}] }] }
 */
export function parseChecklist(text, defaultRoot = 'Checklist') {
  const groups = [];
  let root = null;
  let section = null;
  let current = null;
  const ensureGroup = () => {
    if (!current) {
      const path = [root || defaultRoot];
      if (section) path.push(section);
      current = { path, items: [], hints: section ? sectionHints(section) : { mediaHint: null, animated: null } };
      groups.push(current);
    }
    return current;
  };

  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const box = line.match(BOX);
    if (!box) {
      if (isHeading(line)) {
        root = titleCase(line);
        section = null;
      } else {
        section = line.replace(/:$/, '');
      }
      current = null;
      continue;
    }
    const checked = !/☐|\[ \]/.test(box[1]);
    const g = ensureGroup();
    for (const it of parseItem(box[2])) {
      const mediaHint = it.explicit.mediaHint || (it.ranged ? 'tv' : null) || g.hints.mediaHint;
      const animated = it.explicit.animated ?? (it.explicit.mediaHint && !g.hints.animated ? null : g.hints.animated);
      g.items.push({
        raw: line,
        checked,
        name: it.name,
        year: it.year,
        season: it.season,
        isSeason: it.isSeason,
        mediaHint,
        animated,
        kindHint: it.explicit.kindHint || null,
      });
    }
  }
  return { groups };
}

function titleCase(s) {
  // "MARVEL" -> "Marvel", but keep short acronyms like "DC" / "MCU"
  if (s.length <= 3) return s;
  return s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}
