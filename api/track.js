// Where the visitor recorder (track.js) sends its batches. Anyone may post
// (a visitor has no account), so the body is small, checked field by field,
// and counted per address. The address itself, the city and whether it is a
// robot are added here, from the request, never trusted from the browser.
import { configured, rpc } from './_lib/db.js';
import { BODY_MAX, clientIp, geoOf, isBotUa, parseBatch } from './_lib/validate.js';

// Per-instance rate limit: 240 batches a minute per address is far more than
// one person browsing sends (a batch every 4 seconds at most).
const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const h = hits.get(ip);
  if (!h || now - h.start > 60_000) {
    hits.set(ip, { start: now, n: 1 });
    if (hits.size > 5000) for (const [k, v] of hits) if (now - v.start > 60_000) hits.delete(k);
    return false;
  }
  return ++h.n > 240;
}

const empty = status => new Response(null, { status, headers: { 'cache-control': 'no-store' } });

export async function POST(request) {
  const length = Number(request.headers.get('content-length') || 0);
  if (length > BODY_MAX) return empty(413);
  const ip = clientIp(request.headers);
  if (limited(ip || 'unknown')) return empty(429);
  let raw;
  try { raw = await request.text(); } catch { return empty(400); }
  if (raw.length > BODY_MAX) return empty(413);
  let json;
  try { json = JSON.parse(raw); } catch { return empty(400); }
  const batch = parseBatch(json);
  if (!batch) return empty(422);
  if (!configured()) return empty(204);

  // Visits to a preview deployment are marked, so they are easy to tell apart and remove.
  const env = process.env.VERCEL_ENV || 'development';
  if (env !== 'production') batch.session.traits = { ...(batch.session.traits || {}), env };

  try {
    await rpc('yv_track_ingest', {
      p_batch: batch,
      p_ctx: { ip, ...geoOf(request.headers), bot: isBotUa(request.headers.get('user-agent') || '') },
    });
  } catch (err) {
    console.error('track: batch not stored', err.message);
    return empty(500);
  }
  return empty(204);
}

export function GET() {
  return new Response('POST only', { status: 405, headers: { allow: 'POST' } });
}
