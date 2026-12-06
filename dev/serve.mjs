// Local stand-in for Vercel: serves the static site with clean URLs and runs
// api/*.js the way Vercel calls them (a Web Request in, a Response out).
// Settings come from .env.local (git-ignored); without them, /api/track
// accepts batches and drops them, and /api/insights answers 503.
//   npm run dev            → http://localhost:4321
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { join, extname, dirname, normalize } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 4321);
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.xml': 'application/xml', '.txt': 'text/plain' };

const envFile = join(ROOT, '.env.local');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split('\n')) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
process.env.VERCEL_ENV ||= 'development';

// The headers vercel.json sets, applied the same way here (its "source" patterns are simple).
const HEADERS = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8')).headers.map(h => ({
  re: new RegExp('^' + h.source.replace(/\(\.\*\)/g, '.*').replace(/\\\./g, '\\.') + '$'),
  headers: Object.fromEntries(h.headers.map(x => [x.key, x.value])),
}));
const headersFor = path => Object.assign({}, ...HEADERS.filter(h => h.re.test(path)).map(h => h.headers));

async function file(path) {
  const clean = normalize(decodeURIComponent(path)).replace(/^(\.\.[/\\])+/, '');
  const candidates = clean.endsWith('/') ? [join(clean, 'index.html')] : [clean, clean + '.html'];
  for (const c of candidates) {
    const full = join(ROOT, c);
    if (!full.startsWith(ROOT) || /[/\\](\.|db[/\\]|tests[/\\]|dev[/\\]|api[/\\]_lib)/.test(full.slice(ROOT.length))) continue;
    try { if ((await stat(full)).isFile()) return full; } catch {}
  }
  return null;
}

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  try {
    const api = /^\/api\/([a-z]+)$/.exec(url.pathname);
    if (api) {
      const mod = await import(pathToFileURL(join(ROOT, 'api', api[1] + '.js')).href + '?t=' + Date.now());
      const handler = mod[req.method];
      if (!handler) { res.writeHead(405).end(); return; }
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
      headers.set('x-forwarded-for', req.socket.remoteAddress || '');
      const request = new Request(url, { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined });
      const response = await handler(request);
      res.writeHead(response.status, { ...headersFor(url.pathname), ...Object.fromEntries(response.headers) });
      res.end(Buffer.from(await response.arrayBuffer()));
      console.log(req.method, url.pathname + url.search.slice(0, 40), response.status);
      return;
    }
    const full = await file(url.pathname);
    if (!full) {
      res.writeHead(404, { 'content-type': TYPES['.html'] }).end(await readFile(join(ROOT, '404.html')));
      return;
    }
    res.writeHead(200, { ...headersFor(url.pathname), 'content-type': TYPES[extname(full)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(await readFile(full));
  } catch (err) {
    console.error(err);
    res.writeHead(500).end(String(err.message));
  }
}).listen(PORT, '127.0.0.1', () => console.log(`Site on http://localhost:${PORT}  (database ${process.env.YV_DB_SECRET ? 'connected' : 'not connected: batches are dropped'})`));
