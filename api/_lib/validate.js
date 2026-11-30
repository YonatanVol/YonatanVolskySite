// What the browser recorder (track.js) may send, checked field by field.
// Anyone can post to /api/track, so anything unexpected is refused, strings
// are bounded, and a batch is small. The port of Sushi Nandaw's zod schema
// (lib/track/events.ts), with no dependencies.

export const BATCH_MAX = 100;
export const BODY_MAX = 64 * 1024;
export const EVENT_TYPES = new Set(['page', 'leave', 'click', 'move', 'scroll', 'focus', 'submit', 'rage', 'error', 'hidden', 'visible', 'resize', 'custom', 'perf', 'copy', 'net']);
export const STEPS = new Set(['lang_switch', 'project_open', 'project_next', 'sound_toggle', 'contact_copy']);
const DEVICES = new Set(['mobile', 'tablet', 'desktop']);
const ID = /^[A-Za-z0-9_-]{12,40}$/;

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v, max, def = '') => (v === undefined || v === null ? def : typeof v === 'string' && v.length <= max ? v : undefined);
const int = (v, min, max, def) => (v === undefined ? def : Number.isInteger(v) && v >= min && v <= max ? v : undefined);
const frac = v => (v === undefined ? undefined : typeof v === 'number' && v >= 0 && v <= 1 ? v : NaN);

/** A small JSON value: bounded depth, keys, array length and string length. */
function smallJson(v, depth = 0) {
  if (v === null || typeof v === 'boolean') return true;
  if (typeof v === 'number') return Number.isFinite(v);
  if (typeof v === 'string') return v.length <= 200;
  if (depth >= 3) return false;
  if (Array.isArray(v)) return v.length <= 80 && v.every(x => smallJson(x, depth + 1));
  if (isObj(v)) {
    const keys = Object.keys(v);
    return keys.length <= 20 && keys.every(k => k.length <= 30 && smallJson(v[k], depth + 1));
  }
  return false;
}

function session(s) {
  if (!isObj(s)) return null;
  const out = {
    id: s.id, visitorId: s.visitorId,
    startedAt: int(s.startedAt, 0, 9e15),
    device: s.device,
    os: str(s.os, 40), browser: str(s.browser, 40),
    vw: int(s.vw, 0, 20000, 0), vh: int(s.vh, 0, 20000, 0),
    locale: str(s.locale, 8), landing: str(s.landing, 300),
    referrer: str(s.referrer, 120),
    model: str(s.model, 60), inApp: str(s.inApp, 30), adClick: str(s.adClick, 20),
  };
  if (typeof out.id !== 'string' || !ID.test(out.id) || typeof out.visitorId !== 'string' || !ID.test(out.visitorId)) return null;
  if (out.startedAt === undefined || !DEVICES.has(out.device) || !out.landing) return null;
  for (const k of Object.keys(out)) if (out[k] === undefined) return null;
  const u = s.utm === undefined ? {} : s.utm;
  if (!isObj(u)) return null;
  out.utm = { s: str(u.s, 80), m: str(u.m, 80), c: str(u.c, 80) };
  if (Object.values(out.utm).some(v => v === undefined)) return null;
  if (s.traits !== undefined) {
    if (!isObj(s.traits)) return null;
    const keys = Object.keys(s.traits);
    if (keys.length > 30) return null;
    const t = {};
    for (const k of keys) {
      const v = s.traits[k];
      if (k.length > 30) return null;
      if (typeof v === 'string' ? v.length > 60 : typeof v === 'number' ? !Number.isFinite(v) : typeof v !== 'boolean') return null;
      if (k === 'env') continue; // set by the server only
      t[k] = v;
    }
    out.traits = t;
  }
  return out;
}

