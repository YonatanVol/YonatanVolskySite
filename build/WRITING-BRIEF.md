# Writing brief for yonatanvolsky.com content pages

Yonatan Volsky is a developer from Tel Aviv, Jaffa. He builds websites, apps and AI automations for businesses, alone, start to finish. Works in Hebrew, English, Russian. Day job: data automation and reporting (Python, JavaScript, SQL) at BuzzTech, a product with a large global customer base. Finishing a B.Sc. in Computer Science at HIT (Holon Institute of Technology). Since 2019 runs YaffoTLV, a short-term rental apartment in Jaffa. Email: yonatanes1@gmail.com.

The site's existing copy (read it first, match its voice): `content.js` and `details.js` in the repo root.

## Format

One file per page: `build/content/<section>/<slug>.mjs`. Exactly this shape:

```js
export const meta = { order: 1, related: ['services/websites', 'guides/website-cost'] /* section/slug */ };
export const he = {
  title: '...',          // the h1, short
  description: '...',    // meta description, max 170 chars
  kicker: '...',         // small label above the title (optional)
  lead: '...',           // 1-2 sentences under the title
  cardText: '...',       // optional, short text for listing cards (defaults to lead)
  body: [ { h: 'Section heading' }, { p: 'Paragraph' }, { ul: ['item', 'item'] }, { ol: ['step', 'step'] },
          { quote: '...', by: '...' }, { facts: [['label', 'value']] }, { note: 'side note' } ],
  faq: [ { q: '...', a: '...' } ],   // optional
};
export const en = { /* same keys */ };
```

Inline markup allowed inside strings: `**bold**` and `[text](/he/services/websites)`. Internal links use `/he/...` in the Hebrew block and `/en/...` in the English block.

Run `node build/build.mjs` from the repo root after writing. It refuses to build on a missing field, a description over 170 chars, or any long dash.

## Slugs (use these exactly for links)

- work: `yaffotlv`, `sushi-nandaw`, `electric-chic`, `ron-kellner`, `michal-perle`, `smart-clipboard`, `law-office`, `emilia`, `alisa`
- services: `websites`, `ai-automation`, `apps-and-tools`
- guides: `website-cost`, `hebrew-website`, `ai-for-small-business`, `freelancer-or-agency`, `fast-website`, `before-you-order`
- pages: `about`, `process`, `faq`, `contact`

URLs: `/he/work/sushi-nandaw`, `/en/services/websites`, `/he/guides/website-cost`, `/en/about` etc.

## Copy rules (hard)

1. **Never a long dash** (— or –). Use a comma, full stop, colon, or a word. The build fails on them.
2. **Human copy.** Written the way Yonatan would say it out loud to a business owner. Short sentences. No "חוויה", "מושלם", "בלתי נשכח", "פתרונות", "seamless", "cutting-edge", "elevate", no adjective triplets, no marketing fog. First person ("I build"), speaking to "you".
3. **Facts only.** Never invent a metric, a client quote, a result, a price, a team, a date or a client name. If you don't know it, don't say it. No testimonials unless found verbatim in a source. No prices in shekels or dollars: pricing is "a fixed written quote after a short call".
4. **Hebrew is not a translation.** Write the Hebrew as a native Israeli would; the English as a native English speaker would. Same facts, natural phrasing in each. Hebrew gender: address the reader in masculine singular like the existing site (ספר לי, כתוב לי), or neutral plural where it reads better.
5. **Calm and few words beat dense.** Every section earns its place. A guide can be long because it is useful, not because it is padded.
6. Depth over breadth: concrete, specific, things a business owner learns from.
