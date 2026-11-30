-- What the owner's dashboard (/insights) reads, through api/insights.js.
-- All counting happens here, so a month of pointer paths never leaves the
-- database. Every function checks the server secret first.

-- Where a visit came from, in words the owner reads.
create or replace function site_analytics.channel(ad text, utm text, inapp text, ref text) returns text
language sql immutable set search_path = '' as $$
  select case
    when ad <> '' then 'Ad · ' || ad
    when utm <> '' then 'Campaign · ' || utm
    when ref ~ '(^|\.)google\.' then 'Google'
    when ref ~ '(^|\.)bing\.com$' then 'Bing'
    when ref ~ '(^|\.)duckduckgo\.com$' then 'DuckDuckGo'
    when ref ~ '(chatgpt\.com|openai\.com|perplexity\.ai|claude\.ai|gemini\.google)' then 'AI · ' || ref
    when ref ~ '(instagram\.com)' or inapp = 'Instagram' then 'Instagram'
    when ref ~ '(facebook\.com|fb\.me)' or inapp = 'Facebook' then 'Facebook'
    when ref ~ '(linkedin\.com|lnkd\.in)' or inapp = 'LinkedIn' then 'LinkedIn'
    when ref ~ '(^|\.)(t\.co|x\.com|twitter\.com)$' then 'X'
    when inapp = 'WhatsApp' or ref ~ 'whatsapp' then 'WhatsApp'
    when inapp <> '' then inapp
    when ref <> '' then ref
    else 'Direct'
  end;
$$;

