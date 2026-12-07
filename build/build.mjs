// Builds the content pages (projects, services, guides, about, FAQ, process)
// into static HTML under /he and /en. No dependencies: `node build/build.mjs`.
//
// Each page is a module in build/content/<section>/<slug>.mjs that exports
// { meta, he, en }. A language block is { title, description, kicker, lead, body, faq }.
// Body blocks: { h }, { p }, { ul: [] }, { ol: [] }, { quote, by }, { facts: [[label, value]] }.

import { readdir, mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://yonatanvolsky.com';
const LANGS = ['he', 'en'];
const SECTIONS = ['work', 'services', 'guides', 'pages'];

const UI = {
  he: {
    dir: 'rtl', name: 'יונתן וולסקי', other: 'en', otherLabel: 'EN',
    nav: { work: 'עבודות', services: 'שירותים', guides: 'מדריכים', about: 'עליי', contact: 'צור קשר' },
    sec: { work: 'עבודות', services: 'שירותים', guides: 'מדריכים' },
    home: 'ראשי', open: 'לאתר החי', private: 'פרויקט פרטי, בלי קישור ציבורי.',
    read: 'לקריאה', more: 'עוד', min: 'דק׳ קריאה', updated: 'עודכן',
    faq: 'שאלות נפוצות', related: 'עוד לקרוא',
    ctaH: 'יש לך פרויקט בראש?', ctaP: 'ספר לי מה צריך. בדרך כלל אני עונה תוך יום.', ctaB: 'כתוב לי', ctaW: 'וואטסאפ',
    place: 'תל אביב, יפו', next: 'הבא', all: 'לכל',
    idx: {
      work: ['עבודות', 'אתרים, אפליקציות וכלי AI שבניתי ללקוחות ולעצמי. כל פרויקט עם מה שנבנה, למה ואיך.'],
      services: ['שירותים', 'מה אני בונה, למי זה מתאים ואיך העבודה נראית מהשיחה הראשונה ועד אחרי ההשקה.'],
      guides: ['מדריכים', 'מה שבעל עסק צריך לדעת לפני שהוא מזמין אתר, אפליקציה או אוטומציה. בלי מילים גדולות.'],
    },
  },
  en: {
    dir: 'ltr', name: 'Yonatan Volsky', other: 'he', otherLabel: 'עב',
    nav: { work: 'Work', services: 'Services', guides: 'Guides', about: 'About', contact: 'Contact' },
    sec: { work: 'Work', services: 'Services', guides: 'Guides' },
    home: 'Home', open: 'Open the live site', private: 'Private project, no public link.',
    read: 'Read', more: 'More', min: 'min read', updated: 'Updated',
    faq: 'Questions', related: 'Keep reading',
    ctaH: 'Have a project in mind?', ctaP: 'Tell me what you need. I usually reply within a day.', ctaB: 'Write to me', ctaW: 'WhatsApp',
    place: 'Tel Aviv, Jaffa', next: 'Next', all: 'All',
    idx: {
      work: ['Work', 'Websites, apps and AI tools I built for clients and for myself. Each one with what was built, why, and how.'],
      services: ['Services', 'What I build, who it fits, and what working together looks like from the first call to after launch.'],
      guides: ['Guides', 'What a business owner should know before ordering a website, an app or an automation. No buzzwords.'],
    },
  },
};

const MAIL = 'yonatanes1@gmail.com';
const WA = '972528701670';
const WA_MSG = { he: 'היי יונתן, הגעתי מהאתר שלך', en: 'Hi Yonatan, I found you through your website' };
const waUrl = lang => `https://wa.me/${WA}?text=${encodeURIComponent(WA_MSG[lang])}`;
const WA_ICON = '<svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true" fill="currentColor"><path d="M16.04 3C9.4 3 4 8.36 4 14.97c0 2.32.67 4.5 1.84 6.34L4 29l7.9-1.8a12.1 12.1 0 0 0 4.14.73C22.68 27.93 28 22.57 28 15.96 28 9.36 22.68 3 16.04 3Zm0 22.73c-1.3 0-2.58-.24-3.78-.7l-.5-.2-4.7 1.07 1.1-4.5-.33-.5A9.86 9.86 0 0 1 6.2 14.97c0-5.4 4.42-9.8 9.84-9.8 5.43 0 9.75 4.4 9.75 10.8 0 5.4-4.32 9.76-9.75 9.76Zm5.42-7.3c-.3-.15-1.75-.86-2.02-.96-.27-.1-.47-.15-.67.15-.2.3-.77.96-.94 1.16-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.47a9 9 0 0 1-1.66-2.06c-.17-.3-.02-.46.13-.6.13-.14.3-.35.45-.52.15-.18.2-.3.3-.5.1-.2.05-.38-.02-.53-.08-.15-.67-1.61-.92-2.2-.24-.58-.49-.5-.67-.5h-.57c-.2 0-.52.07-.8.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.21 3.08c.15.2 2.1 3.2 5.08 4.48.71.31 1.27.5 1.7.63.71.23 1.36.2 1.88.12.57-.09 1.75-.72 2-1.41.25-.7.25-1.29.17-1.41-.07-.13-.27-.2-.57-.35Z"/></svg>';
const DASH = /[–—]/;

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Inline markup in copy: **bold** and [text](href). Everything else is escaped.
const inline = s => esc(s)
  .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
  .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, h) => `<a href="${h}"${/^https?:/.test(h) ? ' target="_blank" rel="noopener"' : ''}>${t}</a>`);

