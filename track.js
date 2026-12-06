/*
 * The visitor recorder (ported from Sushi Nandaw's lib/track/client.ts).
 *
 * Writes down what a visit does: pages, presses, the pointer's path, scroll
 * depth, fields focused, forms sent, errors, the tab going away and coming
 * back, how fast each page was (LCP, CLS, INP), presses that lead out
 * (WhatsApp, email, a call), text copied from the page, the connection
 * dropping, and the steps the site reports with window.yvTrack(name, value).
 * Batches go to /api/track (api/track.js), which stores them.
 *
 * What it never records: anything typed into a field, a page's text, or who
 * the person is. The visitor id is a random string kept in this browser; the
 * visit id lives for the tab and ends after half an hour of quiet. A browser
 * that asks not to be tracked (Global Privacy Control, Do Not Track) is left
 * alone, and so is the owner's own browser (set from /insights).
 *
 * Nothing here may slow the page: listeners are passive, the pointer is
 * sampled, and sending uses keepalive / sendBeacon so leaving never waits.
 */
(function () {
  'use strict';
  var w = window, d = document, n = navigator;
  var VISITOR_KEY = 'yv_vid', SESSION_KEY = 'yv_visit', OWNER_KEY = 'yv_owner';
  var ENDPOINT = '/api/track';
  var SESSION_IDLE_MS = 30 * 60000, FLUSH_MS = 4000, MOVE_MS = 120, MOVE_FLUSH_MS = 2500;
  var MOVE_SAMPLES_MAX = 60, BATCH_MAX = 100, BATCH_BYTES = 48000, QUEUE_MAX = 600;

  // ---- Pure helpers (also exercised by tests/track.test.mjs) -------------

  var INTERACTIVE = { A: 1, BUTTON: 1, INPUT: 1, SELECT: 1, TEXTAREA: 1, SUMMARY: 1, LABEL: 1 };
  var ROLES = { button: 1, link: 1, tab: 1, menuitem: 1, option: 1, switch: 1, checkbox: 1, radio: 1, slider: 1 };
  function clean(s, max) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, max || 60); }
  function attr(el, k) { return el && el.getAttribute ? el.getAttribute(k) : null; }

  /** The nearest thing a person meant to press: a link, a button, a field, or something marked data-track. */
  function pressable(el) {
    var node = el;
    for (var hops = 0; node && hops < 8; hops++) {
      if (!node.tagName) { node = node.parentElement || null; continue; }
      if (INTERACTIVE[node.tagName.toUpperCase()] || ROLES[attr(node, 'role') || ''] || attr(node, 'data-track') !== null) return node;
      node = node.parentElement || null;
    }
    return el && el.tagName ? el : null;
  }
  /** What it says (data-track, aria-label, its text, alt or title), short. */
  function labelOf(el) {
    // A card (a link or button holding a heading) is named by its heading, not all of its text.
    var head = el.querySelector ? el.querySelector('h1,h2,h3,h4') : null;
    return clean(attr(el, 'data-track')) || clean(attr(el, 'aria-label')) || (head && clean(head.textContent)) || clean(el.textContent) || clean(attr(el, 'alt')) ||
      clean(attr(el, 'title')) || clean(attr(el, 'placeholder')) || clean(attr(el, 'name')) || '';
  }
  /** What it is: "a.wa-float → https://wa.me/…", "button#detailClose", "input[email]". */
  function targetOf(el) {
    var tag = el.tagName.toLowerCase();
    var id = el.id ? '#' + String(el.id).slice(0, 40) : '';
    var cls = !id && typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/)[0].slice(0, 30) : '';
    var type = tag === 'input' ? '[' + clean(attr(el, 'type') || 'text', 20) + ']' : '';
    var href = tag === 'a' ? attr(el, 'href') : null;
    return (tag + id + cls + type + (href ? ' → ' + clean(href, 80) : '')).slice(0, 160);
  }
  /** A form field's name for a "focus" event: never what was typed in it. */
  function fieldOf(el) {
    return clean(attr(el, 'name')) || clean(el.id) || clean(attr(el, 'aria-label')) || clean(attr(el, 'autocomplete')) || el.tagName.toLowerCase();
  }
  function deviceOf(width, touch, ua) {
    ua = ua || '';
    if (/iPad|Tablet/i.test(ua) || (touch && width >= 768 && width < 1200)) return 'tablet';
    if (touch && width < 768) return 'mobile';
    if (/Mobi|Android|iPhone/i.test(ua)) return 'mobile';
    return 'desktop';
  }
  function osOf(ua) {
    if (/iPhone|iPad|iPod/.test(ua)) return 'iOS';
    if (/Android/.test(ua)) return 'Android';
    if (/Windows/.test(ua)) return 'Windows';
    if (/CrOS/.test(ua)) return 'ChromeOS';
    if (/Mac OS X|Macintosh/.test(ua)) return 'macOS';
    if (/Linux/.test(ua)) return 'Linux';
    return '';
  }
  function browserOf(ua) {
    if (/Edg\//.test(ua)) return 'Edge';
    if (/SamsungBrowser/.test(ua)) return 'Samsung';
    if (/OPR\/|Opera/.test(ua)) return 'Opera';
    if (/Firefox\/|FxiOS/.test(ua)) return 'Firefox';
    if (/CriOS|Chrome\//.test(ua)) return 'Chrome';
    if (/Safari\//.test(ua)) return 'Safari';
    return '';
  }
  /** The site a visitor came from (its host), nothing more; our own pages count as none. */
  function referrerHost(ref, own) {
    if (!ref) return '';
    try { var h = new URL(ref).host.toLowerCase(); return h === String(own).toLowerCase() ? '' : h.slice(0, 120); } catch (e) { return ''; }
  }
  function utmOf(search) {
    var q = new URLSearchParams(search);
    return { s: clean(q.get('utm_source'), 80), m: clean(q.get('utm_medium'), 80), c: clean(q.get('utm_campaign'), 80) };
  }
  /** A paid ad click, from the click id the ad network adds to the link, or "". */
  function adClickOf(search) {
    var q = new URLSearchParams(search);
    if (q.has('gclid') || q.has('gbraid') || q.has('wbraid') || q.has('gad_source')) return 'google';
    if (q.has('fbclid')) return 'meta';
    if (q.has('ttclid')) return 'tiktok';
    if (q.has('msclkid')) return 'bing';
    if (q.has('twclid')) return 'x';
    if (q.has('li_fat_id')) return 'linkedin';
    return '';
  }
  /** The app whose own browser opened the site (a link tapped inside Instagram, WhatsApp…), or "". */
  function inAppOf(ua) {
    if (/Instagram/i.test(ua)) return 'Instagram';
    if (/FBAN|FBAV|FB_IAB|FBIOS/.test(ua)) return 'Facebook';
    if (/musical_ly|BytedanceWebview|TikTok/i.test(ua)) return 'TikTok';
    if (/WhatsApp/i.test(ua)) return 'WhatsApp';
    if (/Telegram/i.test(ua)) return 'Telegram';
    if (/Snapchat/i.test(ua)) return 'Snapchat';
    if (/LinkedInApp/i.test(ua)) return 'LinkedIn';
    if (/\bLine\//.test(ua)) return 'Line';
    if (/\bGSA\//.test(ua)) return 'Google app';
    if (/; wv\)/.test(ua)) return 'App';
    return '';
  }
  /**
   * The page, as the owner reads it. The homepage keeps its language
   * (/?lang=he → "/ (he)") and an open project ("/#p-sushi"), since both are
   * real places on this one-page site; everything else is its path.
   */
  function pagePath(pathname, search, hash) {
    var p = String(pathname || '/').replace(/\.html$/, '').replace(/\/index$/, '/') || '/';
    if (p === '/') {
      var m = /^#p-(\w+)$/.exec(hash || '');
      return m ? '/#p-' + m[1] : '/';
    }
    return p.slice(0, 300);
  }
  function depthOf(scrollY, viewH, pageH) {
    if (pageH <= 0) return 100;
    return Math.max(0, Math.min(100, Math.round(((scrollY + viewH) / pageH) * 100)));
  }
  function randomId(len) {
    len = len || 20;
    var a = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', b = new Uint8Array(len), out = '';
    crypto.getRandomValues(b);
    for (var i = 0; i < len; i++) out += a[b[i] % a.length];
    return out;
  }
  /** Where a press leads out of the site: a call, WhatsApp, email, social, another site; "" when it stays. */
  function outboundOf(href, own) {
    if (!href) return '';
    var h = String(href).trim().toLowerCase();
    if (h.indexOf('tel:') === 0) return 'phone';
    if (h.indexOf('mailto:') === 0) return 'email';
    if (h.indexOf('sms:') === 0) return 'sms';
    if (h.indexOf('whatsapp:') === 0) return 'whatsapp';
    if (!/^https?:\/\//.test(h)) return '';
    if (/(^|\/\/)(wa\.me|api\.whatsapp\.com|web\.whatsapp\.com|chat\.whatsapp\.com)/.test(h)) return 'whatsapp';
    if (/waze\.com/.test(h)) return 'waze';
    if (/maps\.google|google\.[a-z.]+\/maps|maps\.app\.goo\.gl|maps\.apple/.test(h)) return 'maps';
    if (/instagram\.com/.test(h)) return 'instagram';
    if (/facebook\.com|fb\.me/.test(h)) return 'facebook';
    if (/linkedin\.com/.test(h)) return 'linkedin';
    if (/github\.com/.test(h)) return 'github';
    try { if (new URL(h).host === String(own).toLowerCase()) return ''; } catch (e) { return ''; }
    return 'external';
  }
  function browserVersionOf(ua) {
    var m = /(?:Edg|SamsungBrowser|OPR|Firefox|CriOS|FxiOS|Chrome)\/(\d+)/.exec(ua) || /Version\/(\d+(?:\.\d+)?)/.exec(ua);
    return m ? m[1] : '';
  }
  function osVersionOf(ua) {
    var m;
    if (/iPhone|iPad|iPod/.test(ua) && (m = /OS (\d+)[_.](\d+)/.exec(ua))) return m[1] + '.' + m[2];
    if ((m = /Android (\d+(?:\.\d+)?)/.exec(ua))) return m[1];
    if ((m = /Windows NT (\d+\.\d+)/.exec(ua))) return m[1] === '10.0' ? '10/11' : m[1];
    if ((m = /Mac OS X (\d+)[_.](\d+)/.exec(ua))) return m[1] + '.' + m[2];
    return '';
  }
  /** The model an old-style Android user agent still names, or "". */
  function modelFromUa(ua) {
    var m = /Android [\d.]+; (?:[a-z]{2}-[a-z]{2}; )?([^;)]+?)(?: Build\/[^;)]*)?\)/i.exec(ua);
    var code = m ? m[1].trim() : '';
    return code === 'K' || code === 'wv' ? '' : code.slice(0, 60);
  }
  var MODELS = [
    [/^SM-S938/, 'Galaxy S25 Ultra'], [/^SM-S936/, 'Galaxy S25+'], [/^SM-S937/, 'Galaxy S25 Edge'], [/^SM-S931/, 'Galaxy S25'],
    [/^SM-S928/, 'Galaxy S24 Ultra'], [/^SM-S926/, 'Galaxy S24+'], [/^SM-S921/, 'Galaxy S24'], [/^SM-S721/, 'Galaxy S24 FE'],
    [/^SM-S918/, 'Galaxy S23 Ultra'], [/^SM-S916/, 'Galaxy S23+'], [/^SM-S911/, 'Galaxy S23'], [/^SM-S711/, 'Galaxy S23 FE'],
    [/^SM-S908/, 'Galaxy S22 Ultra'], [/^SM-S901/, 'Galaxy S22'], [/^SM-F966/, 'Galaxy Z Fold7'], [/^SM-F956/, 'Galaxy Z Fold6'],
    [/^SM-F946/, 'Galaxy Z Fold5'], [/^SM-F766/, 'Galaxy Z Flip7'], [/^SM-F741/, 'Galaxy Z Flip6'], [/^SM-F731/, 'Galaxy Z Flip5'],
    [/^SM-A566/, 'Galaxy A56'], [/^SM-A556/, 'Galaxy A55'], [/^SM-A546/, 'Galaxy A54'], [/^SM-A366/, 'Galaxy A36'],
    [/^SM-A356/, 'Galaxy A35'], [/^SM-A346/, 'Galaxy A34'], [/^SM-A256/, 'Galaxy A25'], [/^SM-A16[56]/, 'Galaxy A16'],
    [/^SM-A155/, 'Galaxy A15'], [/^SM-A057/, 'Galaxy A05s'], [/^SM-X/, 'Galaxy Tab'], [/^Pixel/, '']
  ];
  function modelName(code) {
    var c = String(code || '').trim();
    for (var i = 0; i < MODELS.length; i++) if (MODELS[i][0].test(c)) return MODELS[i][1] || c.slice(0, 60);
    return c.slice(0, 60);
  }
  /** What the device and connection are like, from what any page can read. Nothing that names the person. */
  function traitsOf(nav, scr, x) {
    var t = {};
    function put(k, v) {
      if (v === undefined || v === null || v === '' || (typeof v === 'number' && !isFinite(v))) return;
      t[k] = typeof v === 'string' ? v.slice(0, 60) : v;
    }
    var c = nav.connection || {};
    put('browserVersion', browserVersionOf(x.ua));
    put('osVersion', osVersionOf(x.ua));
    put('screen', scr.width + '×' + scr.height);
    put('dpr', Math.round(x.dpr * 100) / 100);
    put('colorDepth', scr.colorDepth);
    put('orientation', scr.orientation && scr.orientation.type ? scr.orientation.type.replace(/-primary|-secondary/, '') : undefined);
    put('touchPoints', nav.maxTouchPoints);
    put('cores', nav.hardwareConcurrency);
    put('memoryGb', nav.deviceMemory);
    put('net', c.effectiveType);
    put('netType', c.type);
    put('downlinkMbps', c.downlink);
    put('rttMs', c.rtt);
    put('saveData', c.saveData || undefined);
    put('languages', (nav.languages || []).slice(0, 4).join(','));
    put('timezone', x.tz);
    put('dark', x.dark);
    put('reducedMotion', x.reducedMotion || undefined);
    put('installed', x.standalone || undefined);
    put('cookies', nav.cookieEnabled === false ? false : undefined);
    put('webdriver', nav.webdriver === true || undefined);
    return t;
  }
  function clamp(v) { return Math.max(0, Math.min(1, isFinite(v) ? v : 0)); }
  function round3(v) { return Math.round(v * 1000) / 1000; }

  var helpers = {
    pressable: pressable, labelOf: labelOf, targetOf: targetOf, fieldOf: fieldOf, deviceOf: deviceOf, osOf: osOf, browserOf: browserOf,
    referrerHost: referrerHost, utmOf: utmOf, adClickOf: adClickOf, inAppOf: inAppOf, pagePath: pagePath, depthOf: depthOf, randomId: randomId,
    outboundOf: outboundOf, browserVersionOf: browserVersionOf, osVersionOf: osVersionOf, modelFromUa: modelFromUa, modelName: modelName, traitsOf: traitsOf
  };
  if (w.__YV_TEST__) { w.__yvTrackHelpers = helpers; return; }

  // ---- Whether to record at all ------------------------------------------

  function store(s) { try { return s(); } catch (e) { return null; } }
  var optedOut = n.globalPrivacyControl === true || n.doNotTrack === '1' || w.doNotTrack === '1';
  var owner = store(function () { return localStorage.getItem(OWNER_KEY) === '1'; });
  // Steps the site reports before (or without) a recorder are dropped quietly.
  var early = [];
  w.yvTrack = function (name, value) { if (early.length < 50) early.push([name, value]); };
  if (optedOut || owner || !w.fetch || !w.JSON || !w.crypto || !crypto.getRandomValues) { w.yvTrack = function () {}; return; }

  function read(key) { return store(function () { var r = sessionStorage.getItem(key); return r ? JSON.parse(r) : null; }); }
  function write(key, v) { store(function () { sessionStorage.setItem(key, JSON.stringify(v)); }); }
  function visitorId() {
    var have = store(function () { return localStorage.getItem(VISITOR_KEY); });
    if (have && /^[A-Za-z0-9_-]{12,40}$/.test(have)) return have;
    var fresh = randomId();
    store(function () { localStorage.setItem(VISITOR_KEY, fresh); });
    return fresh;
  }

  // ---- The recorder ------------------------------------------------------

  var now0 = Date.now();
  var stored = read(SESSION_KEY);
  var utm = utmOf(location.search), ad = adClickOf(location.search);
  var src = utm.s || ad ? utm.s + '/' + utm.c + '/' + ad : '';
  // A link from a new campaign or ad starts a new visit, even inside the half hour.
  var fresh = !stored || !stored.id || now0 - stored.last > SESSION_IDLE_MS || (src !== '' && src !== (stored.src || ''));
  var state = fresh ? { id: randomId(), started: now0, last: now0, seq: 0, src: src } : stored;
  var path = here();
  var ua = n.userAgent || '';
  var touch = n.maxTouchPoints > 0 || 'ontouchstart' in w;
  var mq = function (q) { return typeof w.matchMedia === 'function' ? w.matchMedia(q).matches : false; };
  var tz = ''; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
  var session = {
    id: state.id, visitorId: visitorId(), startedAt: state.started,
    device: deviceOf(w.innerWidth, touch, ua), os: osOf(ua), browser: browserOf(ua),
    vw: w.innerWidth, vh: w.innerHeight, locale: lang(), landing: path,
    referrer: referrerHost(d.referrer, location.host), utm: utm,
    model: modelName(modelFromUa(ua)), inApp: inAppOf(ua), adClick: ad,
    traits: traitsOf(n, w.screen || { width: 0, height: 0 }, {
      dpr: w.devicePixelRatio || 1, ua: ua, tz: tz, dark: mq('(prefers-color-scheme: dark)'),
      reducedMotion: mq('(prefers-reduced-motion: reduce)'), standalone: mq('(display-mode: standalone)') || n.standalone === true
    })
  };
  var queue = [], pageStart = Date.now(), maxDepth = 0, milestones = {};
  var move = [], moveLast = 0, moveAt = 0, lastXY = null, clicks = [];
  var timer = 0, moveTimer = 0, resizeTimer = 0, sending = false;
  var perf = { cls: 0 }, firstPage = true, home = null, depthQueued = false;

  function here() { return pagePath(location.pathname, location.search, location.hash); }
  function lang() { return clean(d.documentElement.getAttribute('lang') || '', 8); }

  function push(p) {
    var t = Date.now();
    // Half an hour of quiet ends a visit, even in a tab that stayed open (left overnight, say).
    if (t - state.last > SESSION_IDLE_MS && p.type !== 'page') rollover(t);
    var ev = { seq: state.seq++, t: t, path: p.path || path, type: p.type };
    if (p.name) ev.name = String(p.name).slice(0, 160);
    if (p.target) ev.target = String(p.target).slice(0, 160);
    if (p.x !== undefined) ev.x = p.x;
    if (p.y !== undefined) ev.y = p.y;
    if (p.depth !== undefined) ev.depth = p.depth;
    if (p.value) ev.value = p.value;
    queue.push(ev);
    if (queue.length > QUEUE_MAX) queue.splice(0, queue.length - QUEUE_MAX);
    state.last = t;
    write(SESSION_KEY, state);
    if (queue.length >= BATCH_MAX) flush(false); else schedule(FLUSH_MS);
  }
  /** A new visit in the same tab: what is waiting goes out under the old one first. */
  function rollover(t) {
    while (queue.length) if (!send(true)) break;
    queue = [];
    state = { id: randomId(), started: t, last: t, seq: 0, src: '' };
    session = JSON.parse(JSON.stringify(session));
    session.id = state.id; session.startedAt = t; session.landing = path;
    session.referrer = ''; session.utm = { s: '', m: '', c: '' }; session.adClick = '';
    pageStart = t; maxDepth = 0; milestones = {}; home = null;
    var ev = { seq: state.seq++, t: t, path: path, type: 'page', value: { resumed: true } };
    queue.push(ev);
  }
  function schedule(ms) {
    if (timer) return;
    timer = setTimeout(function () { timer = 0; flush(false); }, ms);
  }
  /** The next batch: at most BATCH_MAX events and well under the 64 KB a beacon or the server takes. */
  function nextBatch() {
    var events = [], size = 400 + JSON.stringify(session).length;
    for (var i = 0; i < queue.length && events.length < BATCH_MAX; i++) {
      var len = JSON.stringify(queue[i]).length + 1;
      if (events.length && size + len > BATCH_BYTES) break;
      events.push(queue[i]); size += len;
    }
    return events;
  }
  /** Drops what was delivered, by sequence number: a send that finishes late never removes newer events. */
  function delivered(events) {
    var last = events[events.length - 1].seq;
    queue = queue.filter(function (e) { return e.seq > last; });
  }
  function send(unloading) {
    var events = nextBatch();
    if (!events.length) return false;
    session.vw = w.innerWidth; session.vh = w.innerHeight; session.locale = lang() || session.locale;
    var body = JSON.stringify({ v: 1, session: session, events: events });
    if (unloading) {
      // The page is going: a beacon is the only send that survives it.
      if (n.sendBeacon && n.sendBeacon(ENDPOINT, new Blob([body], { type: 'application/json' }))) { delivered(events); return true; }
      return false;
    }
    sending = true;
    fetch(ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json' }, body: body, keepalive: true, credentials: 'same-origin' })
      .then(function (res) {
        // Accepted, or refused for good by api/track.js itself (a bad batch): either way it does not go again.
        // Anything else (a login wall in front of a preview, a proxy, an outage) is tried again later.
        if (res.ok || res.status === 400 || res.status === 413 || res.status === 422) delivered(events);
      })
      .catch(function () {})
      .then(function () { sending = false; if (queue.length) schedule(FLUSH_MS); });
    return true;
  }
  function flush(unloading) {
    if (timer) { clearTimeout(timer); timer = 0; }
    if (!queue.length) return;
    if (unloading) { for (var i = 0; i < 4 && queue.length; i++) if (!send(true)) break; return; }
    if (!sending) send(false);
  }

  function measureDepth() {
    // A project open on the homepage is an overlay: the page behind it does not scroll.
    if (path.indexOf('/#') === 0) return;
    var de = d.documentElement;
    var depth = depthOf(w.scrollY || de.scrollTop || 0, w.innerHeight, Math.max(de.scrollHeight, d.body ? d.body.scrollHeight : 0));
    if (depth > maxDepth) maxDepth = depth;
    [25, 50, 75, 100].forEach(function (m) {
      if (depth >= m && !milestones[m]) { milestones[m] = 1; push({ type: 'scroll', depth: m }); }
    });
  }

  function sendPerf() {
    var v = {};
    if (perf.lcp !== undefined && perf.lcp >= 0) v.lcp = perf.lcp;
    if (perf.inp !== undefined) v.inp = perf.inp;
    if (perf.ttfb !== undefined) v.ttfb = perf.ttfb;
    if (perf.load !== undefined) v.load = perf.load;
    v.cls = Math.round(perf.cls * 1000);
    if (Object.keys(v).length > 1 || perf.cls > 0) push({ type: 'perf', value: v });
    perf = { cls: 0 };
    firstPage = false;
  }

  function flushMove() {
    if (moveTimer) { clearTimeout(moveTimer); moveTimer = 0; }
    if (move.length >= 2) push({ type: 'move', value: { p: move } });
    move = []; moveAt = 0;
  }

  function leave(unloading) {
    flushMove();
    sendPerf();
    push({ type: 'leave', value: { ms: Math.min(6 * 3600000, Date.now() - pageStart), depth: maxDepth } });
    flush(unloading);
  }

  /** The place changed without a page load (a project opened on the homepage). */
  function changed() {
    var next = here();
    if (next === path) return;
    leave(false);
    // Opening a project keeps the homepage's own scroll progress for when it closes.
    if (path === '/' && next.indexOf('/#') === 0) home = { maxDepth: maxDepth, milestones: milestones };
    var back = next === '/' && path.indexOf('/#') === 0 && home;
    path = next;
    pageStart = Date.now();
    maxDepth = back ? home.maxDepth : 0; milestones = back ? home.milestones : {};
    push({ type: 'page' });
    setTimeout(measureDepth, 300);
  }

  function onClick(e) {
    var raw = e.target && e.target.nodeType === 1 ? e.target : e.target && e.target.parentElement;
    var el = pressable(raw);
    var x = w.innerWidth ? e.clientX / w.innerWidth : 0, y = w.innerHeight ? e.clientY / w.innerHeight : 0;
    var interactive = !!el && !!(INTERACTIVE[el.tagName.toUpperCase()] || ROLES[attr(el, 'role') || ''] || attr(el, 'data-track') !== null);
    // A press on a block of text is named by the element only: its text would be a paragraph, not a name.
    var name = el && (interactive || String(el.textContent || '').trim().length <= 80) ? labelOf(el) : '', target = el ? targetOf(el) : '';
    var link = el && el.closest ? el.closest('a[href]') : null;
    var out = outboundOf(link ? link.getAttribute('href') : null, location.host);
    // A press on something that does nothing (text, a picture that is not a link): people expected it to.
    var dead = false;
    try {
      dead = !!el && el === raw && !el.closest('a,button,input,select,textarea,label,summary,[role],[data-track],[onclick],[tabindex]') &&
        getComputedStyle(el).cursor !== 'pointer';
    } catch (err) {}
    push({ type: 'click', name: name, target: target, x: clamp(x), y: clamp(y), value: out ? { out: out } : dead ? { dead: true } : undefined });
    var t = Date.now();
    clicks = clicks.filter(function (c) { return t - c.t < 1000 && Math.hypot(c.x - e.clientX, c.y - e.clientY) < 30; });
    clicks.push({ t: t, x: e.clientX, y: e.clientY });
    if (clicks.length === 3) push({ type: 'rage', name: name, target: target, x: clamp(x), y: clamp(y) });
    // A lead is worth sending at once.
    if (out === 'whatsapp' || out === 'email' || out === 'phone' || out === 'sms') flush(true);
  }

  function onMove(cx, cy) {
    var t = Date.now();
    if (t - moveLast < MOVE_MS) return;
    var x = clamp(w.innerWidth ? cx / w.innerWidth : 0), y = clamp(w.innerHeight ? cy / w.innerHeight : 0);
    if (lastXY && Math.abs(lastXY[0] - x) < 0.01 && Math.abs(lastXY[1] - y) < 0.01) return;
    lastXY = [x, y];
    move.push([round3(x), round3(y), moveAt ? Math.min(60000, t - moveAt) : 0]);
    moveAt = t; moveLast = t;
    if (move.length >= MOVE_SAMPLES_MAX) flushMove();
    else if (!moveTimer) moveTimer = setTimeout(flushMove, MOVE_FLUSH_MS);
  }

  var opt = { passive: true, capture: true };
  d.addEventListener('click', onClick, opt);
  d.addEventListener('pointermove', function (e) { if (e.pointerType !== 'touch') onMove(e.clientX, e.clientY); }, opt);
  d.addEventListener('touchmove', function (e) { var t = e.touches[0]; if (t) onMove(t.clientX, t.clientY); }, opt);
  d.addEventListener('focusin', function (e) {
    var el = e.target;
    if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) push({ type: 'focus', name: fieldOf(el) });
  }, opt);
  d.addEventListener('submit', function (e) { var f = e.target; push({ type: 'submit', name: f ? labelOf(f) || fieldOf(f) : '' }); }, opt);
  d.addEventListener('copy', function () {
    var a = d.activeElement;
    // What was typed into a field is never recorded, copied or not.
    if (a && (/^(INPUT|TEXTAREA)$/.test(a.tagName) || a.isContentEditable)) return;
    var text = String((w.getSelection && w.getSelection()) || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (text) push({ type: 'copy', name: text });
  }, opt);
  d.addEventListener('visibilitychange', function () {
    if (d.visibilityState === 'hidden') { push({ type: 'hidden' }); flush(true); }
    else push({ type: 'visible' });
  }, opt);
  w.addEventListener('scroll', function () {
    if (depthQueued) return;
    depthQueued = true;
    requestAnimationFrame(function () { depthQueued = false; measureDepth(); });
  }, { passive: true });
  w.addEventListener('resize', function () {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () { push({ type: 'resize', value: { w: w.innerWidth, h: w.innerHeight } }); }, 400);
  }, { passive: true });
  w.addEventListener('error', function (e) {
    var where = e.filename ? ' @ ' + String(e.filename).replace(/^https?:\/\/[^/]+/, '').split('?')[0] + ':' + (e.lineno || 0) : '';
    push({ type: 'error', name: (String(e.message || 'error') + where).slice(0, 160) });
  }, { passive: true });
  w.addEventListener('unhandledrejection', function (e) {
    var r = e.reason;
    push({ type: 'error', name: String((r && (r.message || r)) || 'rejection').slice(0, 160) });
  }, { passive: true });
  w.addEventListener('hashchange', changed, { passive: true });
  w.addEventListener('popstate', changed, { passive: true });
  w.addEventListener('pagehide', function () { leave(true); }, { passive: true });
  w.addEventListener('online', function () { push({ type: 'net', name: 'online' }); }, { passive: true });
  w.addEventListener('offline', function () { push({ type: 'net', name: 'offline' }); }, { passive: true });
  // The homepage clears "#p-…" with history.replaceState when a project closes, which fires no event.
  ['replaceState', 'pushState'].forEach(function (k) {
    var orig = history[k];
    if (typeof orig !== 'function') return;
    history[k] = function () { var r = orig.apply(this, arguments); setTimeout(changed, 0); return r; };
  });

  // How fast each page is for this visitor: largest paint, layout shift, slowest response to a press.
  if (typeof PerformanceObserver !== 'undefined') {
    var watch = function (type, fn, extra) {
      try {
        var o = new PerformanceObserver(fn), init = { type: type, buffered: true };
        if (extra) for (var k in extra) init[k] = extra[k];
        o.observe(init);
      } catch (e) {}
    };
    watch('largest-contentful-paint', function (l) {
      var es = l.getEntries(), last = es[es.length - 1];
      if (last && firstPage) perf.lcp = Math.round(last.startTime);
    });
    watch('layout-shift', function (l) {
      l.getEntries().forEach(function (e) { if (!e.hadRecentInput) perf.cls += e.value; });
    });
    watch('event', function (l) {
      l.getEntries().forEach(function (e) { perf.inp = Math.max(perf.inp || 0, Math.round(e.duration)); });
    }, { durationThreshold: 40 });
    var nav = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
    if (nav) {
      perf.ttfb = Math.round(nav.responseStart);
      if (nav.loadEventEnd > 0) perf.load = Math.round(nav.loadEventEnd);
      else w.addEventListener('load', function () {
        setTimeout(function () {
          var nv = performance.getEntriesByType('navigation')[0];
          if (nv && nv.loadEventEnd > 0 && firstPage) perf.load = Math.round(nv.loadEventEnd);
        }, 0);
      }, { once: true });
    }
  }

  // Chrome on Android hides the model in the user agent but gives it when asked (client hints).
  if (n.userAgentData && n.userAgentData.getHighEntropyValues) {
    n.userAgentData.getHighEntropyValues(['model', 'platformVersion']).then(function (v) {
      if (v.model) session.model = modelName(v.model);
      if (v.platformVersion) {
        var major = Number(String(v.platformVersion).split('.')[0]);
        if (v.platform === 'Windows') session.traits.osVersion = major >= 13 ? '11' : '10';
        else if (v.platform === 'Android') session.traits.osVersion = String(v.platformVersion).split('.').slice(0, 2).join('.');
        else if (v.platform === 'macOS') session.traits.osVersion = String(v.platformVersion).split('.').slice(0, 2).join('.');
      }
    }).catch(function () {});
  }

  // Business steps from the site's own code: window.yvTrack('project_open', { project: 'sushi' }).
  var STEPS = { lang_switch: 1, project_open: 1, project_next: 1, sound_toggle: 1, contact_copy: 1 };
  w.yvTrack = function (name, value) {
    if (!STEPS[name]) return;
    push({ type: 'custom', name: name, value: value && typeof value === 'object' ? value : undefined });
    schedule(500);
  };
  early.forEach(function (e) { w.yvTrack(e[0], e[1]); });
  early = null;

  // "Resumed": the tab came back after a real pause (a reload a second later is the same page).
  push({ type: 'page', value: !fresh && now0 - stored.last > 5000 ? { resumed: true } : undefined });
  measureDepth();
})();