-- A lead: a press that opens WhatsApp, an email, a call or a text to Yonatan.
create or replace function site_analytics.is_lead(t text, v jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select t = 'click' and coalesce(v->>'out', '') in ('whatsapp', 'email', 'phone', 'sms');
$$;

create or replace function site_analytics.totals(p_from timestamptz, p_to timestamptz) returns jsonb
language sql stable security definer set search_path = '' as $$
  with v as (
    select s.* from site_analytics.sessions s where s.started_at >= p_from and s.started_at < p_to and not s.bot
  ), l as (
    select distinct e.session_id from site_analytics.events e join v on v.id = e.session_id where site_analytics.is_lead(e.type, e.value)
  ), en as (
    select distinct e.session_id from site_analytics.events e join v on v.id = e.session_id
    where e.type in ('click', 'custom') or (e.type = 'scroll' and e.depth >= 50)
  )
  select jsonb_build_object(
    'visitors', (select count(distinct visitor_id) from v),
    'visits', (select count(*) from v),
    'pageviews', (select coalesce(sum(pageviews), 0) from v),
    'avgSec', (select coalesce(round(avg(extract(epoch from last_seen_at - started_at))), 0) from v),
    'engaged', (select count(*) from v where v.pageviews >= 2 or extract(epoch from last_seen_at - started_at) >= 15 or v.id in (select session_id from en)),
    'returning', (select count(*) from v where exists (select 1 from site_analytics.sessions p where p.visitor_id = v.visitor_id and p.started_at < v.started_at)),
    'leadVisits', (select count(*) from l),
    'leads', (select count(*) from site_analytics.events e join v on v.id = e.session_id where site_analytics.is_lead(e.type, e.value))
  );
$$;
revoke all on function site_analytics.totals(timestamptz, timestamptz) from public, anon, authenticated;

create or replace function public.yv_report(p_secret text, p_from timestamptz, p_to timestamptz)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  if not site_analytics.ok(p_secret) then raise exception 'denied' using errcode = '42501'; end if;
  with v as (
    select s.*, site_analytics.channel(s.ad_click, s.utm_source, s.in_app, s.referrer) as ch,
      extract(epoch from s.last_seen_at - s.started_at) as secs
    from site_analytics.sessions s where s.started_at >= p_from and s.started_at < p_to and not s.bot
  ), e as (
    select e.*, v.device as dev from site_analytics.events e join v on v.id = e.session_id
  ), leads as (
    select e.* from e where site_analytics.is_lead(e.type, e.value)
  ), lastpage as (
    select distinct on (session_id) session_id, path from e where type = 'page' order by session_id, seq desc
  )
  select jsonb_build_object(
    'range', jsonb_build_object('from', p_from, 'to', p_to),
    'totals', site_analytics.totals(p_from, p_to),
    'prev', site_analytics.totals(p_from - (p_to - p_from), p_from),
    'daily', (select coalesce(jsonb_agg(d order by d->>'day'), '[]') from (
        select jsonb_build_object('day', g::date,
          'visits', (select count(*) from v where (v.started_at at time zone 'Asia/Jerusalem')::date = g::date),
          'visitors', (select count(distinct visitor_id) from v where (v.started_at at time zone 'Asia/Jerusalem')::date = g::date),
          'leads', (select count(distinct session_id) from leads where (leads.at at time zone 'Asia/Jerusalem')::date = g::date)) d
        from generate_series((p_from at time zone 'Asia/Jerusalem')::date, ((p_to - interval '1 second') at time zone 'Asia/Jerusalem')::date, interval '1 day') g) x),
    'sources', (select coalesce(jsonb_agg(x order by (x->>'visits')::int desc), '[]') from (
        select jsonb_build_object('name', ch, 'visits', count(*), 'visitors', count(distinct visitor_id),
          'leads', count(*) filter (where v.id in (select session_id from leads)), 'avgSec', round(avg(secs))) x
        from v group by ch order by count(*) desc limit 20) y),
    'campaigns', (select coalesce(jsonb_agg(x), '[]') from (
        select jsonb_build_object('source', utm_source, 'medium', utm_medium, 'campaign', utm_campaign, 'visits', count(*),
          'leads', count(*) filter (where v.id in (select session_id from leads))) x
        from v where utm_source <> '' or utm_campaign <> '' group by utm_source, utm_medium, utm_campaign order by count(*) desc limit 15) y),
    'landing', (select coalesce(jsonb_agg(x), '[]') from (
        select jsonb_build_object('path', landing_path, 'visits', count(*), 'leads', count(*) filter (where v.id in (select session_id from leads))) x
        from v group by landing_path order by count(*) desc limit 15) y),
    'pages', (select coalesce(jsonb_agg(x), '[]') from (
        select jsonb_build_object('path', p.path,
          'views', count(*) filter (where p.type = 'page'),
          'visits', count(distinct p.session_id),
          'avgMs', coalesce(round(avg((p.value->>'ms')::float) filter (where p.type = 'leave')), 0),
          'avgDepth', coalesce(round(avg((p.value->>'depth')::float) filter (where p.type = 'leave')), 0),
          'exits', (select count(*) from lastpage lp where lp.path = p.path),
          'leads', count(*) filter (where site_analytics.is_lead(p.type, p.value))) x
        from e p group by p.path having count(*) filter (where p.type = 'page') > 0 order by count(*) filter (where p.type = 'page') desc limit 40) y),
    'scroll', (select coalesce(jsonb_agg(x), '[]') from (
        select jsonb_build_object('path', path, 'visits', count(distinct session_id),
          'd25', count(distinct session_id) filter (where type = 'scroll' and depth >= 25),
          'd50', count(distinct session_id) filter (where type = 'scroll' and depth >= 50),
          'd75', count(distinct session_id) filter (where type = 'scroll' and depth >= 75),
          'd100', count(distinct session_id) filter (where type = 'scroll' and depth >= 100)) x
        from e where type in ('page', 'scroll') group by path order by count(distinct session_id) desc limit 8) y),
    'clicks', (select coalesce(jsonb_agg(x), '[]') from (
        select jsonb_build_object('name', name, 'target', target, 'path', path, 'count', count(*), 'visits', count(distinct session_id), 'out', max(value->>'out')) x
        from e where type = 'click' and (name <> '' or target <> '') group by name, target, path order by count(*) desc limit 40) y),
    'leadTypes', (select coalesce(jsonb_object_agg(k, n), '{}') from (select value->>'out' k, count(*) n from leads group by value->>'out') y),
    'leadPages', (select coalesce(jsonb_agg(x), '[]') from (
        select jsonb_build_object('path', path, 'type', value->>'out', 'count', count(*)) x from leads group by path, value->>'out' order by count(*) desc limit 20) y),
    'leadList', (select coalesce(jsonb_agg(x order by x->>'at' desc), '[]') from (
        select jsonb_build_object('at', l.at, 'type', l.value->>'out', 'path', l.path, 'label', l.name, 'session', l.session_id,
          'device', v.device, 'city', v.city, 'country', v.country, 'source', v.ch, 'model', v.model) x
        from leads l join v on v.id = l.session_id order by l.at desc limit 50) y),
    'projects', (select coalesce(jsonb_agg(x), '[]') from (
        select jsonb_build_object('project', value->>'project', 'opens', count(*), 'visits', count(distinct session_id)) x
        from e where type = 'custom' and name = 'project_open' group by value->>'project' order by count(*) desc) y),
    'caseStudies', (select coalesce(jsonb_agg(x), '[]') from (
        select jsonb_build_object('path', path, 'views', count(*), 'visits', count(distinct session_id)) x
        from e where type = 'page' and path ~ '^/(he|en)/work/' group by path order by count(*) desc) y),
    'steps', (select coalesce(jsonb_object_agg(name, n), '{}') from (select name, count(*) n from e where type = 'custom' group by name) y),
    'langSwitch', (select coalesce(jsonb_object_agg(k, n), '{}') from (select value->>'to' k, count(*) n from e where type = 'custom' and name = 'lang_switch' group by value->>'to') y),
    'locale', (select coalesce(jsonb_object_agg(k, n), '{}') from (select coalesce(nullif(locale, ''), '?') k, count(*) n from v group by coalesce(nullif(locale, ''), '?')) y),
    'devices', (select coalesce(jsonb_object_agg(device, n), '{}') from (select device, count(*) n from v group by device) y),
    'os', (select coalesce(jsonb_agg(x), '[]') from (select jsonb_build_object('name', coalesce(nullif(os, ''), 'Other'), 'n', count(*)) x from v group by os order by count(*) desc limit 8) y),
    'browsers', (select coalesce(jsonb_agg(x), '[]') from (select jsonb_build_object('name', coalesce(nullif(browser, ''), 'Other'), 'n', count(*)) x from v group by browser order by count(*) desc limit 8) y),
    'models', (select coalesce(jsonb_agg(x), '[]') from (select jsonb_build_object('name', model, 'n', count(*)) x from v where model <> '' group by model order by count(*) desc limit 10) y),
    'countries', (select coalesce(jsonb_agg(x), '[]') from (select jsonb_build_object('name', coalesce(nullif(country, ''), '?'), 'n', count(*), 'leads', count(*) filter (where v.id in (select session_id from leads))) x from v group by country order by count(*) desc limit 12) y),
    'cities', (select coalesce(jsonb_agg(x), '[]') from (select jsonb_build_object('name', city, 'country', country, 'n', count(*)) x from v where city <> '' group by city, country order by count(*) desc limit 15) y),
    'languages', (select coalesce(jsonb_agg(x), '[]') from (select jsonb_build_object('name', split_part(coalesce(traits->>'languages', ''), ',', 1), 'n', count(*)) x from v where coalesce(traits->>'languages', '') <> '' group by split_part(coalesce(traits->>'languages', ''), ',', 1) order by count(*) desc limit 10) y),
    'inApp', (select coalesce(jsonb_object_agg(in_app, n), '{}') from (select in_app, count(*) n from v where in_app <> '' group by in_app) y),
    'net', (select coalesce(jsonb_object_agg(k, n), '{}') from (select traits->>'net' k, count(*) n from v where coalesce(traits->>'net', '') <> '' group by traits->>'net') y),
    'hours', (select coalesce(jsonb_agg(x), '[]') from (
        select jsonb_build_object('dow', dw, 'hour', hr, 'n', count(*)) x from (
          select extract(dow from started_at at time zone 'Asia/Jerusalem')::int dw, extract(hour from started_at at time zone 'Asia/Jerusalem')::int hr from v) h
        group by dw, hr) y),
    'perf', (select coalesce(jsonb_agg(x), '[]') from (
        select jsonb_build_object('device', dev, 'n', count(*),
          'lcp', round(percentile_cont(0.75) within group (order by (value->>'lcp')::float) filter (where value ? 'lcp')),
          'inp', round(percentile_cont(0.75) within group (order by (value->>'inp')::float) filter (where value ? 'inp')),
          'cls', round((percentile_cont(0.75) within group (order by (value->>'cls')::float) filter (where value ? 'cls'))::numeric / 1000, 3),
          'ttfb', round(percentile_cont(0.75) within group (order by (value->>'ttfb')::float) filter (where value ? 'ttfb'))) x
        from e where type = 'perf' group by dev) y),
    'perfPages', (select coalesce(jsonb_agg(x), '[]') from (
        select jsonb_build_object('path', path, 'n', count(*),
          'lcp', round(percentile_cont(0.75) within group (order by (value->>'lcp')::float) filter (where value ? 'lcp')),
          'inp', round(percentile_cont(0.75) within group (order by (value->>'inp')::float) filter (where value ? 'inp'))) x
        from e where type = 'perf' group by path order by count(*) desc limit 12) y),
    'rage', (select coalesce(jsonb_agg(x), '[]') from (select jsonb_build_object('name', name, 'target', target, 'path', path, 'n', count(*)) x from e where type = 'rage' group by name, target, path order by count(*) desc limit 15) y),
    'dead', (select coalesce(jsonb_agg(x), '[]') from (select jsonb_build_object('name', name, 'target', target, 'path', path, 'n', count(*)) x from e where type = 'click' and coalesce((value->>'dead')::boolean, false) group by name, target, path order by count(*) desc limit 15) y),
    'errors', (select coalesce(jsonb_agg(x), '[]') from (select jsonb_build_object('name', name, 'path', path, 'n', count(*), 'visits', count(distinct session_id), 'last', max(at)) x from e where type = 'error' group by name, path order by count(*) desc limit 15) y),
    'copies', (select coalesce(jsonb_agg(x), '[]') from (select jsonb_build_object('text', name, 'path', path, 'n', count(*)) x from e where type = 'copy' group by name, path order by count(*) desc limit 15) y),
    'offline', (select count(*) from e where type = 'net' and name = 'offline')
  ) into r;
  return r;
end $$;

create or replace function public.yv_visits(p_secret text, p_from timestamptz, p_to timestamptz, p_filter text, p_limit int, p_offset int)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  if not site_analytics.ok(p_secret) then raise exception 'denied' using errcode = '42501'; end if;
  with v as (
    select s.*, site_analytics.channel(s.ad_click, s.utm_source, s.in_app, s.referrer) as ch,
      exists (select 1 from site_analytics.events e where e.session_id = s.id and site_analytics.is_lead(e.type, e.value)) as lead,
      (select count(*) from site_analytics.sessions p where p.visitor_id = s.visitor_id and p.started_at < s.started_at) + 1 as nth
    from site_analytics.sessions s
    where s.started_at >= p_from and s.started_at < p_to and not s.bot
  ), f as (
    select * from v where case coalesce(p_filter, 'all')
      when 'leads' then lead when 'returning' then nth > 1 when 'live' then last_seen_at > now() - interval '5 minutes'
      when 'mobile' then device = 'mobile' when 'desktop' then device <> 'mobile' else true end
  )
  select jsonb_build_object('total', (select count(*) from f), 'rows', coalesce((select jsonb_agg(x order by x->>'startedAt' desc) from (
    select jsonb_build_object('id', id, 'visitor', visitor_id, 'startedAt', started_at, 'lastSeenAt', last_seen_at,
      'secs', round(extract(epoch from last_seen_at - started_at)), 'pages', pageviews, 'events', events,
      'device', device, 'os', os, 'browser', browser, 'model', model, 'city', city, 'country', country, 'locale', locale,
      'landing', landing_path, 'source', ch, 'lead', lead, 'nth', nth, 'live', last_seen_at > now() - interval '5 minutes',
      'path', (select e.path from site_analytics.events e where e.session_id = f.id and e.type = 'page' order by e.seq desc limit 1)) x
    from f order by started_at desc limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0)) y), '[]'))
  into r;
  return r;