const urlOf = (lang, section, slug) => section === 'pages' ? `/${lang}/${slug}` : slug ? `/${lang}/${section}/${slug}` : `/${lang}/${section}`;
const words = blocks => blocks.map(b => [b.h, b.p, b.quote, ...(b.ul || []), ...(b.ol || [])].filter(Boolean).join(' ')).join(' ').split(/\s+/).length;

async function load() {
  const all = [];
  for (const section of SECTIONS) {
    const dir = join(ROOT, 'build/content', section);
    let files = [];
    try { files = (await readdir(dir)).filter(f => f.endsWith('.mjs')).sort(); } catch { continue; }
    for (const f of files) {
      const mod = await import(pathToFileURL(join(dir, f)).href);
      const slug = f.replace(/\.mjs$/, '');
      all.push({ section, slug, meta: mod.meta || {}, he: mod.he, en: mod.en });
    }
  }
  all.sort((a, b) => (a.meta.order ?? 99) - (b.meta.order ?? 99));
  return all;
}

// Copy rules enforced at build time, so a bad page fails loudly instead of shipping.
function check(page) {
  const errs = [];
  for (const lang of LANGS) {
    const c = page[lang];
    if (!c) { errs.push(`missing ${lang}`); continue; }
    for (const k of ['title', 'description', 'lead']) if (!c[k]) errs.push(`${lang}.${k} missing`);
    if (c.description && c.description.length > 170) errs.push(`${lang}.description is ${c.description.length} chars (max 170)`);
    if (DASH.test(JSON.stringify(c))) errs.push(`${lang} contains a long dash`);
  }
  if (errs.length) throw new Error(`${page.section}/${page.slug}: ${errs.join('; ')}`);
}

function head({ lang, title, description, path, alt, type = 'website', ld = [], image }) {
  const u = UI[lang];
  const full = `${title} · Yonik AI Labs`;
  return `<!doctype html>
<html lang="${lang}" dir="${u.dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(full)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${SITE}${path}">
<link rel="alternate" hreflang="${lang}" href="${SITE}${path}">
<link rel="alternate" hreflang="${u.other}" href="${SITE}${alt}">
<link rel="alternate" hreflang="x-default" href="${SITE}${lang === 'en' ? path : alt}">
<meta property="og:type" content="${type}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${SITE}${path}">
<meta property="og:image" content="${SITE}/${image || 'og.jpg'}">
<meta property="og:locale" content="${lang === 'he' ? 'he_IL' : 'en_US'}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#071A2B">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Frank+Ruhl+Libre:wght@300;500;900&family=Rubik:wght@300;400;500;600;800&display=swap">
<link rel="stylesheet" href="/pages.css?v=${ASSET_V['pages.css']}">
${ld.map(o => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`).join('\n')}
</head>`;
}

function nav(lang, alt, current) {
  const u = UI[lang];
  const l = k => `<a href="${k === 'about' ? `/${lang}/about` : `/${lang}/${k}`}"${current === k ? ' aria-current="page"' : ''}>${u.nav[k]}</a>`;
  return `<body>
