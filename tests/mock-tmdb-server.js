// Manual-testing helper: serves the fake TMDB catalog over HTTP so the real app can run
// without a TMDB key.   node tests/mock-tmdb-server.js 4010
// then start the app with TMDB_BASE_URL=http://localhost:4010/3 TMDB_IMAGE_BASE=http://localhost:4010/img TMDB_API_KEY=x
import http from 'node:http';
import { fakeFetch } from './fake-tmdb.js';

const port = Number(process.argv[2]) || 4010;
const f = fakeFetch();
const colors = ['#e5484d', '#3e8ed0', '#30a46c', '#b08a2e', '#8e4ec6', '#d6409f'];

http
  .createServer(async (req, res) => {
    if (req.url.startsWith('/img/')) {
      // a tiny coloured poster
      const n = Number((req.url.match(/p(\d+)/) || [])[1] || 0);
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="342" height="513"><rect width="100%" height="100%" fill="${colors[n % colors.length]}"/><text x="50%" y="50%" fill="#fff" font-size="40" text-anchor="middle" font-family="sans-serif">#${n}</text></svg>`;
      res.writeHead(200, { 'content-type': 'image/svg+xml' });
      return res.end(svg);
    }
    const r = await f(`https://tmdb.test${req.url}`);
    res.writeHead(r.status, { 'content-type': 'application/json' });
    res.end(await r.text());
  })
  .listen(port, () => console.log(`mock TMDB on http://localhost:${port}`));