end $$;

create or replace function public.yv_visit(p_secret text, p_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  if not site_analytics.ok(p_secret) then raise exception 'denied' using errcode = '42501'; end if;
  select jsonb_build_object(
    'session', (to_jsonb(s) - 'ip_hash') || jsonb_build_object('source', site_analytics.channel(s.ad_click, s.utm_source, s.in_app, s.referrer)),
    'events', coalesce((select jsonb_agg(jsonb_build_object('seq', e.seq, 'at', e.at, 'type', e.type, 'path', e.path, 'name', e.name, 'target', e.target,
        'x', e.x, 'y', e.y, 'depth', e.depth, 'value', e.value) order by e.seq) from site_analytics.events e where e.session_id = s.id), '[]'),
    'history', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'startedAt', p.started_at, 'pages', p.pageviews,
        'secs', round(extract(epoch from p.last_seen_at - p.started_at)), 'source', site_analytics.channel(p.ad_click, p.utm_source, p.in_app, p.referrer)) order by p.started_at desc)
      from site_analytics.sessions p where p.visitor_id = s.visitor_id), '[]'),
    'peers', (select count(distinct p.visitor_id) from site_analytics.sessions p where s.ip_hash <> '' and p.ip_hash = s.ip_hash and p.visitor_id <> s.visitor_id)
  ) into r from site_analytics.sessions s where s.id = p_id;
  return r;