function event(e) {
  if (!isObj(e)) return null;
  const out = {
    seq: int(e.seq, 0, 1_000_000), t: int(e.t, 0, 9e15), type: e.type, path: str(e.path, 300),
  };
  if (out.seq === undefined || out.t === undefined || !EVENT_TYPES.has(out.type) || !out.path) return null;
  if (e.name !== undefined) { if ((out.name = str(e.name, 160)) === undefined) return null; }
  if (e.target !== undefined) { if ((out.target = str(e.target, 160)) === undefined) return null; }
  for (const k of ['x', 'y']) {
    const v = frac(e[k]);
    if (Number.isNaN(v)) return null;
    if (v !== undefined) out[k] = v;
  }
  if (e.depth !== undefined) { if ((out.depth = int(e.depth, 0, 100)) === undefined) return null; }
  if (e.value !== undefined) {
    if (!isObj(e.value) || !smallJson(e.value) || !valueOk(out.type, out.name, e.value)) return null;
    out.value = e.value;
  }
  if (out.type === 'custom' && !STEPS.has(out.name)) return null;
  return out;
}

// What each kind of event may carry in `value`, exactly. The dashboard's SQL
// reads these fields as numbers or booleans, so a wrong type is refused here.
const OUTS = new Set(['whatsapp', 'email', 'phone', 'sms', 'waze', 'maps', 'instagram', 'facebook', 'linkedin', 'github', 'external']);
const num = (min, max) => v => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const bool = v => typeof v === 'boolean';
const word = max => v => typeof v === 'string' && v.length <= max;
const VALUE = {
  page: { resumed: bool },
  leave: { ms: num(0, 6 * 3_600_000), depth: num(0, 100) },
  click: { out: v => OUTS.has(v), dead: bool },
  resize: { w: num(0, 20000), h: num(0, 20000) },
  perf: { lcp: num(0, 600_000), inp: num(0, 600_000), ttfb: num(0, 600_000), load: num(0, 600_000), cls: num(0, 1_000_000) },
  move: { p: v => Array.isArray(v) && v.length <= 60 && v.every(q => Array.isArray(q) && q.length === 3 && num(0, 1)(q[0]) && num(0, 1)(q[1]) && num(0, 60_000)(q[2])) },
};
const STEP_VALUE = {
  lang_switch: { from: word(8), to: word(8) },
  project_open: { project: v => typeof v === 'string' && /^\w{1,30}$/.test(v) },
  project_next: { project: v => typeof v === 'string' && /^\w{1,30}$/.test(v) },
  sound_toggle: { on: bool },
  contact_copy: { what: word(30) },
};
function valueOk(type, name, value) {
  const shape = type === 'custom' ? STEP_VALUE[name] : VALUE[type];
  if (!shape) return false; // this kind of event carries no value
  return Object.keys(value).every(k => shape[k] && shape[k](value[k]));
}

/** The batch, cleaned, or null when anything in it is not what track.js sends. */
export function parseBatch(json) {
  if (!isObj(json) || json.v !== 1 || !Array.isArray(json.events) || json.events.length > BATCH_MAX) return null;
  const s = session(json.session);
  if (!s) return null;
  const events = [];
  for (const e of json.events) {
    const ok = event(e);
    if (!ok) return null;
    events.push(ok);
  }
  return { v: 1, session: s, events };
}

/** Crawlers, link previews, uptime checks and headless browsers say so in their user agent. */
export function isBotUa(ua) {
  return !String(ua).trim() ||
    /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|monitor|uptime|curl|wget|python|axios|node-fetch|go-http|java\/|facebookexternalhit|whatsapp\/|vercel|playwright|puppeteer|phantom|selenium/i.test(ua);
}

/** The host's lookup of where a request came from (Vercel sets these headers). Never closer than a city. */
export function geoOf(headers) {
  const get = k => {
    const v = headers.get(k) || '';
    try { return decodeURIComponent(v).slice(0, 60); } catch { return v.slice(0, 60); }
  };
  return { country: get('x-vercel-ip-country'), region: get('x-vercel-ip-country-region'), city: get('x-vercel-ip-city') };
}

export function clientIp(headers) {
  const fwd = headers.get('x-forwarded-for') || '';
  return (fwd.split(',')[0] || headers.get('x-real-ip') || '').trim().slice(0, 64);
}
