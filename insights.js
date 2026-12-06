/*
 * The owner's dashboard for yonatanvolsky.com: reads api/insights.js with the
 * dashboard key and draws what visitors did. Every string that came from a
 * visitor (labels, copied text, errors, paths, referrers) is escaped before
 * it touches the page.
 */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var KEY = 'yv_insights_key', OWNER = 'yv_owner', RANGE = 'yv_insights_range';
  var TZ = 'Asia/Jerusalem', DAY = 86400000;
  var PROJECTS = { yaffo: 'Yaffo TLV', sushi: 'Sushi Nandaw', chic: 'Electric Chic', ron: 'Ron Kellner', michal: 'Michal Perle', clip: 'SmartClipboard', office: 'Law office', emilia: 'Emilia', alisa: 'Alisa' };
  var LEAD_NAMES = { whatsapp: 'WhatsApp', email: 'Email', phone: 'Phone call', sms: 'Text message' };
  var OUT_NAMES = { whatsapp: 'opens WhatsApp', email: 'opens an email', phone: 'starts a call', sms: 'opens a text', instagram: 'goes to Instagram', facebook: 'goes to Facebook', linkedin: 'goes to LinkedIn', github: 'goes to GitHub', maps: 'opens a map', waze: 'opens Waze', external: 'leaves to another site' };
  var regionName = (function () { try { var dn = new Intl.DisplayNames(['en'], { type: 'region' }); return function (c) { try { return c && c !== '?' ? dn.of(c) : 'Unknown'; } catch (e) { return c; } }; } catch (e) { return function (c) { return c || 'Unknown'; }; } })();

  var S = { key: '', days: 7, filter: 'all', offset: 0, report: null, visits: [], total: 0, tapPath: '/', tapDevice: '', loading: false, lastLoad: 0, liveTimer: 0, reportTimer: 0 };

  // ---- Formatting --------------------------------------------------------
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function n(v) { return Number(v || 0).toLocaleString('en-US'); }
  function pct(a, b) { return b ? Math.round((a / b) * 100) + '%' : '-'; }
  function dur(secs) {
    secs = Math.max(0, Math.round(Number(secs) || 0));
    if (secs < 60) return secs + 's';
    var m = Math.floor(secs / 60), s = secs % 60;
    if (m < 60) return m + 'm ' + (s < 10 ? '0' : '') + s + 's';
    return Math.floor(m / 60) + 'h ' + (m % 60) + 'm';
  }
  function ms(v) { return v == null ? '-' : v >= 1000 ? (v / 1000).toFixed(1) + 's' : Math.round(v) + 'ms'; }
  var fmtDT = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  var fmtTime = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
  var fmtDay = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' });
  var fmtDayLong = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
  function when(iso) { return fmtDT.format(new Date(iso)); }
  function ago(iso) {
    var s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
    if (s < 45) return 'just now';
    if (s < 3600) return Math.round(s / 60) + 'm ago';
    if (s < 86400) return Math.round(s / 3600) + 'h ago';
    if (s < 7 * 86400) return Math.round(s / 86400) + 'd ago';
    return when(iso);
  }
  /** A page path in words: "/" is the homepage, "/#p-sushi" a project opened on it. */
  function page(p) {
    if (!p || p === '/') return 'Home';
    var m = /^\/#p-(\w+)$/.exec(p);
    if (m) return 'Home · ' + (PROJECTS[m[1]] || m[1]) + ' project';
    return p;
  }
  function place(r) {
    var c = r.city ? r.city + (r.country ? ', ' + r.country : '') : r.country ? regionName(r.country) : '';
    return c || 'Unknown place';
  }
  function deviceLabel(r) {
    var d = r.device === 'mobile' ? 'Phone' : r.device === 'tablet' ? 'Tablet' : 'Computer';
    var m = r.model || '';
    if (!m && r.os === 'iOS') m = r.device === 'tablet' ? 'iPad' : 'iPhone';
    if (!m && r.os === 'macOS') m = 'Mac';
    return m ? m + ' · ' + d : d + (r.os ? ' · ' + r.os : '');
  }
  function delta(cur, prev, better) {
    if (!prev && !cur) return '<span>No change</span>';
    if (!prev) return '<span>New this period</span>';
    var d = Math.round(((cur - prev) / prev) * 100);
    if (d === 0) return '<span>Same as before</span>';
    var good = better === 'down' ? d < 0 : d > 0;
    return '<b class="' + (good ? 'up' : 'down') + '">' + (d > 0 ? '↑ ' : '↓ ') + Math.abs(d) + '%</b> vs previous';
  }

  // ---- Time windows (calendar days in Israel) ----------------------------
  function tzOffsetMin(date) {
    var p = {};
    new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(date).forEach(function (x) { p[x.type] = x.value; });
    var asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
    return Math.round((asUtc - date.getTime()) / 60000);
  }
  function israelMidnight(t) {
    var p = {};
    new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(t)).forEach(function (x) { p[x.type] = x.value; });
    var guess = Date.UTC(+p.year, +p.month - 1, +p.day);
    // The offset at midnight itself (it differs from noon's on the two clock-change days).
    var t1 = guess - tzOffsetMin(new Date(guess)) * 60000;
    return guess - tzOffsetMin(new Date(t1)) * 60000;
  }
  function windowQS() {
    var now = Date.now();
    var from = israelMidnight(now - (S.days - 1) * DAY);
    return 'from=' + encodeURIComponent(new Date(from).toISOString()) + '&to=' + encodeURIComponent(new Date(now + 60000).toISOString());
  }
  function periodName() { return S.days === 1 ? 'today' : 'the last ' + S.days + ' days'; }

  // ---- API ---------------------------------------------------------------
  function api(view, qs) {
    return fetch('/api/insights?view=' + view + (qs ? '&' + qs : ''), { headers: { 'x-insights-key': S.key }, cache: 'no-store' })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (body) {
          if (r.status === 401) { signOut('The saved key no longer works. Enter the current one.'); throw new Error('auth'); }
          if (!r.ok) throw new Error(body.error || 'Something went wrong (' + r.status + ').');
          return body;
        });
      });
  }
  function status(text, err) { var s = $('#status'); s.textContent = text || ''; s.classList.toggle('err', !!err); }
  function store(fn) { try { return fn(); } catch (e) { return null; } }

  // ---- Sign in -----------------------------------------------------------
  function showLogin(msg) {
    $('#app').hidden = true; $('#login').hidden = false;
    $('#loginErr').textContent = msg || '';
    setTimeout(function () { $('#key').focus(); }, 30);
  }
  function signOut(msg) {
    store(function () { localStorage.removeItem(KEY); });
    S.key = '';
    clearInterval(S.liveTimer); clearInterval(S.reportTimer);
    showLogin(msg);
  }
  function tryKey(k) {
    $('#loginBtn').disabled = true; $('#loginBtn').textContent = 'Checking…';
    return fetch('/api/insights?view=ping', { headers: { 'x-insights-key': k }, cache: 'no-store' }).then(function (r) {
      $('#loginBtn').disabled = false; $('#loginBtn').textContent = 'Open';
      if (r.status === 401) { showLogin('That key is not right.'); return; }
      if (!r.ok) { showLogin('The dashboard could not be reached (' + r.status + '). Try again in a moment.'); return; }
      S.key = k;
      store(function () { localStorage.setItem(KEY, k); });
      // Your own browsing would skew the numbers: this browser stops being recorded, unless you say otherwise.
      if (store(function () { return localStorage.getItem(OWNER); }) === null) store(function () { localStorage.setItem(OWNER, '1'); });
      start();
    }).catch(function () {
      $('#loginBtn').disabled = false; $('#loginBtn').textContent = 'Open';
      showLogin('No connection. Check the internet and try again.');
    });
  }
  $('#loginForm').addEventListener('submit', function (e) { e.preventDefault(); var k = $('#key').value.trim(); if (k) tryKey(k); });

  // ---- App shell ---------------------------------------------------------
  function start() {
    $('#login').hidden = true; $('#app').hidden = false;
    var saved = Number(store(function () { return localStorage.getItem(RANGE); }));
    if ([1, 7, 30, 90].indexOf(saved) > -1) S.days = saved;
    paintRange(); paintOwn();
    load();
    live();
    clearInterval(S.liveTimer); clearInterval(S.reportTimer);
    S.liveTimer = setInterval(function () { if (!document.hidden) live(); }, 20000);
    S.reportTimer = setInterval(function () { if (!document.hidden && Date.now() - S.lastLoad > 120000) load(true); }, 30000);
    var m = /^#visit=([A-Za-z0-9_-]{12,40})$/.exec(location.hash);
    if (m) openVisit(m[1]);
  }
  function paintRange() { $$('#range button').forEach(function (b) { b.setAttribute('aria-pressed', String(Number(b.dataset.r) === S.days)); }); }
  function paintOwn() {
    var excluded = store(function () { return localStorage.getItem(OWNER); }) === '1';
    $('#ownToggle').checked = !excluded;
    $('#ownNote').textContent = excluded ? 'Off: your visits from this browser are not recorded, so they don’t skew the numbers.' : 'On: this browser is recorded like any visitor.';
  }
  $$('#range button').forEach(function (b) {
    b.addEventListener('click', function () {
      S.days = Number(b.dataset.r); store(function () { localStorage.setItem(RANGE, String(S.days)); });
      paintRange(); load();
    });
  });
  $('#refresh').addEventListener('click', function () { load(); live(); });
  $('#ownToggle').addEventListener('change', function (e) { store(function () { localStorage.setItem(OWNER, e.target.checked ? '0' : '1'); }); paintOwn(); });
  $('#signOut').addEventListener('click', function () { signOut('Signed out on this browser.'); });
  $('#livePill').addEventListener('click', function () { S.filter = 'live'; S.offset = 0; loadVisits(); location.hash = 'visits'; });
  document.addEventListener('click', function (e) { var m = $('.menu'); if (m.open && !m.contains(e.target)) m.open = false; });

  function load(quiet) {
    if (S.loading) return;
    S.loading = true;
    $('#refresh').classList.add('spin');
    if (!quiet) status('Loading ' + periodName() + '…');
    api('report', windowQS()).then(function (r) {
      S.report = r; S.lastLoad = Date.now();
      render(r);
      status('Updated ' + fmtTime.format(new Date()) + ' · ' + periodName() + ', Israel time');
      S.offset = 0; loadVisits();
    }).catch(function (e) { if (e.message !== 'auth') status(e.message, true); })
      .then(function () { S.loading = false; $('#refresh').classList.remove('spin'); });
  }
  function live() {
    api('live').then(function (rows) {
      var p = $('#livePill');
      p.classList.toggle('on', rows.length > 0);
      $('span', p).textContent = rows.length === 1 ? '1 on the site now' : rows.length + ' on the site now';
      var box = $('#liveList');
      if (box) box.innerHTML = rows.length ? feedRows(rows.map(function (r) {
        return { id: r.id, icon: r.device === 'mobile' ? '📱' : '🖥', cls: 'live', t1: page(r.path), t2: deviceLabel(r) + ' · ' + place(r) + ' · from ' + r.source, when: dur((Date.now() - new Date(r.startedAt)) / 1000) + ' in' };
      })) : '<p class="empty">Nobody right now. Visitors show up here within seconds.</p>';
    }).catch(function () {});
  }

  // ---- Building blocks ---------------------------------------------------
  function card(title, body, sub, cls) {
    return '<div class="card' + (cls ? ' ' + cls : '') + '"><h3>' + esc(title) + (sub ? ' <small>' + sub + '</small>' : '') + '</h3>' + body + '</div>';
  }
  function rank(items, opts) {
    opts = opts || {};
    if (!items.length) return '<p class="empty">' + (opts.empty || 'Nothing yet.') + '</p>';
    var max = Math.max.apply(null, items.map(function (i) { return i.n; })) || 1;
    return '<ul class="rank">' + items.map(function (i) {
      return '<li' + (i.click ? ' class="click" data-act="' + esc(i.click) + '"' : '') + '><span class="lbl" title="' + esc(i.label + (i.sub ? ' · ' + i.sub : '')) + '"><bdi>' + esc(i.label) + '</bdi>' + (i.sub ? ' <small>· <bdi>' + esc(i.sub) + '</bdi></small>' : '') + '</span><span class="val">' + n(i.n) + (i.extra ? ' · ' + i.extra : '') +
        '</span><span class="track"><span class="fill' + (opts.s2 ? ' s2' : '') + '" style="width:' + Math.max(2, (i.n / max) * 100) + '%"></span></span></li>';
    }).join('') + '</ul>';
  }
  function objRank(o, label) { return Object.keys(o || {}).map(function (k) { return { label: label ? label(k) : k, n: o[k] }; }).sort(function (a, b) { return b.n - a.n; }); }
  function table(cols, rows, opts) {
    opts = opts || {};
    if (!rows.length) return '<p class="empty">' + (opts.empty || 'Nothing yet.') + '</p>';
    return '<div class="tbl-wrap"><table><thead><tr>' + cols.map(function (c) { return '<th' + (c.n ? ' class="n"' : '') + ' scope="col">' + esc(c.h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (r) {
        return '<tr' + (r._click ? ' class="click" data-act="' + esc(r._click) + '"' : '') + '>' + cols.map(function (c) { return '<td' + (c.n ? ' class="n"' : c.path ? ' class="path"' : '') + '>' + c.v(r) + '</td>'; }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>';
  }
  function feedRows(items) {
    return '<ul class="feed">' + items.map(function (i) {
      return '<li data-act="visit:' + esc(i.id) + '" tabindex="0" role="button"><span class="ic ' + esc(i.cls || '') + '" aria-hidden="true">' + i.icon + '</span><span class="tx"><span class="t1"><bdi>' + esc(i.t1) + '</bdi></span><span class="t2"><bdi>' + esc(i.t2) + '</bdi></span></span><span class="when">' + esc(i.when) + '</span></li>';
    }).join('') + '</ul>';
  }

  /** A bar chart: one series, one colour, a tooltip on every bar. */
  function bars(data, color, labelEvery) {
    if (!data.length) return '<p class="empty">Nothing yet.</p>';
    var W = 640, H = 150, L = 30, B = 22, T = 6;
    var max = Math.max.apply(null, data.map(function (d) { return d.v; }));
    var top = niceMax(max);
    var bw = (W - L) / data.length, gap = Math.min(6, bw * 0.25);
    var g = '';
    [0, 0.5, 1].forEach(function (f) {
      var y = T + (H - T - B) * (1 - f);
      g += '<line class="grid-l" x1="' + L + '" x2="' + W + '" y1="' + y + '" y2="' + y + '"/><text class="axis" x="' + (L - 6) + '" y="' + (y + 4) + '" text-anchor="end">' + n(Math.round(top * f)) + '</text>';
    });
    data.forEach(function (d, i) {
      var h = top ? ((H - T - B) * d.v) / top : 0, x = L + i * bw + gap / 2, y = H - B - h, w = Math.max(1, bw - gap);
      var r = Math.min(4, w / 2, h);
      if (d.v > 0) g += '<path class="bar" data-i="' + i + '" fill="' + color + '" d="M' + x + ',' + (H - B) + 'V' + (y + r) + 'Q' + x + ',' + y + ' ' + (x + r) + ',' + y + 'H' + (x + w - r) + 'Q' + (x + w) + ',' + y + ' ' + (x + w) + ',' + (y + r) + 'V' + (H - B) + 'Z"/>';
      if (i % labelEvery === 0) g += '<text class="axis" x="' + (x + w / 2) + '" y="' + (H - 6) + '" text-anchor="middle">' + esc(d.label) + '</text>';
      g += '<rect class="hit" data-i="' + i + '" x="' + (L + i * bw) + '" y="0" width="' + bw + '" height="' + H + '"/>';
    });
    var id = 'c' + Math.random().toString(36).slice(2);
    CHARTS[id] = data;
    return '<div class="chart" data-chart="' + id + '"><svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Bar chart">' + g + '</svg></div>';
  }
  var CHARTS = {};
  function niceMax(v) {
    // Small counts get an even top, so the middle gridline is a whole number.
    if (v <= 10) return Math.max(4, Math.ceil(v / 2) * 2);
    var p = Math.pow(10, Math.floor(Math.log10(v))), f = v / p;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
  }
  var tip = $('#tip');
  document.addEventListener('mousemove', function (e) {
    var hit = e.target.closest && e.target.closest('.chart .hit');
    $$('.chart.dim').forEach(function (c) { if (!hit || !c.contains(hit)) { c.classList.remove('dim'); $$('.bar.hot', c).forEach(function (b) { b.classList.remove('hot'); }); } });
    if (!hit) { tip.hidden = true; return; }
    var chart = hit.closest('.chart'), d = CHARTS[chart.dataset.chart][Number(hit.dataset.i)];
    chart.classList.add('dim');
    $$('.bar', chart).forEach(function (b) { b.classList.toggle('hot', b.dataset.i === hit.dataset.i); });
    tip.innerHTML = d.tip; tip.hidden = false;
    var x = Math.min(window.innerWidth - tip.offsetWidth - 10, e.clientX + 14), y = e.clientY - tip.offsetHeight - 12;
    tip.style.left = Math.max(10, x) + 'px'; tip.style.top = (y < 10 ? e.clientY + 18 : y) + 'px';
  }, { passive: true });

  // ---- The report --------------------------------------------------------
  function render(r) {
    CHARTS = {};
    var t = r.totals, p = r.prev;
    var html = '';

    // Overview
    html += '<section id="overview"><h2>Overview</h2><p class="sec-lead">' + esc(capital(periodName())) + ', compared with the ' + (S.days === 1 ? 'day' : S.days + ' days') + ' before.</p><div class="kpis">' +
      kpi('Visitors', n(t.visitors), delta(t.visitors, p.visitors), 'People, counted once per browser') +
      kpi('Leads', n(t.leadVisits), delta(t.leadVisits, p.leadVisits), 'Visits that pressed WhatsApp, email or call', true) +
      kpi('Lead rate', pct(t.leadVisits, t.visits), t.visits ? n(t.leadVisits) + ' of ' + n(t.visits) + ' visits' : 'No visits yet') +
      kpi('Visits', n(t.visits), delta(t.visits, p.visits)) +
      kpi('Time per visit', dur(t.avgSec), delta(t.avgSec, p.avgSec)) +
      kpi('Engaged', pct(t.engaged, t.visits), 'Stayed 15s+, scrolled half, or pressed something') +
      kpi('Returning', pct(t.returning, t.visits), n(t.returning) + ' visits from people who came before') +
      kpi('Pages seen', n(t.pageviews), t.visits ? (t.pageviews / t.visits).toFixed(1) + ' per visit' : '') +
      '</div>';
    var trend, leadTrend, every;
    if (S.days === 1) {
      var today = new Date(Date.now() + tzOffsetMin(new Date()) * 60000).getUTCDay();
      var hours = new Array(24).fill(0);
      (r.hours || []).forEach(function (h) { if (h.dow === today) hours[h.hour] = h.n; });
      var nowH = new Date(Date.now() + tzOffsetMin(new Date()) * 60000).getUTCHours();
      trend = hours.slice(0, nowH + 1).map(function (v, h) { return { v: v, label: pad(h), tip: '<b>' + pad(h) + ':00 to ' + pad(h) + ':59</b><div class="row"><span>Visits</span><b>' + n(v) + '</b></div>' }; });
      every = 3;
    } else {
      trend = r.daily.map(function (d) { var dt = new Date(d.day + 'T00:00:00Z'); return { v: d.visits, label: fmtDay.format(dt), tip: '<b>' + fmtDayLong.format(dt) + '</b><div class="row"><span>Visits</span><b>' + n(d.visits) + '</b></div><div class="row"><span>Visitors</span><b>' + n(d.visitors) + '</b></div><div class="row"><span>Leads</span><b>' + n(d.leads) + '</b></div>' }; });
      leadTrend = r.daily.map(function (d) { var dt = new Date(d.day + 'T00:00:00Z'); return { v: d.leads, label: fmtDay.format(dt), tip: '<b>' + fmtDayLong.format(dt) + '</b><div class="row"><span>Leads</span><b>' + n(d.leads) + '</b></div>' }; });
      every = S.days <= 7 ? 1 : S.days <= 30 ? 5 : 14;
    }
    html += '<div class="grid g2" style="margin-top:14px">' +
      card(S.days === 1 ? 'Visits by hour, today' : 'Visits per day', bars(trend, 'var(--s1)', every)) +
      (leadTrend ? card('Leads per day', bars(leadTrend, 'var(--s2)', every), 'visits that pressed WhatsApp, email or call') : card('On the site now', '<div id="liveList"><p class="empty">Checking…</p></div>')) +
      '</div>';
    if (leadTrend) html += '<div class="grid" style="margin-top:14px">' + card('On the site now', '<div id="liveList"><p class="empty">Checking…</p></div>', 'refreshes every 20 seconds') + '</div>';
    html += '</section>';

    // Leads
    var lt = r.leadTypes || {};
    html += '<section id="leads"><h2>Leads</h2><p class="sec-lead">Every press that opened a conversation with you. Press one to see the whole visit that led to it.</p><div class="grid g2">' +
      card('Who reached out', '<div class="types">' + ['whatsapp', 'email', 'phone'].map(function (k) { return '<div class="type"><div class="k">' + LEAD_NAMES[k] + '</div><div class="v">' + n(lt[k] || 0) + '</div></div>'; }).join('') + '</div>' +
        (r.leadList.length ? feedRows(r.leadList.map(function (l) {
          return { id: l.session, icon: l.type === 'email' ? '✉' : l.type === 'phone' ? '☎' : '💬', cls: l.type, t1: (LEAD_NAMES[l.type] || l.type) + ' from ' + page(l.path), t2: deviceLabel(l) + ' · ' + place(l) + ' · came from ' + l.source, when: ago(l.at) };
        })) : '<p class="empty">No leads in ' + esc(periodName()) + ' yet. When someone presses WhatsApp, email or call, it shows here.</p>')) +
      card('Where the press happened', rank(r.leadPages.map(function (x) { return { label: LEAD_NAMES[x.type] || x.type, sub: page(x.path), n: x.count }; }), { s2: true, empty: 'No leads yet.' })) +
      '</div></section>';

    // Sources
    html += '<section id="sources"><h2>Sources</h2><p class="sec-lead">Where visits came from, and which sources bring people who reach out.</p><div class="grid g2">' +
      card('Sources', table([
        { h: 'Source', v: function (x) { return esc(x.name); } },
        { h: 'Visits', n: 1, v: function (x) { return n(x.visits); } },
        { h: 'Leads', n: 1, v: function (x) { return n(x.leads); } },
        { h: 'Lead rate', n: 1, v: function (x) { return pct(x.leads, x.visits); } },
        { h: 'Avg time', n: 1, v: function (x) { return dur(x.avgSec); } }
      ], r.sources, { empty: 'No visits yet.' })) +
      card('First page of the visit', table([
        { h: 'Landing page', path: 1, v: function (x) { return esc(page(x.path)); } },
        { h: 'Visits', n: 1, v: function (x) { return n(x.visits); } },
        { h: 'Leads', n: 1, v: function (x) { return n(x.leads); } }
      ], r.landing)) +
      (r.campaigns.length ? card('Campaigns (links with utm_ tags)', table([
        { h: 'Source', v: function (x) { return esc(x.source || '-'); } }, { h: 'Medium', v: function (x) { return esc(x.medium || '-'); } }, { h: 'Campaign', v: function (x) { return esc(x.campaign || '-'); } },
        { h: 'Visits', n: 1, v: function (x) { return n(x.visits); } }, { h: 'Leads', n: 1, v: function (x) { return n(x.leads); } }
      ], r.campaigns)) : card('Campaigns', '<p class="empty">No tagged links yet. Add <code>?utm_source=instagram&amp;utm_campaign=bio</code> to a link you share, and its visits show up here by name.</p>')) +
      card('Opened inside an app', rank(objRank(r.inApp), { empty: 'Nobody opened the site from inside an app’s browser.' })) +
      '</div></section>';

    // Pages
    html += '<section id="pages"><h2>Pages</h2><p class="sec-lead">What people read, how far, and where they leave.</p><div class="grid">' +
      card('Pages', table([
        { h: 'Page', path: 1, v: function (x) { return '<span title="' + esc(x.path) + '">' + esc(page(x.path)) + '</span>'; } },
        { h: 'Views', n: 1, v: function (x) { return n(x.views); } },
        { h: 'Visits', n: 1, v: function (x) { return n(x.visits); } },
        { h: 'Time on page', n: 1, v: function (x) { return dur(x.avgMs / 1000); } },
        { h: 'Read depth', n: 1, v: function (x) { return '<span class="mini"><i style="width:' + x.avgDepth + '%"></i></span>' + x.avgDepth + '%'; } },
        { h: 'Left here', n: 1, v: function (x) { return pct(x.exits, x.visits); } },
        { h: 'Leads', n: 1, v: function (x) { return n(x.leads); } }
      ], r.pages)) + '</div><div class="grid g2" style="margin-top:14px">' +
      card('Projects opened on the homepage', rank(r.projects.map(function (x) { return { label: PROJECTS[x.project] || x.project, n: x.opens, extra: n(x.visits) + ' visits' }; }), { empty: 'No project cards opened yet.' })) +
      card('Case studies read', rank(r.caseStudies.map(function (x) { return { label: x.path.replace(/^\/(he|en)\/work\//, '') + ' (' + x.path.slice(1, 3) + ')', n: x.views }; }), { empty: 'No case study pages opened yet.' })) +
      card('How far down people get', reach(r.scroll), 'share of visits to each page') +
      card('Most pressed', rank(r.clicks.slice(0, 15).map(function (x) { return { label: x.name || x.target, sub: page(x.path) + (x.out ? ', ' + (OUT_NAMES[x.out] || x.out) : ''), n: x.count }; }), { empty: 'No presses yet.' })) +
      '</div><div class="grid" style="margin-top:14px">' + card('Where on the screen people press', tapControls(r) + '<div id="tapBox"></div>', 'screen position at the moment of the press') + '</div></section>';

    // Visitors
    var dv = r.devices || {};
    html += '<section id="people"><h2>Visitors</h2><p class="sec-lead">What they use, where they are, and which language they read in.</p><div class="grid g3">' +
      card('Devices', rank([['mobile', 'Phone'], ['desktop', 'Computer'], ['tablet', 'Tablet']].filter(function (d) { return dv[d[0]]; }).map(function (d) { return { label: d[1], n: dv[d[0]], extra: pct(dv[d[0]], t.visits) }; }))) +
      card('Phone models', rank(r.models.map(function (x) { return { label: x.name, n: x.n }; }), { empty: 'Only Android phones in Chrome tell their model; iPhones never do.' })) +
      card('Systems', rank(r.os.map(function (x) { return { label: x.name, n: x.n }; }))) +
      card('Browsers', rank(r.browsers.map(function (x) { return { label: x.name, n: x.n }; }))) +
      card('Countries', rank(r.countries.map(function (x) { return { label: regionName(x.name), n: x.n, extra: x.leads ? n(x.leads) + (x.leads === 1 ? ' lead' : ' leads') : '' }; }))) +
      card('Cities', rank(r.cities.map(function (x) { return { label: x.name + ', ' + x.country, n: x.n }; }), { empty: 'No cities yet.' })) +
      card('Site language shown', rank(objRank(r.locale, function (k) { return { he: 'Hebrew', en: 'English', ru: 'Russian' }[k] || k; }))) +
      card('Phone or computer language', rank(r.languages.map(function (x) { return { label: x.name, n: x.n }; }))) +
      card('Connection', rank(objRank(r.net, function (k) { return k.toUpperCase(); }), { empty: 'Only Chrome reports the connection type.' })) +
      '</div><div class="grid" style="margin-top:14px">' + card('When they visit', heat(r.hours), 'Israel time, by weekday and hour') + '</div></section>';

    // Speed
    html += '<section id="speed"><h2>Speed</h2><p class="sec-lead">How fast the site is on visitors’ own devices. Slowest quarter of visits (75th percentile), the way Google measures it.</p><div class="grid g2">' +
      (r.perf.length ? r.perf.map(function (x) { return card(x.device === 'mobile' ? 'On phones' : x.device === 'tablet' ? 'On tablets' : 'On computers', vitals(x), n(x.n) + ' pages measured'); }).join('') : card('Speed', '<p class="empty">No measurements yet. They arrive as people leave pages.</p>')) +
      (r.perfPages.length ? card('By page', table([
        { h: 'Page', path: 1, v: function (x) { return esc(page(x.path)); } },
        { h: 'Main content', n: 1, v: function (x) { return ms(x.lcp); } },
        { h: 'Press reaction', n: 1, v: function (x) { return ms(x.inp); } },
        { h: 'Measured', n: 1, v: function (x) { return n(x.n); } }
      ], r.perfPages)) : '') +
      '</div></section>';

    // Friction
    html += '<section id="friction"><h2>Friction</h2><p class="sec-lead">Signs that something annoyed or confused someone.</p><div class="grid g2">' +
      card('Pressed again and again', rank(r.rage.map(function (x) { return { label: x.name || x.target || 'Something', sub: page(x.path), n: x.n }; }), { empty: 'Nobody pressed the same spot 3 times in a second. Good.' }), '3 presses in a second') +
      card('Pressed something that does nothing', rank(r.dead.map(function (x) { return { label: x.name || x.target || 'Text', sub: page(x.path), n: x.n }; }), { empty: 'No presses on things that aren’t buttons or links.' }), 'they expected it to react') +
      card('Script errors', r.errors.length ? table([
        { h: 'Error', v: function (x) { return '<bdi>' + esc(x.name) + '</bdi>'; } }, { h: 'Page', path: 1, v: function (x) { return esc(page(x.path)); } },
        { h: 'Visits', n: 1, v: function (x) { return n(x.visits); } }, { h: 'Last', n: 1, v: function (x) { return esc(ago(x.last)); } }
      ], r.errors) : '<p class="empty">No errors in visitors’ browsers.</p>') +
      card('Text people copied', rank(r.copies.map(function (x) { return { label: '“' + x.text + '”', sub: page(x.path), n: x.n }; }), { empty: 'Nobody copied text from the site.' }), r.offline ? n(r.offline) + ' times a connection dropped' : '') +
      '</div></section>';

    // Visits
    html += '<section id="visits"><h2>Visits</h2><p class="sec-lead">Every visit, newest first. Open one to see the full path, presses and pointer replay.</p><div class="card">' +
      '<div class="chips" role="group" aria-label="Show">' + [['all', 'All'], ['leads', 'Leads'], ['returning', 'Came back'], ['live', 'Live now'], ['mobile', 'Phone'], ['desktop', 'Computer']].map(function (c) {
        return '<button type="button" data-filter="' + c[0] + '" aria-pressed="' + (S.filter === c[0]) + '">' + c[1] + '</button>';
      }).join('') + '</div><div id="visitList"><p class="empty">Loading visits…</p></div></div></section>';

    $('#main').innerHTML = html;
    live();
    loadTaps();
    spy();
  }
  function capital(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function pad(h) { return (h < 10 ? '0' : '') + h; }
  function kpi(k, v, d, title, hero) {
    return '<div class="kpi' + (hero ? ' hero' : '') + '"' + (title ? ' title="' + esc(title) + '"' : '') + '><p class="k">' + esc(k) + '</p><p class="v">' + v + '</p><p class="d">' + d + '</p></div>';
  }
  function reach(rows) {
    if (!rows.length) return '<p class="empty">Nothing yet.</p>';
    return '<div class="reach">' + rows.slice(0, 6).map(function (x) {
      return '<div class="reach-row"><div class="p"><span>' + esc(page(x.path)) + '</span><span class="val">' + n(x.visits) + ' visits</span></div><div class="reach-bars">' +
        ['d25', 'd50', 'd75', 'd100'].map(function (k, i) {
          var v = x.visits ? Math.round((x[k] / x.visits) * 100) : 0;
          return '<div title="' + (i + 1) * 25 + '% of the page: ' + v + '% of visits"><i style="width:' + v + '%"></i><span>' + (i + 1) * 25 + '% · ' + v + '%</span></div>';
        }).join('') + '</div></div>';
    }).join('') + '</div>';
  }
  function heat(hours) {
    var grid = {}, max = 0;
    (hours || []).forEach(function (h) { grid[h.dow + '-' + h.hour] = h.n; if (h.n > max) max = h.n; });
    var days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], steps = ['var(--seq0)', 'var(--seq1)', 'var(--seq2)', 'var(--seq3)', 'var(--seq4)', 'var(--seq5)'];
    var out = '<div class="heat"><span></span>';
    for (var h = 0; h < 24; h++) out += '<span class="h">' + pad(h) + '</span>';
    days.forEach(function (d, i) {
      out += '<span class="dl">' + d + '</span>';
      for (var h2 = 0; h2 < 24; h2++) {
        var v = grid[i + '-' + h2] || 0, s = v && max ? Math.min(5, 1 + Math.floor((v / max) * 4.999)) : 0;
        out += '<span class="c" style="background:' + steps[s] + '" title="' + d + ' ' + pad(h2) + ':00 · ' + v + ' visits"></span>';
      }
    });
    return out + '</div><div class="scale">Fewer<i style="background:var(--seq1)"></i><i style="background:var(--seq2)"></i><i style="background:var(--seq3)"></i><i style="background:var(--seq4)"></i><i style="background:var(--seq5)"></i>More · busiest hour: ' + n(max) + ' visits</div>';
  }
  function vitals(x) {
    function v(k, val, show, good, poor, what) {
      var st = val == null ? '' : val <= good ? 'good' : val <= poor ? 'warn' : 'bad';
      var word = { good: 'Good', warn: 'Needs work', bad: 'Slow' }[st] || 'Not measured';
      return '<div class="vital" title="' + esc(what) + '"><div class="k">' + k + '</div><div class="v">' + show + '</div><div class="s">' + (st ? '<span class="dot st-' + st + '"></span>' : '') + word + '</div></div>';
    }
    return '<div class="vitals">' +
      v('Main content shows', x.lcp, ms(x.lcp), 2500, 4000, 'Largest Contentful Paint: when the biggest thing on the screen appears. Google: good under 2.5s.') +
      v('Reacts to a press', x.inp, ms(x.inp), 200, 500, 'Interaction to Next Paint: the slowest response to a press. Google: good under 200ms.') +
      v('Layout jumps', x.cls, x.cls == null ? '-' : x.cls.toFixed(2), 0.1, 0.25, 'Cumulative Layout Shift: how much things jump while loading. Google: good under 0.1.') +
      v('Server answers', x.ttfb, ms(x.ttfb), 800, 1800, 'Time to First Byte: how long until the first byte arrives. Good under 0.8s.') + '</div>';
  }

  // ---- Tap map -----------------------------------------------------------
  function tapControls(r) {
    var paths = r.pages.map(function (p) { return p.path; });
    if (paths.indexOf(S.tapPath) < 0) S.tapPath = paths[0] || '/';
    return '<div class="tap-ctl"><select id="tapPath" aria-label="Page">' + paths.map(function (p) { return '<option value="' + esc(p) + '"' + (p === S.tapPath ? ' selected' : '') + '>' + esc(page(p)) + '</option>'; }).join('') +
      '</select><select id="tapDevice" aria-label="Device"><option value="">All devices (drawn as phone)</option><option value="mobile"' + (S.tapDevice === 'mobile' ? ' selected' : '') + '>Phones</option><option value="desktop"' + (S.tapDevice === 'desktop' ? ' selected' : '') + '>Computers</option><option value="tablet"' + (S.tapDevice === 'tablet' ? ' selected' : '') + '>Tablets</option></select></div>';
  }
  function loadTaps() {
    var box = $('#tapBox');
    if (!box) return;
    box.innerHTML = '<p class="empty">Loading…</p>';
    api('taps', windowQS() + '&path=' + encodeURIComponent(S.tapPath) + '&device=' + encodeURIComponent(S.tapDevice)).then(function (pts) {
      var cls = S.tapDevice === 'desktop' || S.tapDevice === 'tablet' ? S.tapDevice : 'mobile';
      var rage = 0, dead = 0;
      box.innerHTML = '<div class="tapframe ' + cls + '">' + pts.map(function (p) {
        if (p[2]) rage++; else if (p[3]) dead++;
        return '<i class="' + (p[2] ? 'rage' : p[3] ? 'dead' : '') + '" style="left:' + p[0] * 100 + '%;top:' + p[1] * 100 + '%" title="' + esc(p[4] || '') + '"></i>';
      }).join('') + '</div><p class="tap-note">' + n(pts.length) + ' presses on ' + esc(page(S.tapPath)) + '. <span class="legend" style="display:inline-flex;margin:0 0 0 6px"><span><i style="background:rgba(57,135,229,.8)"></i>press</span><span><i style="background:rgba(250,178,25,.9)"></i>on nothing (' + dead + ')</span><span><i style="background:rgba(208,59,59,.9)"></i>pressed again and again (' + rage + ')</span></span></p>';
    }).catch(function (e) { if (e.message !== 'auth') box.innerHTML = '<p class="empty">' + esc(e.message) + '</p>'; });
  }
  document.addEventListener('change', function (e) {
    if (e.target.id === 'tapPath') { S.tapPath = e.target.value; loadTaps(); }
    if (e.target.id === 'tapDevice') { S.tapDevice = e.target.value; loadTaps(); }
  });

  // ---- Visits list -------------------------------------------------------
  function loadVisits(more) {
    var box = $('#visitList');
    if (!box) return;
    $$('.chips button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.filter === S.filter)); });
    if (!more) box.innerHTML = '<p class="empty">Loading visits…</p>';
    api('visits', windowQS() + '&filter=' + S.filter + '&limit=50&offset=' + S.offset).then(function (r) {
      S.visits = more ? S.visits.concat(r.rows) : r.rows; S.total = r.total;
      box.innerHTML = table([
        { h: 'When', v: function (x) { return esc(when(x.startedAt)) + (x.live ? ' <span class="pill live">live</span>' : ''); } },
        { h: 'From', v: function (x) { return '<span class="src">' + esc(x.source) + '</span>'; } },
        { h: 'Path', path: 1, v: function (x) { return esc(page(x.landing)) + (x.path && x.path !== x.landing ? ' <small>→ ' + esc(page(x.path)) + '</small>' : ''); } },
        { h: 'Pages', n: 1, v: function (x) { return n(x.pages); } },
        { h: 'Time', n: 1, v: function (x) { return dur(x.secs); } },
        { h: 'Device', v: function (x) { return esc(deviceLabel(x)); } },
        { h: 'Place', v: function (x) { return esc(place(x)); } },
        { h: '', v: function (x) { return (x.lead ? '<span class="pill lead">lead</span> ' : '') + (x.nth > 1 ? '<span class="pill ret">visit ' + x.nth + '</span>' : ''); } }
      ], S.visits.map(function (x) { x._click = 'visit:' + x.id; return x; }), { empty: S.filter === 'all' ? 'No visits in ' + periodName() + ' yet.' : 'No visits match this filter in ' + periodName() + '.' }) +
        (S.visits.length < S.total ? '<button type="button" class="more" id="moreVisits">Show more (' + n(S.total - S.visits.length) + ' left)</button>' : S.total ? '<p class="empty" style="text-align:center">' + (S.total === 1 ? 'That is the only visit.' : 'All ' + n(S.total) + ' visits shown.') + '</p>' : '');
    }).catch(function (e) { if (e.message !== 'auth') box.innerHTML = '<p class="empty">' + esc(e.message) + '</p>'; });
  }
  document.addEventListener('click', function (e) {
    var f = e.target.closest('[data-filter]');
    if (f) { S.filter = f.dataset.filter; S.offset = 0; loadVisits(); return; }
    if (e.target.id === 'moreVisits') { S.offset = S.visits.length; e.target.textContent = 'Loading…'; loadVisits(true); return; }
    var a = e.target.closest('[data-act]');
    if (a && a.dataset.act.indexOf('visit:') === 0) openVisit(a.dataset.act.slice(6));
  });
  document.addEventListener('keydown', function (e) {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.feed li[data-act]')) { e.preventDefault(); openVisit(e.target.dataset.act.slice(6)); }
    if (e.key === 'Escape' && $('#drawer').classList.contains('on')) closeVisit();
  });

  // Highlight the section in view.
  function spy() {
    if (!('IntersectionObserver' in window)) return;
    var links = $$('.sub a');
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (en) { if (en.isIntersecting) links.forEach(function (l) { l.classList.toggle('on', l.getAttribute('href') === '#' + en.target.id); }); });
    }, { rootMargin: '-40% 0px -55% 0px' });
    $$('main section').forEach(function (s) { io.observe(s); });
  }

  // ---- One visit ---------------------------------------------------------
  var lastFocus = null, replayStop = null;
  function openVisit(id) {
    lastFocus = document.activeElement;
    var d = $('#drawer');
    d.classList.add('on'); d.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    $('#dTitle').textContent = 'Loading…'; $('#dEyebrow').textContent = 'Visit'; $('#dBody').innerHTML = '';
    if (location.hash !== '#visit=' + id) history.replaceState(null, '', '#visit=' + id);
    setTimeout(function () { $('.drawer-panel').focus(); }, 50);
    api('visit', 'id=' + encodeURIComponent(id)).then(function (v) { renderVisit(v); })
      .catch(function (e) { if (e.message !== 'auth') { $('#dTitle').textContent = 'Could not open this visit'; $('#dBody').innerHTML = '<p class="empty">' + esc(e.message) + '</p>'; } });
  }
  function closeVisit() {
    if (replayStop) replayStop();
    var d = $('#drawer');
    d.classList.remove('on'); d.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    if (/^#visit=/.test(location.hash)) history.replaceState(null, '', location.pathname);
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  $$('#drawer [data-close]').forEach(function (b) { b.addEventListener('click', closeVisit); });

  function renderVisit(v) {
    var s = v.session, ev = v.events, tr = s.traits || {};
    var secs = (new Date(s.last_seen_at) - new Date(s.started_at)) / 1000;
    var leads = ev.filter(function (e) { return e.type === 'click' && e.value && LEAD_NAMES[e.value.out]; });
    var nth = v.history.length - v.history.findIndex(function (h) { return h.id === s.id; });
    $('#dEyebrow').textContent = (leads.length ? 'Lead · ' : '') + (nth > 1 ? 'Visit ' + nth + ' from this person' : 'First visit') + (tr.env ? ' · ' + tr.env + ' deployment' : '');
    $('#dTitle').textContent = when(s.started_at) + ' · ' + dur(secs);
    var f = [
      ['Came from', s.source + (s.referrer && s.source.indexOf(s.referrer) < 0 ? ' (' + s.referrer + ')' : '')],
      ['First page', page(s.landing_path)],
      ['Pages seen', n(s.pageviews)],
      ['Device', deviceLabel({ device: s.device, model: s.model, os: s.os })],
      ['System', [s.os, tr.osVersion].filter(Boolean).join(' ') || 'Unknown'],
      ['Browser', [s.browser, tr.browserVersion].filter(Boolean).join(' ') + (s.in_app ? ' inside ' + s.in_app : '') || 'Unknown'],
      ['Screen', (tr.screen || '?') + (s.viewport_w ? ' · window ' + s.viewport_w + '×' + s.viewport_h : '') + (tr.dpr ? ' · ×' + tr.dpr : '')],
      ['Place', [s.city, s.region, s.country ? regionName(s.country) : ''].filter(Boolean).join(', ') || 'Unknown'],
      ['Network address', s.ip || 'Not recorded'],
      ['Languages', tr.languages || '-'],
      ['Time zone', tr.timezone || '-'],
      ['Connection', [tr.net && tr.net.toUpperCase(), tr.downlinkMbps && tr.downlinkMbps + ' Mbps', tr.rttMs && tr.rttMs + 'ms'].filter(Boolean).join(' · ') || '-'],
      ['Device power', [tr.cores && tr.cores + ' cores', tr.memoryGb && tr.memoryGb + ' GB memory'].filter(Boolean).join(' · ') || '-'],
      ['Preferences', [tr.dark ? 'Dark mode' : 'Light mode', tr.reducedMotion && 'Reduced motion', tr.saveData && 'Data saver'].filter(Boolean).join(' · ')],
      ['Campaign', [s.utm_source, s.utm_medium, s.utm_campaign].filter(Boolean).join(' / ') || (s.ad_click ? 'Paid ad (' + s.ad_click + ')' : '-')],
      ['Same network', v.peers ? n(v.peers) + ' other visitor' + (v.peers > 1 ? 's' : '') + ' share this address' : 'No other visitors']
    ];
    var html = '<dl class="facts">' + f.map(function (x) { return '<div><dt>' + esc(x[0]) + '</dt><dd>' + esc(x[1]) + '</dd></div>'; }).join('') + '</dl>';
    html += replayBox(s, ev);
    html += '<h3>What happened</h3>' + timeline(ev, s);
    if (v.history.length > 1) {
      html += '<h3>All visits from this person</h3><ul class="hist">' + v.history.map(function (h) {
        return '<li' + (h.id === s.id ? ' class="cur"' : ' data-act="visit:' + esc(h.id) + '" tabindex="0"') + '><span>' + esc(when(h.startedAt)) + (h.id === s.id ? ' · this one' : '') + '</span><span class="val">' + esc(h.source) + ' · ' + n(h.pages) + ' pages · ' + dur(h.secs) + '</span></li>';
      }).join('') + '</ul>';
    }
    $('#dBody').innerHTML = html;
    $('#dBody').scrollTop = 0;
    setupReplay(s, ev);
  }

  // A visitor's own words inside a sentence: quoted and isolated, so Hebrew stays in order.
  function Q(t) { return '\u0001' + String(t).replace(/[\u0000-\u001f]/g, ' ') + '\u0002'; }
  function quoted(t) { return esc(t).replace(/\u0001/g, '“<bdi>').replace(/\u0002/g, '</bdi>”'); }
  function timeline(ev, s) {
    var t0 = new Date(s.started_at).getTime();
    var items = [];
    ev.forEach(function (e) {
      var val = e.value || {}, icon = '•', cls = '', what = '', sub = '';
      switch (e.type) {
        case 'page': icon = '↘'; cls = 'page'; what = 'Opened ' + page(e.path); sub = val.resumed ? 'came back to the tab' : ''; break;
        case 'leave': icon = '↗'; what = 'Left ' + page(e.path) + ' after ' + dur(val.ms / 1000); sub = 'saw ' + (val.depth || 0) + '% of the page'; break;
        case 'click':
          if (val.out && LEAD_NAMES[val.out]) { icon = val.out === 'email' ? '✉' : val.out === 'phone' ? '☎' : '💬'; cls = 'lead'; what = 'Pressed ' + Q(e.name || 'link') + ', ' + OUT_NAMES[val.out]; }
          else { icon = '◉'; what = 'Pressed ' + Q(e.name || e.target || 'something') + (val.out ? ', ' + (OUT_NAMES[val.out] || val.out) : ''); sub = val.dead ? 'nothing happens there' : e.target; }
          break;
        case 'rage': icon = '!'; cls = 'bad'; what = 'Pressed ' + Q(e.name || 'the same spot') + ' again and again'; break;
        case 'scroll': icon = '↓'; what = 'Scrolled to ' + e.depth + '%'; break;
        case 'focus': icon = '⌨'; what = 'Clicked into the field ' + Q(e.name); break;
        case 'submit': icon = '✓'; what = 'Sent the form ' + Q(e.name || 'form'); break;
        case 'error': icon = '!'; cls = 'bad'; what = 'Script error'; sub = e.name; break;
        case 'hidden': icon = '◐'; what = 'Switched away from the tab'; break;
        case 'visible': icon = '◑'; what = 'Came back to the tab'; break;
        case 'resize': icon = '⤢'; what = 'Window changed to ' + val.w + '×' + val.h; break;
        case 'copy': icon = '⧉'; what = 'Copied ' + Q(e.name); break;
        case 'net': icon = e.name === 'offline' ? '⚠' : '↺'; cls = e.name === 'offline' ? 'bad' : ''; what = e.name === 'offline' ? 'Lost the connection' : 'Connection back'; break;
        case 'perf': icon = '⏱'; what = 'Speed on ' + page(e.path); sub = [val.lcp != null && 'main content ' + ms(val.lcp), val.inp != null && 'press reaction ' + ms(val.inp), val.ttfb != null && 'server ' + ms(val.ttfb), val.cls != null && 'jumps ' + (val.cls / 1000).toFixed(2)].filter(Boolean).join(' · '); break;
        case 'custom':
          icon = '★';
          if (e.name === 'lang_switch') what = 'Switched the language from ' + String(val.from || '?').toUpperCase() + ' to ' + String(val.to || '?').toUpperCase();
          else if (e.name === 'project_open') what = 'Opened the ' + (PROJECTS[val.project] || val.project) + ' project';
          else if (e.name === 'sound_toggle') what = 'Turned sound ' + (val.on ? 'on' : 'off');
          else what = e.name;
          break;
        case 'move': return;
        default: what = e.type;
      }
      items.push('<li class="' + cls + '"><span class="b" aria-hidden="true">' + esc(icon) + '</span><span class="w">' + quoted(what) + (sub ? '<small><bdi>' + esc(sub) + '</bdi></small>' : '') + '</span><span class="at">+' + dur((new Date(e.at).getTime() - t0) / 1000) + '</span></li>');
    });
    var moves = ev.filter(function (e) { return e.type === 'move'; }).length;
    return items.length ? '<ul class="tl">' + items.join('') + '</ul>' + (moves ? '<p class="empty">' + n(moves) + ' stretches of pointer movement are in the replay above.</p>' : '') : '<p class="empty">Nothing recorded in this visit.</p>';
  }

  // ---- Pointer replay ----------------------------------------------------
  function replayBox(s, ev) {
    var pages = [];
    ev.forEach(function (e) { if ((e.type === 'move' || e.type === 'click') && pages.indexOf(e.path) < 0) pages.push(e.path); });
    if (!pages.length) return '';
    return '<div class="replay"><div class="replay-ctl"><strong>Pointer replay</strong><select id="rpPage" aria-label="Page">' + pages.map(function (p) { return '<option value="' + esc(p) + '">' + esc(page(p)) + '</option>'; }).join('') +
      '</select><button type="button" id="rpPlay">▶ Play</button><span id="rpInfo"></span></div><canvas id="rpCanvas" aria-label="Pointer path and presses on this page"></canvas></div>';
  }
  function setupReplay(s, ev) {
    var c = $('#rpCanvas');
    if (!c) return;
    var vw = s.viewport_w || 390, vh = s.viewport_h || 844;
    var maxW = Math.min(660, $('#dBody').clientWidth - 30), maxH = 420;
    var scale = Math.min(maxW / vw, maxH / vh);
    var dpr = window.devicePixelRatio || 1;
    c.style.width = Math.round(vw * scale) + 'px'; c.style.height = Math.round(vh * scale) + 'px';
    c.width = Math.round(vw * scale * dpr); c.height = Math.round(vh * scale * dpr);
    var ctx = c.getContext('2d');
    var W = c.width, H = c.height;

    function track(path) {
      // Each move event holds samples that ended when it was sent; spread them back from there.
      var pts = [];
      ev.forEach(function (e) {
        if (e.path !== path) return;
        var at = new Date(e.at).getTime();
        if (e.type === 'move' && e.value && Array.isArray(e.value.p)) {
          var total = e.value.p.reduce(function (a, q) { return a + (q[2] || 0); }, 0), t = at - total;
          e.value.p.forEach(function (q) { t += q[2] || 0; pts.push({ t: t, x: q[0], y: q[1] }); });
        } else if ((e.type === 'click' || e.type === 'rage') && e.x != null) pts.push({ t: at, x: e.x, y: e.y, click: e.type === 'rage' ? 'rage' : e.value && e.value.out && LEAD_NAMES[e.value.out] ? 'lead' : 'click', name: e.name });
      });
      pts.sort(function (a, b) { return a.t - b.t; });
      return pts;
    }
    function draw(pts, upto) {
      ctx.clearRect(0, 0, W, H);
      ctx.lineWidth = 2 * dpr; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      var prev = null, shown = 0;
      for (var i = 0; i < pts.length && i <= upto; i++) {
        var p = pts[i], x = p.x * W, y = p.y * H;
        if (!p.click) {
          if (prev) { ctx.strokeStyle = 'rgba(57,135,229,' + (0.25 + 0.6 * (i / Math.max(1, upto))) + ')'; ctx.beginPath(); ctx.moveTo(prev[0], prev[1]); ctx.lineTo(x, y); ctx.stroke(); }
          prev = [x, y];
        } else {
          ctx.fillStyle = p.click === 'lead' ? '#d95926' : p.click === 'rage' ? '#d03b3b' : '#EFE6D6';
          ctx.beginPath(); ctx.arc(x, y, 7 * dpr, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = '#071A2B'; ctx.lineWidth = 2 * dpr; ctx.stroke(); ctx.lineWidth = 2 * dpr;
          shown++;
        }
      }
      if (prev && upto < pts.length) { ctx.fillStyle = '#6FD6C9'; ctx.beginPath(); ctx.arc(prev[0], prev[1], 5 * dpr, 0, Math.PI * 2); ctx.fill(); }
      return shown;
    }
    var pts = track($('#rpPage').value);
    function still() {
      var clicks = draw(pts, pts.length);
      $('#rpInfo').textContent = pts.length ? n(clicks) + ' presses, ' + n(pts.length - clicks) + ' pointer points' : 'No pointer movement on this page (phones move by scrolling, not a pointer).';
    }
    still();
    var raf = 0;
    replayStop = function () { cancelAnimationFrame(raf); raf = 0; $('#rpPlay') && ($('#rpPlay').textContent = '▶ Play'); };
    $('#rpPage').addEventListener('change', function () { replayStop(); pts = track(this.value); still(); });
    $('#rpPlay').addEventListener('click', function () {
      if (raf) { replayStop(); still(); return; }
      if (pts.length < 2) return;
      this.textContent = '■ Stop';
      // Real time, but long pauses squeezed to half a second.
      var tl = [0];
      for (var i = 1; i < pts.length; i++) tl.push(tl[i - 1] + Math.min(500, Math.max(0, pts[i].t - pts[i - 1].t)));
      var begin = performance.now();
      var step = function (now) {
        var el = now - begin, k = 0;
        while (k < tl.length - 1 && tl[k + 1] <= el) k++;
        draw(pts, k);
        $('#rpInfo').textContent = dur(el / 1000) + ' / ' + dur(tl[tl.length - 1] / 1000) + ' (pauses shortened)';
        if (k >= pts.length - 1) { raf = 0; $('#rpPlay').textContent = '▶ Play'; still(); return; }
        raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    });
  }

  // ---- Boot --------------------------------------------------------------
  var fromHash = /(?:^#|&)k=([A-Za-z0-9_-]{20,80})/.exec(location.hash);
  if (fromHash) { history.replaceState(null, '', location.pathname); tryKey(fromHash[1]); }
  else {
    var saved = store(function () { return localStorage.getItem(KEY); });
    if (saved) { S.key = saved; start(); } else showLogin();
  }
})();