end $$;

-- Presses on one page, for the tap map: [x, y, rage, dead, label].
create or replace function public.yv_taps(p_secret text, p_from timestamptz, p_to timestamptz, p_path text, p_device text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  if not site_analytics.ok(p_secret) then raise exception 'denied' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(jsonb_build_array(round(e.x::numeric, 3), round(e.y::numeric, 3), e.type = 'rage', coalesce((e.value->>'dead')::boolean, false), e.name)), '[]') into r
  from (select e.* from site_analytics.events e join site_analytics.sessions s on s.id = e.session_id
        where e.type in ('click', 'rage') and e.x is not null and e.path = p_path and not s.bot
          and s.started_at >= p_from and s.started_at < p_to and (coalesce(p_device, '') = '' or s.device = p_device)
        order by e.at desc limit 4000) e;
  return r;
end $$;

create or replace function public.yv_live(p_secret text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  if not site_analytics.ok(p_secret) then raise exception 'denied' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(x order by x->>'lastSeenAt' desc), '[]') into r from (
    select jsonb_build_object('id', s.id, 'lastSeenAt', s.last_seen_at, 'startedAt', s.started_at, 'device', s.device, 'model', s.model,
      'city', s.city, 'country', s.country, 'source', site_analytics.channel(s.ad_click, s.utm_source, s.in_app, s.referrer), 'pages', s.pageviews,
      'path', (select e.path from site_analytics.events e where e.session_id = s.id and e.type = 'page' order by e.seq desc limit 1)) x
    from site_analytics.sessions s where s.last_seen_at > now() - interval '5 minutes' and not s.bot) y;
  return r;
end $$;

do $$ declare f text; begin
  foreach f in array array['yv_report(text,timestamptz,timestamptz)', 'yv_visits(text,timestamptz,timestamptz,text,int,int)', 'yv_visit(text,text)', 'yv_taps(text,timestamptz,timestamptz,text,text)', 'yv_live(text)'] loop
    execute format('revoke all on function public.%s from public, authenticated', f);
    execute format('grant execute on function public.%s to anon', f);
  end loop;
end $$;
revoke all on function site_analytics.channel(text,text,text,text) from public, anon, authenticated;
revoke all on function site_analytics.is_lead(text,jsonb) from public, anon, authenticated;