<a class="skip" href="#main">${lang === 'he' ? 'דלג לתוכן' : 'Skip to content'}</a>
<header class="nav">
  <a class="brand" href="/?lang=${lang}" aria-label="Yonik AI Labs">Yonik <b>AI</b> Labs</a>
  <nav class="nav-links" aria-label="${lang === 'he' ? 'ניווט' : 'Sections'}">${['work', 'services', 'guides', 'about'].map(l).join('')}</nav>
  <a class="lang-sw" href="${alt}" hreflang="${u.other}" lang="${u.other}">${u.otherLabel}</a>
</header>`;
}

function crumbs(lang, items) {
  const u = UI[lang];
  const list = [[u.home, `/?lang=${lang}`], ...items];
  return `<nav class="crumbs" aria-label="breadcrumbs"><ol>${list.map(([t, h], i) =>
    i === list.length - 1 ? `<li aria-current="page">${esc(t)}</li>` : `<li><a href="${h}">${esc(t)}</a></li>`).join('')}</ol></nav>`;
}

function crumbsLd(lang, items) {
  const list = [[UI[lang].home, `/?lang=${lang}`], ...items];
  return { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: list.map(([name, h], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE + h })) };
}

function body(blocks = []) {
  return blocks.map(b => {
    if (b.h) return `<h2>${inline(b.h)}</h2>`;
    if (b.h3) return `<h3>${inline(b.h3)}</h3>`;
    if (b.p) return `<p>${inline(b.p)}</p>`;
    if (b.ul) return `<ul>${b.ul.map(x => `<li>${inline(x)}</li>`).join('')}</ul>`;
    if (b.ol) return `<ol class="num">${b.ol.map(x => `<li>${inline(x)}</li>`).join('')}</ol>`;
    if (b.quote) return `<blockquote><p>${inline(b.quote)}</p>${b.by ? `<cite>${inline(b.by)}</cite>` : ''}</blockquote>`;
    if (b.facts) return `<dl class="facts">${b.facts.map(([k, v]) => `<div><dt>${inline(k)}</dt><dd>${inline(v)}</dd></div>`).join('')}</dl>`;
    if (b.note) return `<aside class="note">${inline(b.note)}</aside>`;
    throw new Error('Unknown block ' + JSON.stringify(b));
  }).join('\n');
}

function faq(lang, items) {
  if (!items?.length) return '';
  return `<section class="faq"><h2>${UI[lang].faq}</h2>${items.map(({ q, a }) =>
    `<details><summary>${inline(q)}</summary><div>${inline(a).split('\n').map(x => `<p>${x}</p>`).join('')}</div></details>`).join('')}</section>`;
}
const faqLd = items => items?.length ? [{ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: items.map(({ q, a }) => ({ '@type': 'Question', name: q.replace(/\*\*/g, ''), acceptedAnswer: { '@type': 'Answer', text: a.replace(/\*\*/g, '').replace(/\[(.+?)\]\(.+?\)/g, '$1') } })) }] : [];

function cta(lang) {
  const u = UI[lang];
  return `<section class="cta">
  <h2>${u.ctaH}</h2><p>${u.ctaP}</p>
  <div class="cta-row"><a class="btn" href="mailto:${MAIL}">${u.ctaB}</a><a class="btn ghost" href="${waUrl(lang)}" target="_blank" rel="noopener">${u.ctaW}</a></div>
</section>`;
}

function foot(lang) {
  const u = UI[lang];
  const links = [['work', u.nav.work], ['services', u.nav.services], ['guides', u.nav.guides], ['about', u.nav.about], ['process', lang === 'he' ? 'איך עובדים' : 'How it works'], ['faq', u.faq], ['contact', u.nav.contact], ['privacy', lang === 'he' ? 'פרטיות' : 'Privacy']];
  const waLabel = lang === 'he' ? 'שלח לי הודעה בוואטסאפ' : 'Message me on WhatsApp';
  return `<a class="wa-float" href="${waUrl(lang)}" target="_blank" rel="noopener" aria-label="${waLabel}" title="${waLabel}">${WA_ICON}</a>
<footer class="foot">
  <nav aria-label="footer">${links.map(([k, t]) => `<a href="/${lang}/${k}">${t}</a>`).join('')}</nav>
  <p>© ${new Date().getFullYear()} Yonik AI Labs · ${u.name} · ${u.place} · <a href="mailto:${MAIL}">${MAIL}</a></p>
