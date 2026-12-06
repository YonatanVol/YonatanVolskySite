-- Visitor behaviour for yonatanvolsky.com (applied to the cv-sender Supabase
-- project, ref ntvuxtvepmqzdcxphurj, in its own schema; unrelated to cv-sender).
--
-- Nothing here is reachable with the public key alone: the tables have RLS and
-- no grants, and every public function checks a server secret
-- (site_analytics.config 'ingest_secret') that only the site's Vercel functions
-- hold, as YV_DB_SECRET.
create schema if not exists site_analytics;
revoke all on schema site_analytics from public, anon, authenticated;

create table site_analytics.config (k text primary key, v text not null);
alter table site_analytics.config enable row level security;
insert into site_analytics.config (k, v) values
  ('ingest_secret', encode(extensions.gen_random_bytes(32), 'hex')),
  ('ip_salt', encode(extensions.gen_random_bytes(32), 'hex'));

-- One visit: a tab's run of activity with no half-hour gap. Ids are made in
-- the visitor's browser (track.js); the visitor id is a random string kept
-- there, never a name. The address is kept as an HMAC and as itself (owner
-- only), and goes with the visit after 90 days.
create table site_analytics.sessions (
  id text primary key,
  visitor_id text not null,
  started_at timestamptz not null,
  last_seen_at timestamptz not null,
  device text not null check (device in ('mobile','tablet','desktop')),
  os text not null default '',
  browser text not null default '',
  viewport_w int not null default 0,
  viewport_h int not null default 0,
  locale text not null default '',
  landing_path text not null,
  referrer text not null default '',
  utm_source text not null default '',
  utm_medium text not null default '',
  utm_campaign text not null default '',
  ip_hash text not null default '',
  ip text not null default '',
  bot boolean not null default false,
  model text not null default '',
  country text not null default '',
  region text not null default '',
  city text not null default '',
  in_app text not null default '',
  ad_click text not null default '',
  traits jsonb,
  pageviews int not null default 0,
  events int not null default 0,
  check (last_seen_at >= started_at)
);
create index on site_analytics.sessions (started_at);
create index on site_analytics.sessions (visitor_id, started_at);
create index on site_analytics.sessions (last_seen_at);
alter table site_analytics.sessions enable row level security;

-- Every movement in a visit, in the order it happened (seq, counted in the
-- browser). x and y are fractions of the viewport; depth is a percentage.
create table site_analytics.events (
  id bigserial primary key,
  session_id text not null references site_analytics.sessions(id) on delete cascade,
  at timestamptz not null,
  seq int not null,
  type text not null check (type in ('page','leave','click','move','scroll','focus','submit','rage','error','hidden','visible','resize','custom','perf','copy','net')),
  path text not null,
  name text not null default '',
  target text not null default '',
  x real check (x is null or (x >= 0 and x <= 1)),
  y real check (y is null or (y >= 0 and y <= 1)),
  depth int check (depth is null or (depth >= 0 and depth <= 100)),
  value jsonb,
  unique (session_id, seq)
);
create index on site_analytics.events (at);
create index on site_analytics.events (type, at);
alter table site_analytics.events enable row level security;

create or replace function site_analytics.ok(p_secret text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from site_analytics.config where k = 'ingest_secret' and v = p_secret and length(p_secret) >= 32);
$$;
revoke all on function site_analytics.ok(text) from public, anon, authenticated;

