// Calls the site_analytics functions in Supabase (db/*.sql) over its REST
// API. The publishable key alone can do nothing there: every function also
// needs YV_DB_SECRET, which only these server functions hold.

export class DbError extends Error {
  constructor(status, detail) { super(`db ${status}: ${detail}`); this.status = status; }
}

export function configured() {
  return !!(process.env.YV_DB_URL && process.env.YV_DB_KEY && process.env.YV_DB_SECRET);
}

export async function rpc(fn, args, { timeoutMs = 8000 } = {}) {
  const url = `${process.env.YV_DB_URL}/rest/v1/rpc/${fn}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      apikey: process.env.YV_DB_KEY,
      authorization: `Bearer ${process.env.YV_DB_KEY}`,
      'content-type': 'application/json',
      accept: 'application/json',
    },
    body: JSON.stringify({ p_secret: process.env.YV_DB_SECRET, ...args }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  if (!res.ok) throw new DbError(res.status, text.slice(0, 300));
  return text ? JSON.parse(text) : null;
}
