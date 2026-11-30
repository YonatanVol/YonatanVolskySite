/* yonatanvolsky.com */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine = matchMedia('(hover:hover) and (pointer:fine)').matches;
  const mobile = () => innerWidth <= 720;
  gsap.registerPlugin(ScrollTrigger);

  /* ---------------- language ---------------- */
  const qs = new URLSearchParams(location.search);
  const fromUrl = qs.get('lang');
  let saved = null; try { saved = localStorage.getItem('yv-lang'); } catch (e) {}
  const browser = (navigator.language || 'en').slice(0, 2);
  let lang = ['en', 'he', 'ru'].includes(fromUrl) ? fromUrl : ['en', 'he', 'ru'].includes(saved) ? saved : (['he', 'ru'].includes(browser) ? browser : 'en');
  const t = k => I18N[lang][k] ?? I18N.en[k] ?? '';
  const D = () => DETAILS[lang] || DETAILS.en;
  var soundOn = false;
  const NAMES = { en: ['Yonatan', 'Volsky'], he: ['יונתן', 'וולסקי'], ru: ['Йонатан', 'Вольский'] };

  function applyText(scramble) {
    const d = I18N[lang];
    $$('[data-i]').forEach(el => {
      const v = d[el.dataset.i]; if (v == null) return;
      if (scramble && el.closest('.statement, .hero-name') == null && !reduce) scrambleTo(el, v);
      else el.textContent = v;
    });
  }
  function render(scramble) {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'he' ? 'rtl' : 'ltr';
    document.title = 'Yonik AI Labs · ' + (lang === 'he' ? 'יונתן וולסקי' : lang === 'ru' ? 'Йонатан Вольский' : 'Yonatan Volsky');
    applyText(scramble);
    $$('[data-page]').forEach(a => { a.href = `/${lang === 'he' ? 'he' : 'en'}/${a.dataset.page}`; });
    { const w = $('#waFloat'), m = { he: 'היי יונתן, הגעתי מהאתר שלך', ru: 'Привет, Йонатан! Нашёл тебя через сайт', en: 'Hi Yonatan, I found you through your website' }, l = { he: 'שלח לי הודעה בוואטסאפ', ru: 'Написать мне в WhatsApp', en: 'Message me on WhatsApp' };
      if (w) { w.href = 'https://wa.me/972528701670?text=' + encodeURIComponent(m[lang]); w.setAttribute('aria-label', l[lang]); w.title = l[lang]; } }
    $$('.lang button').forEach(b => b.classList.toggle('on', b.dataset.lang === lang));
    if (soundOn) $('span[data-i]', $('#soundBtn')).textContent = t('sound_on');
    $('#soundBtn').setAttribute('aria-label', soundOn ? t('sound_on') : t('sound'));
    buildCards(); splitStatement(); buildMarquee(); tickClock();
    try { localStorage.setItem('yv-lang', lang); } catch (e) {}
    const u = new URL(location.href); u.searchParams.set('lang', lang); history.replaceState(null, '', u);
  }
  $$('.lang button').forEach(b => b.addEventListener('click', () => {
    if (b.dataset.lang === lang) return;
    window.yvTrack && window.yvTrack('lang_switch', { from: lang, to: b.dataset.lang });
    lang = b.dataset.lang;
    render(true);
    ScrollTrigger.refresh(); setupWork();
    spray && setTimeout(() => spray.setText(nameLines(), true), 50);
    if (detailOpen) openDetail(detailIndex, false);
  }));

  /* ---------------- scramble ---------------- */
  const GLYPHS = { en: 'abcdefghijklmnopqrstuvwxyz', he: 'אבגדהוזחטיכלמנסעפצקרשת', ru: 'абвгдежзийклмнопрстуфхцчшщэюя' };
  function scrambleTo(el, text) {
    const pool = GLYPHS[lang] + '·—/';
    const from = el.textContent, len = Math.max(from.length, text.length);
    const start = performance.now(), dur = 420 + Math.min(text.length, 60) * 8;
    if (el._scr) cancelAnimationFrame(el._scr);
    (function step(now) {
      const p = Math.min(1, (now - start) / dur);
      let out = '';
      for (let i = 0; i < text.length; i++) {
        const reveal = i / text.length;
        out += (p > reveal + 0.12 || text[i] === ' ') ? text[i] : pool[(Math.random() * pool.length) | 0];
      }
      el.textContent = out;
      if (p < 1) el._scr = requestAnimationFrame(step); else el.textContent = text;
    })(start);
  }

  /* ---------------- clock (Jaffa time) ---------------- */
  function tickClock() {
    const s = new Intl.DateTimeFormat(lang === 'he' ? 'he-IL' : lang === 'ru' ? 'ru-RU' : 'en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit' }).format(new Date());
    const c = $('#clock'), c2 = $('#clock2');
    if (c) c.textContent = s; if (c2) c2.textContent = s;
  }
  setInterval(tickClock, 15000);

  /* ---------------- work cards ---------------- */
  function buildCards() {
    const rail = $('#workRail'); rail.innerHTML = '';
    PROJECTS.forEach((p, i) => {
      const [kind, name, desc] = t(p.k);
      const host = p.url ? p.url.replace(/^https?:\/\//, '').replace(/\/$/, '') : '';
      const a = document.createElement('button');
      a.type = 'button'; a.className = 'card' + (p.url ? '' : ' private'); a.dataset.view = D().labels.did; a.dataset.i_ = i;
      a.innerHTML = `
        <div class="card-top"><b>${kind}</b><span>${p.year}</span></div>
        <div class="card-frame${p.shot ? '' : ' empty'}">
          ${p.shot ? `<div class="bar"><i></i><i></i><i></i><span>${host}</span></div><img src="${p.shot}" alt="" loading="lazy" decoding="async">`
                   : `<span class="glyph">${name.trim()[0]}</span>`}
        </div>
        <div class="card-body"><h3>${name}</h3><p>${desc}</p>
          <span class="card-open">${D().labels.did} <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8"/></svg></span>
        </div>`;
      a.addEventListener('click', () => openDetail(i, true));
      rail.appendChild(a);
    });
    const end = document.createElement('div');
    end.className = 'work-end'; end.innerHTML = `<a href="#contact" data-mag>${t('ct_h')}</a>`;
    rail.appendChild(end);
    if (!$('.work-progress', $('#workTrack'))) { const prog = document.createElement('div'); prog.className = 'work-progress'; prog.innerHTML = '<i></i>'; $('#workTrack').appendChild(prog); }
    bindCursor(); bindMagnets(); bindLiquid();
  }

  let workST = null;
  function setupWork() {
    if (workST) { workST.kill(); workST = null; }
    gsap.set('#workRail', { x: 0 }); gsap.set('.work-progress i', { width: 0 });
    if (mobile()) return;
    const rail = $('#workRail');
    const dist = rail.scrollWidth - innerWidth;
    const dir = document.documentElement.dir === 'rtl' ? 1 : -1;
    workST = gsap.to(rail, {
      x: dir * dist, ease: 'none',
      scrollTrigger: { trigger: '#workTrack', start: 'top top', end: () => '+=' + dist, pin: true, scrub: 0.6, anticipatePin: 1, invalidateOnRefresh: true,
        onUpdate: s => gsap.set('.work-progress i', { width: (s.progress * 100) + '%' }) }
    }).scrollTrigger;
  }

  /* ---------------- liquid hover on screenshots (SVG displacement) ---------------- */
  function bindLiquid() {
    if (!fine || reduce) return;
    const map = $('#liquidMap'), turb = $('#liquidTurb');
    $$('.card-frame img').forEach(img => {
      if (img.dataset.lq) return; img.dataset.lq = 1;
      const frame = img.closest('.card-frame');
      let tw;
      frame.addEventListener('pointerenter', () => {
        $$('.card-frame img.liquid').forEach(o => o.classList.remove('liquid'));
        img.classList.add('liquid');
        const o = { s: 60, f: 0.012 };
        tw && tw.kill();
        tw = gsap.to(o, { s: 0, f: 0.03, duration: 1.3, ease: 'power3.out', onUpdate: () => { map.setAttribute('scale', o.s); turb.setAttribute('baseFrequency', `${o.f} ${o.f * 1.6}`); }, onComplete: () => img.classList.remove('liquid') });
      });
    });
  }

  /* ---------------- detail panel ---------------- */
  let detailOpen = false, detailIndex = 0, lastFocus = null;
  const detail = $('#detail');
  // WhatsApp button: kept out of the hero, where it would sit on top of the hero's own button.
  { const w = $('#waFloat'), hero = $('#hero');
    if (w && hero) {
      const check = () => { const r = hero.getBoundingClientRect(); w.classList.toggle('wa-away', r.bottom > innerHeight * 0.35); };
      addEventListener('scroll', check, { passive: true }); addEventListener('resize', check); check();
    } }
  const SLUGS = { yaffo: 'yaffotlv', sushi: 'sushi-nandaw', chic: 'electric-chic', ron: 'ron-kellner', michal: 'michal-perle', clip: 'smart-clipboard', office: 'law-office', emilia: 'emilia', alisa: 'alisa' };
  function openDetail(i, animate) {
    detailIndex = i; const p = PROJECTS[i]; const [kind, name, desc] = t(p.k); const d = D()[p.k] || { did: [], stack: [] }; const L = D().labels;
    $('#dKind').textContent = kind; $('#dTitle').textContent = name; $('#dDesc').textContent = desc;
    $('#dDidH').textContent = L.did; $('#dStackH').textContent = L.stack;
    $('#dDid').innerHTML = d.did.map(x => `<li>${x}</li>`).join('');
    $('#dStack').innerHTML = d.stack.map(x => `<li>${x}</li>`).join('');
    $('#dMedia').innerHTML = p.shot ? `<img src="${p.shot}" alt="${name}">` : `<span class="glyph">${name.trim()[0]}</span>`;
    const open = $('#dOpen');
    if (p.url) { open.href = p.url; open.textContent = L.open; open.hidden = false; } else { open.hidden = true; }
    const cs = $('#dCase'); cs.href = `/${lang === 'he' ? 'he' : 'en'}/work/${SLUGS[p.k]}`; cs.textContent = I18N[lang].case_study;
    $('#dNext').textContent = L.next; $('#detailClose').setAttribute('aria-label', L.close);
    const priv = $('#dPriv'); if (priv) priv.remove();
    if (!p.url) { const n = document.createElement('p'); n.id = 'dPriv'; n.className = 'detail-priv'; n.textContent = L.private; $('.detail-actions').before(n); }
    if (animate) window.yvTrack && window.yvTrack('project_open', { project: p.k });
    if (!detailOpen) {
      detailOpen = true; lastFocus = document.activeElement;
      detail.setAttribute('aria-hidden', 'false'); detail.classList.add('on'); document.body.classList.add('no-scroll');
      lenis && lenis.stop();
      if (animate && !reduce) { gsap.fromTo('#detailPanel', { yPercent: 6, opacity: 0 }, { yPercent: 0, opacity: 1, duration: .7, ease: 'power4.out' }); gsap.fromTo('#detailBackdrop', { opacity: 0 }, { opacity: 1, duration: .5 }); }
      $('#detailClose').focus();
    } else if (animate && !reduce) {
      gsap.fromTo('.detail-body > *', { y: 14, opacity: 0 }, { y: 0, opacity: 1, duration: .5, stagger: .04, ease: 'power3.out' });
      gsap.fromTo('#dMedia', { opacity: 0 }, { opacity: 1, duration: .4 });
    }
    location.hash = 'p-' + p.k;
  }
  function closeDetail() {
    if (!detailOpen) return; detailOpen = false;
    const done = () => { detail.classList.remove('on'); detail.setAttribute('aria-hidden', 'true'); document.body.classList.remove('no-scroll'); lenis && lenis.start(); lastFocus && lastFocus.focus && lastFocus.focus(); };
    if (reduce) done(); else gsap.to('#detailPanel', { yPercent: 4, opacity: 0, duration: .35, ease: 'power2.in', onComplete: done });
    gsap.to('#detailBackdrop', { opacity: 0, duration: .35 });
    history.replaceState(null, '', location.pathname + location.search);
  }
  $('#detailClose').addEventListener('click', closeDetail);
  $('#detailBackdrop').addEventListener('click', closeDetail);
  $('#dNext').addEventListener('click', () => openDetail((detailIndex + 1) % PROJECTS.length, true));
  addEventListener('keydown', e => {
    if (!detailOpen) return;
    if (e.key === 'Escape') closeDetail();
    if (e.key === 'ArrowRight') openDetail((detailIndex + 1) % PROJECTS.length, true);
    if (e.key === 'ArrowLeft') openDetail((detailIndex - 1 + PROJECTS.length) % PROJECTS.length, true);
  });

  /* ---------------- statement word reveal ---------------- */
  let stmtST = null;
  function splitStatement() {
    const el = $('.statement-text');
    el.innerHTML = t('statement').split(' ').map(w => `<span class="w">${w}</span>`).join(' ');
    if (stmtST) stmtST.kill();
    const ws = $$('.w', el);
    stmtST = ScrollTrigger.create({ trigger: el, start: 'top 80%', end: 'bottom 45%', scrub: true,
      onUpdate: s => { const n = Math.round(s.progress * ws.length); ws.forEach((w, i) => w.classList.toggle('on', i < n)); } });
  }

  /* ---------------- marquee ---------------- */
  let marqueeTween = null;
  function buildMarquee() {
    const m = $('#marquee'); const items = t('marquee');
    m.innerHTML = items.concat(items, items).map(s => `<span>${s}</span>`).join('');
    if (marqueeTween) marqueeTween.kill();
    if (reduce) return;
    const w = m.scrollWidth / 3, rtl = document.documentElement.dir === 'rtl';
    marqueeTween = gsap.fromTo(m, { x: 0 }, { x: rtl ? w : -w, duration: 28, ease: 'none', repeat: -1 });
  }

  /* ---------------- cursor ---------------- */
  const cur = $('#cursor'), curLabel = $('#cursorLabel');
  if (fine) {
    const qx = gsap.quickTo(cur, 'x', { duration: .18, ease: 'power3' }), qy = gsap.quickTo(cur, 'y', { duration: .18, ease: 'power3' });
    addEventListener('pointermove', e => { qx(e.clientX); qy(e.clientY); }, { passive: true });
  }
  function bindCursor() {
    if (!fine) return;
    $$('a, button').forEach(el => {
      if (el.dataset.cb) return; el.dataset.cb = 1;
      el.addEventListener('pointerenter', () => { if (el.dataset.view) { curLabel.textContent = el.dataset.view; cur.classList.add('is-view'); } else cur.classList.add('is-link'); });
      el.addEventListener('pointerleave', () => cur.classList.remove('is-view', 'is-link'));
    });
  }

  /* ---------------- magnetic ---------------- */
  function bindMagnets() {
    if (!fine || reduce) return;
    $$('[data-mag]').forEach(el => {
      if (el.dataset.mb) return; el.dataset.mb = 1;
      const tx = gsap.quickTo(el, 'x', { duration: .4, ease: 'power3' }), ty = gsap.quickTo(el, 'y', { duration: .4, ease: 'power3' });
      el.addEventListener('pointermove', e => { const r = el.getBoundingClientRect(); tx((e.clientX - (r.left + r.width / 2)) * .28); ty((e.clientY - (r.top + r.height / 2)) * .28); });
      el.addEventListener('pointerleave', () => { tx(0); ty(0); });
    });
  }

  /* ---------------- sea shader ---------------- */
  const FRAG = `
    precision highp float;
    uniform vec2 uRes; uniform float uTime; uniform vec2 uMouse; uniform vec2 uVel; uniform float uStrength; uniform float uAct;
    uniform vec3 cDeep; uniform vec3 cMid; uniform vec3 cFoam; uniform vec3 cBrass; uniform vec3 cGlass;
    vec2 hash(vec2 p){ p=vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3))); return -1.0+2.0*fract(sin(p)*43758.5453123); }
    float noise(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.0-2.0*f);
      return mix(mix(dot(hash(i),f),dot(hash(i+vec2(1,0)),f-vec2(1,0)),u.x), mix(dot(hash(i+vec2(0,1)),f-vec2(0,1)),dot(hash(i+vec2(1,1)),f-vec2(1,1)),u.x),u.y); }
    float fbm(vec2 p){ float v=0.0,a=0.5; mat2 m=mat2(1.6,1.2,-1.2,1.6); for(int i=0;i<5;i++){ v+=a*noise(p); p=m*p; a*=0.5; } return v; }
    void main(){
      vec2 uv=gl_FragCoord.xy/uRes; vec2 p=uv; p.x*=uRes.x/uRes.y;
      vec2 m=uMouse; m.x*=uRes.x/uRes.y;
      float t=uTime*0.1; float d=length(p-m); float act=uStrength*uAct;
      float ring=sin(d*16.0-uTime*5.0)*exp(-d*2.6)*act;
      vec2 drag=uVel*exp(-d*3.0)*1.6*uStrength;
      vec2 q=vec2(fbm(p*1.4+t), fbm(p*1.4-t*0.7+vec2(5.2,1.3)));
      vec2 r=vec2(fbm(p*1.4+q*1.9+vec2(1.7,9.2)+t*0.6), fbm(p*1.4+q*1.9+vec2(8.3,2.8)-t*0.5))+drag;
      float f=0.5+0.5*fbm(p*1.4+r*1.7+ring*0.3);
      vec3 col=mix(cDeep,cMid,smoothstep(0.2,0.78,f));
      float crest=smoothstep(0.62,0.8,f);
      col=mix(col,cGlass,crest*0.42*(0.6+0.4*sin(uTime*0.5+f*24.0)));
      float moon=exp(-pow((p.x-m.x)*2.4,2.0))*exp(-pow((uv.y-uMouse.y)*1.6,2.0));
      col+=cBrass*moon*0.26*(0.75+0.25*sin(f*28.0+uTime))*(0.4+0.6*act);
      col+=cFoam*max(ring,0.0)*0.18;
      col*=1.0-0.3*pow(length(uv-0.5)*1.2,1.8);
      col=mix(col,cDeep,smoothstep(0.45,0.0,uv.y)*0.45);
      gl_FragColor=vec4(col,1.0);
    }`;
  const VERT = `attribute vec2 p; void main(){ gl_Position=vec4(p,0.0,1.0); }`;
  function makeSea(canvas, opts = {}) {
    if (!window.GL) return null;
    const gl = GL.context(canvas); if (!gl) return null;
    const prog = GL.program(gl, VERT, FRAG); if (!prog) return null;
    const U = prog.uniforms, quad = GL.quad(gl), aP = gl.getAttribLocation(prog.p, 'p');
    const dpr = Math.min(devicePixelRatio || 1, 1.5);
    const col = { deep: GL.hex('#071A2B'), mid: GL.hex('#153F66'), foam: GL.hex('#EFE6D6'), brass: GL.hex('#C8924A'), glass: GL.hex('#6FD6C9') };
    const target = { x: .5, y: .5 }, mouse = { x: .5, y: .5 }, vel = { x: 0, y: 0 }, velS = { x: 0, y: 0 };
    let act = 0, time = 0, visible = true, last = performance.now(), running = false;
    function resize() { const r = canvas.getBoundingClientRect(); canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr); gl.viewport(0, 0, canvas.width, canvas.height); }
    addEventListener('resize', resize); resize();
    canvas.parentElement.addEventListener('pointermove', e => { const r = canvas.getBoundingClientRect(); target.x = (e.clientX - r.left) / r.width; target.y = 1 - (e.clientY - r.top) / r.height; }, { passive: true });
    new IntersectionObserver(([en]) => visible = en.isIntersecting, { threshold: 0 }).observe(canvas);
    // The loop only starts once the loader lifts, so the load window stays free for layout and type.
    function start() { if (running) return; running = true; last = performance.now(); requestAnimationFrame(loop); }
    function loop(now) {
      requestAnimationFrame(loop);
      const dt = Math.min((now - last) / 1000, .05); last = now;
      if (!visible) return;
      time += dt;
      const nx = mouse.x + (target.x - mouse.x) * .08, ny = mouse.y + (target.y - mouse.y) * .08;
      vel.x = (nx - mouse.x) * 18; vel.y = (ny - mouse.y) * 18;
      velS.x += (vel.x - velS.x) * .2; velS.y += (vel.y - velS.y) * .2;
      act += (Math.min(Math.hypot(vel.x, vel.y) * 6, 1) - act) * .06;
      mouse.x = nx; mouse.y = ny;
      gl.useProgram(prog.p);
      gl.uniform2f(U.uRes, canvas.width, canvas.height); gl.uniform1f(U.uTime, time);
      gl.uniform2f(U.uMouse, mouse.x, mouse.y); gl.uniform2f(U.uVel, velS.x, velS.y);
      gl.uniform1f(U.uStrength, opts.strength ?? 1); gl.uniform1f(U.uAct, act);
      gl.uniform3fv(U.cDeep, col.deep); gl.uniform3fv(U.cMid, col.mid); gl.uniform3fv(U.cFoam, col.foam); gl.uniform3fv(U.cBrass, col.brass); gl.uniform3fv(U.cGlass, col.glass);
      gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.enableVertexAttribArray(aP); gl.vertexAttribPointer(aP, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    return { resize, start };
  }

  /* ---------------- name particles ---------------- */
  let spray = null;
  function nameLines() {
    // Mirror the hidden <h1>: same font, size and position, so particles sit exactly where type would.
    const hero = $('#hero').getBoundingClientRect();
    const words = $$('.hn-word'); const cs = getComputedStyle(words[0]);
    const fam = getComputedStyle($('.hero-name')).fontFamily; const size = parseFloat(cs.fontSize); const weight = cs.fontWeight;
    const rtl = document.documentElement.dir === 'rtl';
    return words.map((w, i) => {
      const r = w.getBoundingClientRect();
      return { text: NAMES[lang][i], font: `${weight} ${size}px ${fam}`, x: rtl ? r.right - hero.left : r.left - hero.left, y: r.bottom - hero.top - size * 0.22, align: rtl ? 'right' : 'left', dir: rtl ? 'rtl' : 'ltr' };
    });
  }
  async function setupSpray() {
    const c = $('#spray');
    if (reduce || !window.GL || !window.NameParticles) { c.remove(); document.body.classList.add('no-spray'); return; }
    spray = NameParticles.create(c);
    if (!spray) { c.remove(); document.body.classList.add('no-spray'); return; }
    document.body.classList.add('has-spray');
    const size = parseFloat(getComputedStyle($('.hn-word')).fontSize);
    try { await document.fonts.load(`900 ${size}px "Frank Ruhl Libre"`); await document.fonts.load(`800 ${size}px Rubik`); } catch (e) {}
    const r = $('#hero').getBoundingClientRect(); spray.resize(r.width, r.height);
    spray.setText(nameLines(), false);
    $('#hero').addEventListener('pointermove', e => { const h = $('#hero').getBoundingClientRect(); spray.pointer(e.clientX - h.left, e.clientY - h.top, true); }, { passive: true });
    $('#hero').addEventListener('pointerleave', () => spray.pointer(-9999, -9999, false));
    let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { const h = $('#hero').getBoundingClientRect(); spray.resize(h.width, h.height); spray.setText(nameLines(), false); }, 150); });
  }

  /* ---------------- ambient sea (synthesized) ---------------- */
  let audio = null;
  function makeOcean() {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
    const ctx = new AC(); const master = ctx.createGain(); master.gain.value = 0; master.connect(ctx.destination);
    // brown noise source
    const len = ctx.sampleRate * 4, buf = ctx.createBuffer(1, len, ctx.sampleRate), data = buf.getChannelData(0); let last = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; data[i] = last * 3.5; }
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 400; lp.Q.value = 0.7;
    const swell = ctx.createGain(); swell.gain.value = 0.5;
    // two slow LFOs: waves and a slower tide
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.09; const lfoG = ctx.createGain(); lfoG.gain.value = 0.35; lfo.connect(lfoG); lfoG.connect(swell.gain);
    const lfo2 = ctx.createOscillator(); lfo2.frequency.value = 0.023; const lfo2G = ctx.createGain(); lfo2G.gain.value = 260; lfo2.connect(lfo2G); lfo2G.connect(lp.frequency);
    src.connect(lp); lp.connect(swell); swell.connect(master); src.start(); lfo.start(); lfo2.start();
    return { ctx, master };
  }
  const soundBtn = $('#soundBtn');
  soundBtn.addEventListener('click', () => {
    if (!audio) audio = makeOcean(); if (!audio) return;
    soundOn = !soundOn; window.yvTrack && window.yvTrack('sound_toggle', { on: soundOn }); if (audio.ctx.state === 'suspended') audio.ctx.resume();
    audio.master.gain.cancelScheduledValues(audio.ctx.currentTime);
    audio.master.gain.linearRampToValueAtTime(soundOn ? 0.5 : 0, audio.ctx.currentTime + 1.2);
    soundBtn.setAttribute('aria-pressed', String(soundOn)); soundBtn.classList.toggle('on', soundOn);
    $('span[data-i]', soundBtn).textContent = soundOn ? t('sound_on') : t('sound');
    soundBtn.setAttribute('aria-label', soundOn ? t('sound_on') : t('sound'));
  });
  document.addEventListener('visibilitychange', () => { if (audio && soundOn) audio.master.gain.linearRampToValueAtTime(document.hidden ? 0 : 0.5, audio.ctx.currentTime + .6); });

  /* ---------------- services visuals ---------------- */
  function setupServices() {
    const ease = reduce ? 'none' : 'power3.out';
    gsap.from('.sv-vis-web .sk', { scaleX: 0, stagger: .08, duration: reduce ? 0 : .8, ease, scrollTrigger: { trigger: '.sv-vis-web', start: 'top 75%' } });
    gsap.to('.term-line', { opacity: 1, stagger: .55, duration: .2, scrollTrigger: { trigger: '.term', start: 'top 75%' } });
    gsap.to('.dash-path', { strokeDashoffset: 0, duration: reduce ? 0 : 1.6, ease: 'power2.inOut', scrollTrigger: { trigger: '.dash', start: 'top 75%' } });
    $$('.dash-kpi b').forEach(b => {
      const num = parseFloat(b.dataset.n), pct = b.hasAttribute('data-pct'); const o = { v: 0 };
      gsap.to(o, { v: num, duration: reduce ? 0 : 1.4, ease: 'power2.out', scrollTrigger: { trigger: '.dash', start: 'top 75%' }, onUpdate: () => b.textContent = pct ? o.v.toFixed(1) + '%' : Math.round(o.v).toLocaleString('en-US') });
    });
  }

  /* ---------------- nav ---------------- */
  let lastY = 0;
  function navWatch(y) { $('#nav').classList.toggle('hide', y > lastY && y > 120 && !detailOpen); lastY = y; }

  /* ---------------- copy email ---------------- */
  $('#copyBtn').addEventListener('click', () => {
    navigator.clipboard?.writeText('yonatanes1@gmail.com').then(() => { $('#mailLink').classList.add('copied'); setTimeout(() => $('#mailLink').classList.remove('copied'), 1600); });
  });

  /* ---------------- intro ---------------- */
  function intro() {
    const loader = $('#loader');
    const show = () => {
      seas.forEach(s => s && s.start());
      loader.classList.add('done');
      gsap.to(loader, { yPercent: -100, duration: 1, ease: 'power4.inOut', onComplete: () => loader.remove() });
      if (spray) { setTimeout(() => spray.reveal(), 250); gsap.set('.hn-word', { y: 0 }); }
      else gsap.to('.hn-word', { y: 0, duration: 1.3, ease: 'power4.out', stagger: .12, delay: .35 });
      gsap.to(['.hero-where', '.hero-foot', '.hero-hint'], { opacity: 1, duration: 1, delay: .9, stagger: .12 });
    };
    if (reduce) { seas.forEach(s => s && s.start()); loader.remove(); gsap.set('.hn-word', { y: 0 }); gsap.set(['.hero-where', '.hero-foot', '.hero-hint'], { opacity: 1 }); return; }
    const word = $('#loaderWord');
    word.innerHTML = [...NAMES[lang].join(' ')].map(c => `<span>${c === ' ' ? '&nbsp;' : c}</span>`).join('');
    gsap.timeline({ onComplete: show })
      .to('#loaderWord span', { y: 0, opacity: 1, duration: .9, ease: 'power4.out', stagger: .035 }, 0)
      .to('#loaderBar', { width: '100%', duration: 1.3, ease: 'power2.inOut' }, .1)
      .to('#loaderWord span', { y: '-110%', opacity: 0, duration: .5, ease: 'power3.in', stagger: .02 }, 1.35);
  }

  /* ---------------- boot ---------------- */
  render(false);
  $('#year').textContent = new Date().getFullYear();
  const lenis = (!reduce && window.Lenis) ? new Lenis({ lerp: .09, smoothWheel: true }) : null;
  if (lenis) {
    lenis.on('scroll', e => { ScrollTrigger.update(); navWatch(e.scroll); });
    gsap.ticker.add(t => lenis.raf(t * 1000)); gsap.ticker.lagSmoothing(0);
    $$('a[href^="#"]').forEach(a => a.addEventListener('click', e => { const id = a.getAttribute('href'); if (id.length < 2) return; const el = $(id); if (!el) return; e.preventDefault(); lenis.scrollTo(el, { offset: 0, duration: 1.4 }); }));
  } else addEventListener('scroll', () => navWatch(scrollY), { passive: true });

  setupWork(); setupServices(); bindCursor(); bindMagnets();
  const seas = [];
  // Let the first paint land before compiling shaders and sampling the name.
  requestAnimationFrame(() => {
    seas.push(makeSea($('#sea')), makeSea($('#sea2'), { strength: .7 }));
    setupSpray().then(intro);
  });
  addEventListener('resize', () => { setupWork(); ScrollTrigger.refresh(); });
  addEventListener('load', () => ScrollTrigger.refresh());
  // deep link to a project
  const m = location.hash.match(/^#p-(\w+)$/); if (m) { const i = PROJECTS.findIndex(p => p.k === m[1]); if (i > -1) setTimeout(() => openDetail(i, true), 2600); }
})();
