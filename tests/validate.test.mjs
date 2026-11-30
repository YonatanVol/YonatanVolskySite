import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBatch, isBotUa, clientIp, geoOf } from '../api/_lib/validate.js';

const now = Date.now();
const good = () => ({
  v: 1,
  session: {
    id: 'AbCdEfGhIjKlMnOpQrSt', visitorId: 'ZyXwVuTsRqPoNmLkJiHg', startedAt: now, device: 'mobile', os: 'iOS', browser: 'Safari',
    vw: 390, vh: 844, locale: 'he', landing: '/', referrer: 'www.google.com', utm: { s: '', m: '', c: '' }, model: '', inApp: '', adClick: '',
    traits: { net: '4g', dpr: 3, dark: true },
  },
  events: [
    { seq: 0, t: now, type: 'page', path: '/' },
    { seq: 1, t: now, type: 'click', path: '/', name: 'WhatsApp', target: 'a.wa-float', x: 0.9, y: 0.95, value: { out: 'whatsapp' } },
    { seq: 2, t: now, type: 'move', path: '/', value: { p: [[0.1, 0.2, 0], [0.3, 0.4, 120]] } },
    { seq: 3, t: now, type: 'custom', path: '/', name: 'project_open', value: { project: 'sushi' } },
  ],
});

test('a batch the recorder sends is accepted as is', () => {
  const b = parseBatch(good());
  assert.ok(b);
  assert.equal(b.events.length, 4);
  assert.equal(b.session.utm.s, '');
});

test('the browser cannot claim to be a preview or test visit', () => {
  const g = good(); g.session.traits.env = 'production';
  assert.equal(parseBatch(g).session.traits.env, undefined);
});

test('every value the recorder sends passes the per-type checks', () => {
  const b = good();
  b.events.push(
    { seq: 4, t: now, type: 'leave', path: '/', value: { ms: 1200, depth: 80 } },
    { seq: 5, t: now, type: 'perf', path: '/', value: { lcp: 1800, inp: 64, ttfb: 20, load: 900, cls: 15 } },
    { seq: 6, t: now, type: 'page', path: '/', value: { resumed: true } },
    { seq: 7, t: now, type: 'resize', path: '/', value: { w: 390, h: 844 } },
    { seq: 8, t: now, type: 'click', path: '/', value: { dead: true } },
    { seq: 9, t: now, type: 'custom', path: '/', name: 'lang_switch', value: { from: 'en', to: 'he' } },
    { seq: 10, t: now, type: 'custom', path: '/', name: 'sound_toggle', value: { on: false } },
  );
  assert.ok(parseBatch(b));
});

test('anything unexpected refuses the whole batch', () => {
  const cases = [
    b => { b.v = 2; },
    b => { b.session.id = 'short'; },
    b => { b.session.visitorId = 'has spaces in it!!'; },
    b => { b.session.device = 'fridge'; },
    b => { b.session.landing = ''; },
    b => { b.session.os = 'x'.repeat(41); },
    b => { b.session.traits = { long: 'x'.repeat(61) }; },
    b => { b.session.traits = Object.fromEntries(Array.from({ length: 31 }, (_, i) => ['k' + i, 1])); },
    b => { b.session.utm = 'nope'; },
    b => { b.events[0].type = 'keystroke'; },
    b => { b.events[0].seq = -1; },
    b => { b.events[1].x = 1.5; },
    b => { b.events[1].name = 'x'.repeat(161); },
    b => { b.events[2].value = { p: Array.from({ length: 200 }, () => [0, 0, 0]) }; },
    b => { b.events[2].value = { a: { b: { c: { d: 1 } } } }; },
    b => { b.events[3].name = 'order_placed'; },
    b => { b.events[1].value = { dead: 'x' }; },
    b => { b.events[1].value = { out: 'evil' }; },
    b => { b.events[0].value = { foo: 1 }; },
    b => { b.events.push({ seq: 9, t: now, type: 'leave', path: '/', value: { ms: 10, depth: 'x' } }); },
    b => { b.events.push({ seq: 9, t: now, type: 'perf', path: '/', value: { lcp: '1' } }); },
    b => { b.events.push({ seq: 9, t: now, type: 'hidden', path: '/', value: { a: 1 } }); },
    b => { b.events[2].value = { p: [[0.1, 2, 0]] }; },
    b => { b.events[3].value = { project: '<img>' }; },
    b => { b.events = Array.from({ length: 101 }, (_, i) => ({ seq: i, t: now, type: 'page', path: '/' })); },
  ];
  for (const mutate of cases) {
    const b = good(); mutate(b);
    assert.equal(parseBatch(b), null, mutate.toString());
  }
});

test('robots are told apart by their user agent', () => {
  assert.equal(isBotUa('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1'), false);
  assert.equal(isBotUa('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'), true);
  assert.equal(isBotUa('WhatsApp/2.23.20.0'), true);
  assert.equal(isBotUa('Mozilla/5.0 HeadlessChrome/120'), true);
  assert.equal(isBotUa(''), true);
});

test('address and place come from the host headers', () => {
  const h = new Headers({ 'x-forwarded-for': '203.0.113.9, 10.0.0.1', 'x-vercel-ip-country': 'IL', 'x-vercel-ip-city': 'Tel%20Aviv-Yafo' });
  assert.equal(clientIp(h), '203.0.113.9');
  assert.deepEqual(geoOf(h), { country: 'IL', region: '', city: 'Tel Aviv-Yafo' });
});