-- One batch from the browser recorder (validated by api/track.js first).
-- A batch sent twice lands once: (session_id, seq) is unique. A session id
-- belongs to the visitor who made it; another visitor cannot add to it.
create or replace function public.yv_track_ingest(p_secret text, p_batch jsonb, p_ctx jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  s jsonb := p_batch->'session';
  v_now timestamptz := now();
  v_started timestamptz;
  v_last timestamptz;
  v_stored int := 0;
  v_pages int := 0;
  v_have int;
  v_ip text := left(coalesce(p_ctx->>'ip', ''), 64);
  v_hash text := '';
begin
  if not site_analytics.ok(p_secret) then raise exception 'denied' using errcode = '42501'; end if;
  select events into v_have from site_analytics.sessions where id = s->>'id';
  if coalesce(v_have, 0) >= 5000 then return 0; end if;

  v_started := least(v_now, greatest(v_now - interval '2 days', to_timestamp((s->>'startedAt')::bigint / 1000.0)));
  select greatest(v_started, coalesce(max(least(v_now, to_timestamp((e->>'t')::bigint / 1000.0))), v_started))
    into v_last from jsonb_array_elements(p_batch->'events') e;
  if v_ip <> '' and v_ip <> 'unknown' then
    select left(encode(extensions.hmac('visitor-ip:' || v_ip, v, 'sha256'), 'hex'), 24) into v_hash from site_analytics.config where k = 'ip_salt';
  else v_ip := ''; end if;

  insert into site_analytics.sessions as t (id, visitor_id, started_at, last_seen_at, device, os, browser, viewport_w, viewport_h, locale,
    landing_path, referrer, utm_source, utm_medium, utm_campaign, ip_hash, ip, bot, model, country, region, city, in_app, ad_click, traits)
  values (s->>'id', s->>'visitorId', v_started, v_last, s->>'device', coalesce(s->>'os',''), coalesce(s->>'browser',''),
    coalesce((s->>'vw')::int,0), coalesce((s->>'vh')::int,0), coalesce(s->>'locale',''), s->>'landing', coalesce(s->>'referrer',''),
    coalesce(s#>>'{utm,s}',''), coalesce(s#>>'{utm,m}',''), coalesce(s#>>'{utm,c}',''), v_hash, v_ip,
    coalesce((p_ctx->>'bot')::boolean, false) or coalesce((s#>>'{traits,webdriver}')::boolean, false),
    coalesce(s->>'model',''), coalesce(p_ctx->>'country',''), coalesce(p_ctx->>'region',''), coalesce(p_ctx->>'city',''),
    coalesce(s->>'inApp',''), coalesce(s->>'adClick',''), s->'traits')
  on conflict (id) do update set
    last_seen_at = greatest(t.last_seen_at, excluded.last_seen_at),
    viewport_w = case when excluded.viewport_w > 0 then excluded.viewport_w else t.viewport_w end,
    viewport_h = case when excluded.viewport_h > 0 then excluded.viewport_h else t.viewport_h end,
    locale = case when excluded.locale <> '' then excluded.locale else t.locale end,
    model = case when t.model = '' then excluded.model else t.model end,
    country = case when t.country = '' then excluded.country else t.country end,
    region = case when t.region = '' then excluded.region else t.region end,
    city = case when t.city = '' then excluded.city else t.city end,
    bot = t.bot or excluded.bot,
    traits = coalesce(t.traits, '{}'::jsonb) || coalesce(excluded.traits, '{}'::jsonb)
  where t.visitor_id = excluded.visitor_id;

  with ins as (
    insert into site_analytics.events (session_id, at, seq, type, path, name, target, x, y, depth, value)
    select s->>'id',
      least(v_now, greatest(v_started - interval '1 day', to_timestamp((e->>'t')::bigint / 1000.0))),
      (e->>'seq')::int, e->>'type', e->>'path', coalesce(e->>'name',''), coalesce(e->>'target',''),
      (e->>'x')::real, (e->>'y')::real, (e->>'depth')::int, e->'value'
    from jsonb_array_elements(p_batch->'events') e
    where exists (select 1 from site_analytics.sessions where id = s->>'id' and visitor_id = s->>'visitorId')
    on conflict (session_id, seq) do nothing
    returning type
  )
  select count(*), count(*) filter (where type = 'page') into v_stored, v_pages from ins;
  if v_stored > 0 then
    update site_analytics.sessions set pageviews = pageviews + v_pages, events = events + v_stored where id = s->>'id';
  end if;

  -- Old visits go after 90 days; checked now and then rather than by a scheduler.
  if random() < 0.02 then
    delete from site_analytics.sessions where last_seen_at < v_now - interval '90 days';
  end if;
  return v_stored;
end $$;
revoke all on function public.yv_track_ingest(text, jsonb, jsonb) from public, authenticated;
grant execute on function public.yv_track_ingest(text, jsonb, jsonb) to anon;

-- The reports cast these fields; a row with the wrong JSON type would make every
-- report fail. api/_lib/validate.js checks the same; this is the second wall.
alter table site_analytics.events add constraint events_value_types check (
  value is null or (
    jsonb_typeof(value) = 'object'
    and (not value ? 'ms' or jsonb_typeof(value->'ms') = 'number')
    and (not value ? 'depth' or jsonb_typeof(value->'depth') = 'number')
    and (not value ? 'lcp' or jsonb_typeof(value->'lcp') = 'number')
    and (not value ? 'inp' or jsonb_typeof(value->'inp') = 'number')
    and (not value ? 'cls' or jsonb_typeof(value->'cls') = 'number')
    and (not value ? 'ttfb' or jsonb_typeof(value->'ttfb') = 'number')
    and (not value ? 'load' or jsonb_typeof(value->'load') = 'number')
    and (not value ? 'w' or jsonb_typeof(value->'w') = 'number')
    and (not value ? 'h' or jsonb_typeof(value->'h') = 'number')
    and (not value ? 'dead' or jsonb_typeof(value->'dead') = 'boolean')
    and (not value ? 'resumed' or jsonb_typeof(value->'resumed') = 'boolean')
    and (not value ? 'on' or jsonb_typeof(value->'on') = 'boolean')
    and (not value ? 'out' or jsonb_typeof(value->'out') = 'string')
    and (not value ? 'project' or jsonb_typeof(value->'project') = 'string')
    and (not value ? 'from' or jsonb_typeof(value->'from') = 'string')
    and (not value ? 'to' or jsonb_typeof(value->'to') = 'string')
  )
);
