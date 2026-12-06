// The recorder's pure helpers, run in a sandbox with a minimal window.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const src = readFileSync(new URL('../track.js', import.meta.url), 'utf8');
const win = { __YV_TEST__: true };
win.window = win;
runInNewContext(src, { window: win, document: {}, navigator: {}, URL, URLSearchParams, crypto: globalThis.crypto, Uint8Array });
const h = win.__yvTrackHelpers;

const el = (tagName, attrs = {}, extra = {}) => ({ tagName, id: attrs.id || '', className: attrs.class || '', getAttribute: k => (k in attrs ? attrs[k] : null), textContent: extra.text ?? '', parentElement: extra.parent ?? null, querySelector: () => extra.heading ?? null });

test('test mode exposes helpers and records nothing', () => {
  assert.ok(h);
  assert.equal(win.yvTrack, undefined);
});

test('pages read the way the owner thinks of them', () => {
  assert.equal(h.pagePath('/', '?lang=he', ''), '/');
  assert.equal(h.pagePath('/', '', '#p-sushi'), '/#p-sushi');
  assert.equal(h.pagePath('/', '', '#about'), '/');
  assert.equal(h.pagePath('/index.html', '', ''), '/');
  assert.equal(h.pagePath('/he/work/emilia.html', '', ''), '/he/work/emilia');
  assert.equal(h.pagePath('/en/contact', '', ''), '/en/contact');
});

test('presses that open a conversation are told apart from other links', () => {
  const own = 'yonatanvolsky.com';
  assert.equal(h.outboundOf('https://wa.me/972528701670?text=hi', own), 'whatsapp');
  assert.equal(h.outboundOf('mailto:someone@example.com', own), 'email');
  assert.equal(h.outboundOf('tel:+972528701670', own), 'phone');
  assert.equal(h.outboundOf('https://www.linkedin.com/in/x', own), 'linkedin');
  assert.equal(h.outboundOf('https://yonatanvolsky.com/he/about', own), '');
  assert.equal(h.outboundOf('/he/about', own), '');
  assert.equal(h.outboundOf('https://sushi-nandaw.example', own), 'external');
  assert.equal(h.outboundOf('https://example.com/?ref=wa.me', own), 'external');
});

test('the pressed thing is the nearest link or button, named by what it says', () => {
  const a = el('A', { href: 'https://wa.me/1', 'aria-label': 'Message me on WhatsApp', class: 'wa-float' });
  const svg = el('svg', {}, { parent: a });
  const path = el('path', {}, { parent: svg });
  assert.equal(h.pressable(path), a);
  assert.equal(h.labelOf(a), 'Message me on WhatsApp');
  assert.equal(h.targetOf(a), 'a.wa-float → https://wa.me/1');
  const card = el('BUTTON', { class: 'card' }, { text: 'מסעדה 2026 sushinandaw.com סושי ננדו אתר הזמנות', heading: { textContent: ' סושי ננדו ' } });
  assert.equal(h.labelOf(card), 'סושי ננדו');
  const field = el('INPUT', { type: 'email', name: 'email' });
  assert.equal(h.fieldOf(field), 'email');
  assert.equal(h.targetOf(field), 'input[email]');
});

test('devices, systems, browsers and in-app browsers', () => {
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
  const insta = iphone + ' Instagram 350.0.0';
  const android = 'Mozilla/5.0 (Linux; Android 14; SM-S928B Build/UP1A) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15';
  assert.equal(h.deviceOf(390, true, iphone), 'mobile');
  assert.equal(h.deviceOf(1512, false, mac), 'desktop');
  assert.equal(h.osOf(iphone), 'iOS');
  assert.equal(h.osVersionOf(iphone), '18.1');
  assert.equal(h.browserOf(android), 'Chrome');
  assert.equal(h.inAppOf(insta), 'Instagram');
  assert.equal(h.modelName(h.modelFromUa(android)), 'Galaxy S24 Ultra');
});

test('sources: referrer host only, campaigns and ad clicks', () => {
  assert.equal(h.referrerHost('https://www.google.com/search?q=secret', 'yonatanvolsky.com'), 'www.google.com');
  assert.equal(h.referrerHost('https://yonatanvolsky.com/he', 'yonatanvolsky.com'), '');
  assert.deepEqual({ ...h.utmOf('?utm_source=ig&utm_medium=bio&utm_campaign=nov') }, { s: 'ig', m: 'bio', c: 'nov' });
  assert.equal(h.adClickOf('?gclid=abc'), 'google');
  assert.equal(h.adClickOf('?fbclid=abc'), 'meta');
  assert.equal(h.adClickOf(''), '');
});

test('ids are random and safe in a URL', () => {
  const a = h.randomId(), b = h.randomId();
  assert.match(a, /^[A-Za-z0-9]{20}$/);
  assert.notEqual(a, b);
  assert.equal(h.depthOf(0, 800, 1600), 50);
  assert.equal(h.depthOf(800, 800, 1600), 100);
});
