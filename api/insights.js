// What the owner's dashboard (/insights) reads. Every request carries the
// dashboard key (YV_ADMIN_KEY) in the x-insights-key header; a wrong key
// waits a moment and gets 401, so guessing is slow.
import { createHash, timingSafeEqual } from 'node:crypto';
import { configured, rpc } from './_lib/db.js';

const DAY = 86_400_000;
const FILTERS = new Set(['all', 'leads', 'returning', 'live', 'mobile', 'desktop']);
const DEVICES = new Set(['', 'mobile', 'tablet', 'desktop']);

// Both sides hashed first: equal length always, so the compare is constant time for any input.
const digest = v => createHash('sha256').update(String(v)).digest();
function keyOk(given) {
  const want = process.env.YV_ADMIN_KEY || '';
  if (!want || typeof given !== 'string' || !given) return false;
  return timingSafeEqual(digest(given), digest(want));
}

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' },
});

/** A window from the query: from/to as ISO dates; at most a year, never in the future. */
function windowOf(q) {
  const now = Date.now();
  const to = Math.min(now + 60_000, Date.parse(q.get('to') || '') || now + 60_000);
  let from = Date.parse(q.get('from') || '') || to - 7 * DAY;
  if (from >= to) from = to - DAY;
  if (to - from > 366 * DAY) from = to - 366 * DAY;
  return { p_from: new Date(from).toISOString(), p_to: new Date(to).toISOString() };
}

export async function GET(request) {
  if (!keyOk(request.headers.get('x-insights-key'))) {
    await new Promise(r => setTimeout(r, 600));
    return json(401, { error: 'The dashboard key is not right.' });
  }
  if (!configured()) return json(503, { error: 'The database is not connected on this deployment (YV_DB_* settings are missing).' });
  const q = new URL(request.url).searchParams;
  const view = q.get('view') || 'report';
  try {
    switch (view) {
      case 'report':
        return json(200, await rpc('yv_report', windowOf(q), { timeoutMs: 20000 }));
      case 'visits': {
        const filter = FILTERS.has(q.get('filter')) ? q.get('filter') : 'all';
        const limit = Math.min(200, Math.max(1, Number(q.get('limit')) || 50));
        const offset = Math.max(0, Number(q.get('offset')) || 0);
        return json(200, await rpc('yv_visits', { ...windowOf(q), p_filter: filter, p_limit: limit, p_offset: offset }));
      }
      case 'visit': {
        const id = q.get('id') || '';
        if (!/^[A-Za-z0-9_-]{12,40}$/.test(id)) return json(400, { error: 'No such visit.' });
        const r = await rpc('yv_visit', { p_id: id });
        return r ? json(200, r) : json(404, { error: 'This visit is gone (visits are kept for 90 days).' });
      }
      case 'taps': {
        const path = (q.get('path') || '/').slice(0, 300);
        const device = DEVICES.has(q.get('device') || '') ? q.get('device') || '' : '';
        return json(200, await rpc('yv_taps', { ...windowOf(q), p_path: path, p_device: device }));
      }
      case 'live':
        return json(200, await rpc('yv_live', {}));
      case 'ping':
        return json(200, { ok: true });
      default:
        return json(400, { error: 'Unknown view.' });
    }
  } catch (err) {
    console.error('insights:', view, err.message);
    return json(502, { error: 'The database did not answer. Try again in a moment.' });
  }
}
