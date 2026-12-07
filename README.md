# yonatanvolsky.com

Static site. Deployed on Vercel (project: yonatanvolsky), from GitHub: `main` goes to
production, every other branch gets a preview.

- `node build/build.mjs` rebuilds the content pages under `/he` and `/en` and stamps
  asset fingerprints into every page. Run it after changing content or any CSS/JS file.
- `npm run dev` serves the site locally on http://localhost:4321, API included.
- `npm test` runs the unit tests (Node's own test runner, no dependencies).

## Visitor behaviour (ported from Sushi Nandaw)

**In plain words:** every page loads a small recorder (`track.js`) that writes down
what a visit does: pages, presses, scrolling, the pointer's path, speed, errors, and
every press on WhatsApp, email or call (a *lead*). It sends that every few seconds to
`/api/track`, which stores it in Supabase. The private dashboard at
**https://yonatanvolsky.com/insights** shows it all.

| Piece | What it does |
|---|---|
| `track.js` | The recorder. Never records what is typed into a field, a page's text, or who someone is. Skips browsers that ask not to be tracked (GPC / Do Not Track) and the owner's own browser. |
| `api/track.js` | Accepts batches: size limit, per-address rate limit, every field checked (`api/_lib/validate.js`). Adds the address, the city (Vercel's lookup) and whether it's a robot. Preview deployments mark their visits `traits.env`. |
| `api/insights.js` | What the dashboard reads. Needs the dashboard key in the `x-insights-key` header. |
| `insights.html/js/css` | The dashboard: overview, leads, sources, pages, tap map, visitors, speed, friction, every visit with a timeline and pointer replay. |
| `db/*.sql` | The database: schema `site_analytics` inside the **cv-sender** Supabase project (free; it is walled off from cv-sender's own tables). |

Site code reports its own steps with `window.yvTrack(name, value)`. The allowed names
are listed in both `track.js` (`STEPS`) and `api/_lib/validate.js`: `lang_switch`,
`project_open`, `project_next`, `sound_toggle`, `contact_copy`. A new step needs both.

**The privacy page (`/he/privacy`, `/en/privacy`, from `build/content/pages/privacy.mjs`)
describes exactly what this records.** Any change to what `track.js` collects, where it
is stored, how long it is kept, or which outside services the pages load must update
that page and its date in the same commit.

### Settings (Vercel → Settings → Environment Variables)

| Name | What |
|---|---|
| `YV_DB_URL`, `YV_DB_KEY` | The Supabase project address and its publishable key. On their own they can do nothing. |
| `YV_DB_SECRET` | The secret every database function checks (`site_analytics.config`, `ingest_secret`). Sensitive: not readable in Vercel. |
| `YV_ADMIN_KEY` | The dashboard key. A copy is in `~/.config/yonatanvolsky/insights-key.txt` on Yonatan's Mac. |

For local work, put the same four in `.env.local` (git-ignored).

### Security, and where it stops

- The tables have row-level security and no policies, so the public key reads nothing.
  The six `yv_*` functions are callable by anyone who knows the address, but each one
  refuses a call without the 256-bit server secret. Supabase's advisor lists them as
  "public can execute"; that is expected here.
- The dashboard key is compared in constant time, and a wrong key waits 0.6 s.
- What it does **not** protect against: anyone holding the dashboard key sees
  everything, including network addresses. Rotate it by changing `YV_ADMIN_KEY` in Vercel
  (and the local copy) and redeploying.
- Kept for 90 days, then deleted automatically (checked during normal writes).
- Changing the database secret: `update site_analytics.config set v = encode(extensions.gen_random_bytes(32), 'hex') where k = 'ingest_secret';`, then put the new value in `YV_DB_SECRET` and redeploy.

### Housekeeping

- Remove test visits from local or preview runs:
  `delete from site_analytics.sessions where traits->>'env' in ('development', 'preview');`
- The rate limit is per server instance (in memory), so it slows a flood rather than
  stopping a determined one. The database also stops taking events for a visit past 5,000.