</footer>
<script defer src="/track.js?v=${ASSET_V['track.js']}"></script>
</body>
</html>
`;
}

function card(lang, p) {
  const c = p[lang]; const m = p.meta;
  const img = m.shot ? `<img src="/${m.shot}" alt="" loading="lazy" width="640" height="400">` : `<div class="ph" aria-hidden="true">${esc((c.title || '').slice(0, 1))}</div>`;
  const tag = p.section === 'guides' ? `${Math.max(2, Math.round(words(c.body || []) / 200))} ${UI[lang].min}` : (c.kicker || '');
  return `<a class="card${p.section === 'guides' ? ' text' : ''}" href="${urlOf(lang, p.section, p.slug)}">
  ${p.section === 'work' ? `<div class="card-img">${img}</div>` : ''}
  <span class="card-tag">${esc(tag)}${m.year ? ` · ${m.year}` : ''}</span>
  <h3>${inline(c.title)}</h3><p>${inline(c.cardText || c.lead)}</p>
</a>`;
}

function renderPage(page, all) {
  const out = [];
  for (const lang of LANGS) {
    const u = UI[lang]; const c = page[lang]; const m = page.meta;
    const path = urlOf(lang, page.section, page.slug);
    const alt = urlOf(u.other, page.section, page.slug);
    const trail = page.section === 'pages' ? [[c.title, path]] : [[u.sec[page.section], urlOf(lang, page.section)], [c.title, path]];
    const ld = [crumbsLd(lang, trail), ...faqLd(c.faq)];
    if (page.section === 'guides') ld.push({ '@context': 'https://schema.org', '@type': 'Article', headline: c.title, description: c.description, inLanguage: lang, datePublished: m.date, dateModified: m.date, author: { '@type': 'Person', name: u.name, url: SITE }, publisher: { '@type': 'Organization', name: 'Yonik AI Labs', url: SITE }, mainEntityOfPage: SITE + path });
    if (page.section === 'services') ld.push({ '@context': 'https://schema.org', '@type': 'Service', name: c.title, description: c.description, areaServed: 'IL', provider: { '@type': 'ProfessionalService', name: 'Yonik AI Labs', url: SITE, founder: { '@type': 'Person', name: u.name } } });
    if (page.section === 'work') ld.push({ '@context': 'https://schema.org', '@type': 'CreativeWork', name: c.title, description: c.description, creator: { '@type': 'Person', name: u.name }, ...(m.url ? { url: m.url } : {}), ...(m.year ? { dateCreated: m.year } : {}) });

    const siblings = all.filter(x => x.section === page.section && x.slug !== page.slug);
    const related = (m.related || []).map(r => all.find(x => `${x.section}/${x.slug}` === r)).filter(Boolean);
    const more = (related.length ? related : siblings).slice(0, 3);

    const hero = page.section === 'work' ? `
  <div class="work-meta">
    ${m.shot ? `<figure class="shot"><img src="/${m.shot}" alt="${esc(c.title)}" width="1280" height="800"></figure>` : ''}
    <div class="work-side">
      ${m.stack ? `<ul class="chips">${m.stack.map(s => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}
      ${m.url ? `<a class="btn" href="${m.url}" target="_blank" rel="noopener">${u.open} ↗</a>` : `<p class="muted">${u.private}</p>`}
    </div>
  </div>` : '';

    const html = head({ lang, title: c.title, description: c.description, path, alt: alt, type: page.section === 'guides' ? 'article' : 'website', ld, image: m.shot })
      + nav(lang, alt, page.section === 'pages' ? page.slug : page.section) + `
<main id="main" class="page page-${page.section}">
  ${crumbs(lang, trail)}
  <header class="page-head">
    ${c.kicker ? `<p class="kicker">${inline(c.kicker)}${m.year ? ` · ${m.year}` : ''}</p>` : ''}
    <h1>${inline(c.title)}</h1>
    <p class="lead">${inline(c.lead)}</p>
    ${page.section === 'guides' && m.date ? `<p class="muted small">${u.updated} ${new Date(m.date).toLocaleDateString(lang === 'he' ? 'he-IL' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' })} · ${Math.max(2, Math.round(words(c.body || []) / 200))} ${u.min}</p>` : ''}
  </header>${hero}
  <article class="prose">
${body(c.body)}
  </article>
  ${faq(lang, c.faq)}
  ${page.section !== 'pages' && more.length ? `<section class="more"><h2>${u.related}</h2><div class="grid">${more.map(p => card(lang, p)).join('')}</div></section>` : ''}
  ${page.slug === 'contact' ? '' : cta(lang)}
</main>
` + foot(lang);
    out.push([path, html]);
  }
  return out;
}

function renderIndex(section, all) {
  const out = [];
  for (const lang of LANGS) {
    const u = UI[lang]; const [title, lead] = u.idx[section];
    const path = urlOf(lang, section); const alt = urlOf(u.other, section);
    const items = all.filter(p => p.section === section);
    const ld = [crumbsLd(lang, [[title, path]]), { '@context': 'https://schema.org', '@type': 'CollectionPage', name: title, description: lead, url: SITE + path, hasPart: items.map(p => ({ '@type': 'WebPage', name: p[lang].title, url: SITE + urlOf(lang, section, p.slug) })) }];
    const html = head({ lang, title, description: lead, path, alt, ld }) + nav(lang, alt, section) + `
<main id="main" class="page page-index page-${section}">
  ${crumbs(lang, [[title, path]])}
  <header class="page-head"><h1>${title}</h1><p class="lead">${lead}</p></header>
  <div class="grid${section === 'work' ? ' grid-work' : ''}">${items.map(p => card(lang, p)).join('')}</div>
  ${cta(lang)}
</main>
` + foot(lang);
    out.push([path, html]);
  }
  return out;
}

function sitemap(paths) {
  const pairs = new Map();
  for (const p of paths) { const key = p.replace(/^\/(he|en)/, ''); pairs.set(key, true); }
  const urls = [`  <url><loc>${SITE}/</loc><changefreq>monthly</changefreq><priority>1.0</priority>
    <xhtml:link rel="alternate" hreflang="en" href="${SITE}/?lang=en"/>
    <xhtml:link rel="alternate" hreflang="he" href="${SITE}/?lang=he"/>
    <xhtml:link rel="alternate" hreflang="ru" href="${SITE}/?lang=ru"/>
    <xhtml:link rel="alternate" hreflang="x-default" href="${SITE}/"/>
  </url>`];
  for (const key of pairs.keys()) for (const lang of LANGS) {
    urls.push(`  <url><loc>${SITE}/${lang}${key}</loc>${LANGS.map(l => `\n    <xhtml:link rel="alternate" hreflang="${l}" href="${SITE}/${l}${key}"/>`).join('')}
  </url>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls.join('\n')}
</urlset>
`;
}

// Content fingerprints for local CSS/JS. Assets are cached for a week, so a
// changed file must get a new URL or returning visitors keep the old one.
const ASSETS = ['pages.css', 'styles.css', 'gl.js', 'content.js', 'details.js', 'particles.js', 'app.js', 'track.js', 'insights.css', 'insights.js'];
const ASSET_V = {};
for (const f of ASSETS) ASSET_V[f] = createHash('sha1').update(await readFile(join(ROOT, f))).digest('hex').slice(0, 8);

const all = await load();
all.forEach(check);
const files = [...all.flatMap(p => renderPage(p, all)), ...['work', 'services', 'guides'].flatMap(s => renderIndex(s, all))];
for (const lang of LANGS) await rm(join(ROOT, lang), { recursive: true, force: true });
for (const [path, html] of files) {
  if (DASH.test(html.replace(/<script type="application\/ld\+json">.*?<\/script>/g, ''))) throw new Error(`${path}: long dash in output`);
  const file = join(ROOT, path + '.html');
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, html);
}
await writeFile(join(ROOT, 'sitemap.xml'), sitemap(files.map(f => f[0])));
console.log(`Built ${files.length} pages from ${all.length} content files.`);

// Stamp the standalone pages the same way: homepage, 404 and the owner dashboard.
const STAMP = {
  'index.html': ['styles.css', 'gl.js', 'content.js', 'details.js', 'particles.js', 'app.js', 'track.js'],
  '404.html': ['track.js'],
  'insights.html': ['insights.css', 'insights.js'],
};
for (const [file, assets] of Object.entries(STAMP)) {
  const path = join(ROOT, file);
  let html = await readFile(path, 'utf8');
  for (const f of assets) {
    const re = new RegExp(`((?:href|src)="/?)${f.replace('.', '\\.')}(?:\\?v=\\w+)?"`, 'g');
    if (!re.test(html)) throw new Error(`${file} does not reference ${f}`);
    html = html.replace(re, `$1${f}?v=${ASSET_V[f]}"`);
  }
  await writeFile(path, html);
}
