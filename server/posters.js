// Poster cache: each image is downloaded from TMDB once, saved on the phone, and served locally.
import fs from 'node:fs';
import path from 'node:path';

const SIZES = new Set(['w185', 'w342', 'w500', 'w780']);
const FILE = /^[A-Za-z0-9_-]{1,64}\.(jpg|jpeg|png|webp)$/;

export function createPosters({ dir, imageBase = 'https://image.tmdb.org/t/p', fetchImpl = fetch }) {
  const inflight = new Map();

  function localPath(size, file) {
    return path.join(dir, size, file);
  }

  async function download(size, file) {
    const dest = localPath(size, file);
    if (fs.existsSync(dest)) return dest;
    const key = `${size}/${file}`;
    if (inflight.has(key)) return inflight.get(key);
    const p = (async () => {
      const res = await fetchImpl(`${imageBase}/${size}/${file}`, { signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`poster ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      const tmp = `${dest}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, buf);
      fs.renameSync(tmp, dest);
      return dest;
    })().finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
  }

  return {
    valid: (size, file) => SIZES.has(size) && FILE.test(file),
    async get(size, file) {
      return download(size, file);
    },
    /** Warm the cache in the background (grid size). */
    prefetch(posterPath) {
      if (!posterPath) return;
      const file = posterPath.replace(/^\//, '');
      if (FILE.test(file)) download('w342', file).catch(() => {});
    },
    stats() {
      let count = 0;
      let bytes = 0;
      if (!fs.existsSync(dir)) return { count, bytes };
      for (const size of fs.readdirSync(dir)) {
        const d = path.join(dir, size);
        if (!fs.statSync(d).isDirectory()) continue;
        for (const f of fs.readdirSync(d)) {
          count++;
          bytes += fs.statSync(path.join(d, f)).size;
        }
      }
      return { count, bytes };
    },
  };
}
