-- Mova Help, phase 1 (2026-12-04): Support Articles.
-- Stylist-only help articles that Mova Help shows in the app and (phase 2) answers from. They are separate
-- from the public Guides & blog: never public, never indexed, and each one knows which app screens it is
-- about and where "Take me there" goes. Bodies use the same block format as guides and pass the same
-- validator (mova_blog_body_problem), so the editor and renderer are shared.
-- Usage is recorded in mova_help_events for the admin Help dashboard (phase 2 adds chat events).

create function public.mova_support_body_text(p_body jsonb) returns text
language sql immutable set search_path = pg_catalog, public as $$
  select coalesce(string_agg(value #>> '{}', ' '), '')
  from jsonb_path_query(coalesce(p_body, '[]'::jsonb), 'strict $.**.text') as value
  where jsonb_typeof(value) = 'string';
$$;

create function public.mova_support_search_doc(p_title text, p_summary text, p_keywords text[], p_body jsonb) returns tsvector
language sql immutable set search_path = pg_catalog, public as $$
  select setweight(to_tsvector('english', coalesce(p_title, '')), 'A')
      || setweight(to_tsvector('english', array_to_string(coalesce(p_keywords, '{}'), ' ')), 'A')
      || setweight(to_tsvector('english', coalesce(p_summary, '')), 'B')
      || setweight(to_tsvector('english', public.mova_support_body_text(p_body)), 'C');
$$;

create table public.mova_support_articles (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) between 3 and 120),
  title text not null check (length(btrim(title)) between 1 and 120),
  summary text not null default '' check (length(summary) <= 240),
  topic text not null check (topic in ('getting_started', 'booking_calendar', 'payments', 'clients', 'reviews', 'ai_growth', 'account')),
  screens text[] not null default '{}' check (cardinality(screens) <= 8),
  keywords text[] not null default '{}' check (cardinality(keywords) <= 20),
  body jsonb not null default '[]'::jsonb,
  app_path text check (app_path is null or (app_path ~ '^[a-z0-9][a-z0-9/_-]{0,119}$' and app_path not like '%//%')),
  status text not null default 'draft' check (status in ('draft', 'published')),
  sort_order integer not null default 100 check (sort_order between 0 and 10000),
  reviewed_at timestamptz,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  search tsvector generated always as (public.mova_support_search_doc(title, summary, keywords, body)) stored
);
create index mova_support_articles_search_idx on public.mova_support_articles using gin (search);
create index mova_support_articles_screens_idx on public.mova_support_articles using gin (screens);
create index mova_support_articles_topic_idx on public.mova_support_articles (topic, sort_order, title);
alter table public.mova_support_articles enable row level security;
revoke all on public.mova_support_articles from public, anon, authenticated;
grant select on public.mova_support_articles to service_role;

-- One row per Help action. No client data is ever stored here: queries are what the stylist typed into Help.
create table public.mova_help_events (
  id uuid primary key default gen_random_uuid(),
  artist_business_id uuid not null references public.mova_artist_businesses(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  kind text not null check (kind in ('open', 'search', 'topic', 'article_view', 'article_feedback', 'take_me_there')),
  article_id uuid references public.mova_support_articles(id) on delete set null,
  screen text check (screen is null or screen ~ '^[a-z0-9_]{1,40}$'),
  query text check (query is null or length(query) <= 300),
  result_count integer check (result_count is null or result_count >= 0),
  helpful boolean,
  created_at timestamptz not null default now()
);
create index mova_help_events_created_idx on public.mova_help_events (created_at desc);
create index mova_help_events_article_idx on public.mova_help_events (article_id, created_at desc) where article_id is not null;
create index mova_help_events_user_idx on public.mova_help_events (user_id, created_at desc);
alter table public.mova_help_events enable row level security;
revoke all on public.mova_help_events from public, anon, authenticated;
grant select on public.mova_help_events to service_role;

/* ---------------- Shared helpers ---------------- */

create function public.mova_support_topic_label(p_topic text) returns text
language sql immutable set search_path = pg_catalog, public as $$
  select case p_topic
    when 'getting_started' then 'Getting started'
    when 'booking_calendar' then 'Booking & calendar'
    when 'payments' then 'Payments & payouts'
    when 'clients' then 'Clients & notes'
    when 'reviews' then 'Reviews'
    when 'ai_growth' then 'AI & growth'
    when 'account' then 'Your page, plan & account'
  end;
$$;

create function public.mova_support_article_card(a public.mova_support_articles) returns jsonb
language sql stable set search_path = pg_catalog, public as $$
  select jsonb_build_object('id', a.id, 'slug', a.slug, 'title', a.title, 'summary', a.summary, 'topic', a.topic, 'app_path', a.app_path);
$$;

create function public.mova_support_article_admin_json(a public.mova_support_articles) returns jsonb
language sql stable set search_path = pg_catalog, public as $$
  select jsonb_build_object(
    'id', a.id, 'slug', a.slug, 'title', a.title, 'summary', a.summary, 'topic', a.topic,
    'screens', to_jsonb(a.screens), 'keywords', to_jsonb(a.keywords), 'body', a.body, 'app_path', a.app_path,
    'status', a.status, 'sort_order', a.sort_order, 'reviewed_at', a.reviewed_at, 'published_at', a.published_at,
    'created_at', a.created_at, 'updated_at', a.updated_at
  );
$$;

-- The stylist must belong to the business they ask about. Returns their user id.
create function public.mova_help_require_member(p_business_id uuid) returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null or p_business_id is null or not public.mova_has_artist_membership(p_business_id) then
    raise exception using errcode = '42501', message = 'NOT_A_MEMBER';
  end if;
  return v_user;
end $$;

-- At most 300 Help events per person an hour, so a stuck client can't flood the table.
create function public.mova_help_record(
  p_business_id uuid, p_user uuid, p_kind text, p_article uuid, p_screen text, p_query text, p_count integer, p_helpful boolean
) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if (select count(*) from public.mova_help_events where user_id = p_user and created_at > now() - interval '1 hour') >= 300 then
    return;
  end if;
  insert into public.mova_help_events (artist_business_id, user_id, kind, article_id, screen, query, result_count, helpful)
  values (p_business_id, p_user, p_kind, p_article,
    case when p_screen ~ '^[a-z0-9_]{1,40}$' then p_screen end,
    nullif(left(btrim(coalesce(p_query, '')), 300), ''), p_count, p_helpful);
end $$;

-- Published articles matching a search, best first. Falls back to a title match when full-text finds nothing.
create function public.mova_support_search(p_query text, p_limit integer default 8) returns setof public.mova_support_articles
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_q text := left(btrim(coalesce(p_query, '')), 300); v_ts tsquery; v_any tsquery;
begin
  if v_q = '' then return; end if;
  v_ts := websearch_to_tsquery('english', v_q);
  -- Any-word match too, so "deposit not showing" still finds the deposits article.
  select to_tsquery('english', string_agg(quote_literal(lexeme) || ':*', ' | ')) into v_any
  from unnest(tsvector_to_array(to_tsvector('english', v_q))) as lexeme;
  return query
    select a.* from public.mova_support_articles a
    where a.status = 'published' and ((v_ts::text <> '' and a.search @@ v_ts) or (v_any is not null and a.search @@ v_any))
    order by (case when v_ts::text <> '' and a.search @@ v_ts then 1 else 0 end) desc,
             ts_rank(a.search, coalesce(v_any, v_ts)) desc, a.sort_order, a.title
    limit greatest(1, least(coalesce(p_limit, 8), 20));
  if not found then
    return query select a.* from public.mova_support_articles a
      where a.status = 'published' and a.title ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%'
      order by a.sort_order, a.title limit greatest(1, least(coalesce(p_limit, 8), 20));
  end if;
end $$;

/* ---------------- Stylist reads ---------------- */

-- Help home: suggestions for the screen the stylist came from, the topics, and the most-read articles.
create function public.mova_help_home(p_business_id uuid, p_screen text default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_user uuid := public.mova_help_require_member(p_business_id); v_screen text := lower(btrim(coalesce(p_screen, '')));
begin
  perform public.mova_help_record(p_business_id, v_user, 'open', null, v_screen, null, null, null);
  return jsonb_build_object(
    'suggested', coalesce((select jsonb_agg(public.mova_support_article_card(a) order by a.sort_order, a.title)
      from (select * from public.mova_support_articles where status = 'published' and v_screen <> '' and v_screen = any(screens)
            order by sort_order, title limit 3) a), '[]'::jsonb),
    'topics', coalesce((select jsonb_agg(jsonb_build_object('topic', t.topic, 'label', public.mova_support_topic_label(t.topic), 'count', t.n)
        order by array_position(array['getting_started','booking_calendar','payments','clients','reviews','ai_growth','account'], t.topic))
      from (select topic, count(*) as n from public.mova_support_articles where status = 'published' group by topic) t), '[]'::jsonb),
    'popular', coalesce((select jsonb_agg(public.mova_support_article_card(a) order by p.n desc, a.title)
      from (select article_id, count(*) as n from public.mova_help_events
            where kind = 'article_view' and created_at > now() - interval '30 days' and article_id is not null
            group by article_id order by count(*) desc limit 4) p
      join public.mova_support_articles a on a.id = p.article_id and a.status = 'published'), '[]'::jsonb)
  );
end $$;

create function public.mova_help_search(p_business_id uuid, p_query text, p_screen text default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_user uuid := public.mova_help_require_member(p_business_id); v_results jsonb;
begin
  if length(btrim(coalesce(p_query, ''))) < 2 then return jsonb_build_object('results', '[]'::jsonb); end if;
  select coalesce(jsonb_agg(public.mova_support_article_card(a)), '[]'::jsonb) into v_results from public.mova_support_search(p_query, 8) a;
  perform public.mova_help_record(p_business_id, v_user, 'search', null, p_screen, p_query, jsonb_array_length(v_results), null);
  return jsonb_build_object('results', v_results);
end $$;

create function public.mova_help_topic(p_business_id uuid, p_topic text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_user uuid := public.mova_help_require_member(p_business_id);
begin
  if public.mova_support_topic_label(p_topic) is null then raise exception using errcode = '22023', message = 'TOPIC_INVALID'; end if;
  perform public.mova_help_record(p_business_id, v_user, 'topic', null, null, p_topic, null, null);
  return jsonb_build_object('topic', p_topic, 'label', public.mova_support_topic_label(p_topic),
    'articles', coalesce((select jsonb_agg(public.mova_support_article_card(a) order by a.sort_order, a.title)
      from public.mova_support_articles a where a.status = 'published' and a.topic = p_topic), '[]'::jsonb));
end $$;

create function public.mova_help_article(p_business_id uuid, p_slug text, p_screen text default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_user uuid := public.mova_help_require_member(p_business_id); v_a public.mova_support_articles%rowtype;
begin
  select * into v_a from public.mova_support_articles where slug = lower(btrim(coalesce(p_slug, ''))) and status = 'published';
  if not found then raise exception using errcode = 'P0002', message = 'ARTICLE_NOT_FOUND'; end if;
  perform public.mova_help_record(p_business_id, v_user, 'article_view', v_a.id, p_screen, null, null, null);
  return public.mova_support_article_card(v_a) || jsonb_build_object(
    'body', v_a.body, 'topic_label', public.mova_support_topic_label(v_a.topic),
    'updated_at', greatest(v_a.updated_at, coalesce(v_a.reviewed_at, v_a.updated_at)),
    'related', coalesce((select jsonb_agg(public.mova_support_article_card(r) order by r.sort_order, r.title)
      from (select * from public.mova_support_articles where status = 'published' and topic = v_a.topic and id <> v_a.id
            order by sort_order, title limit 3) r), '[]'::jsonb));
end $$;

-- Was this helpful? and Take me there taps. One feedback per person per article per day counts.
create function public.mova_help_track(p_business_id uuid, p_kind text, p_article_id uuid, p_helpful boolean default null, p_screen text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_user uuid := public.mova_help_require_member(p_business_id);
begin
  if p_kind not in ('article_feedback', 'take_me_there') then raise exception using errcode = '22023', message = 'KIND_INVALID'; end if;
  if not exists (select 1 from public.mova_support_articles where id = p_article_id and status = 'published') then
    raise exception using errcode = 'P0002', message = 'ARTICLE_NOT_FOUND';
  end if;
  if p_kind = 'article_feedback' then
    if p_helpful is null then raise exception using errcode = '22023', message = 'HELPFUL_REQUIRED'; end if;
    delete from public.mova_help_events where user_id = v_user and article_id = p_article_id and kind = 'article_feedback' and created_at > now() - interval '1 day';
  end if;
  perform public.mova_help_record(p_business_id, v_user, p_kind, p_article_id, p_screen, null, null, case when p_kind = 'article_feedback' then p_helpful end);
end $$;

/* ---------------- Admin ---------------- */

create function public.mova_admin_support_articles(p_status text default 'all', p_topic text default null, p_search text default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_q text := nullif(btrim(coalesce(p_search, '')), '');
begin
  perform public.mova_require_platform_admin();
  if p_status not in ('all', 'draft', 'published') then raise exception using errcode = '22023', message = 'STATUS_INVALID'; end if;
  return jsonb_build_object(
    'articles', coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.id, 'slug', a.slug, 'title', a.title, 'topic', a.topic, 'status', a.status, 'screens', to_jsonb(a.screens),
        'updated_at', a.updated_at, 'reviewed_at', a.reviewed_at, 'published_at', a.published_at,
        'views_30d', coalesce(s.views, 0), 'helpful_30d', coalesce(s.yes, 0), 'not_helpful_30d', coalesce(s.no, 0)
      ) order by a.topic, a.sort_order, a.title)
      from public.mova_support_articles a
      left join (select article_id,
          count(*) filter (where kind = 'article_view') as views,
          count(*) filter (where kind = 'article_feedback' and helpful) as yes,
          count(*) filter (where kind = 'article_feedback' and not helpful) as no
        from public.mova_help_events where created_at > now() - interval '30 days' and article_id is not null group by article_id) s on s.article_id = a.id
      where (p_status = 'all' or a.status = p_status)
        and (p_topic is null or a.topic = p_topic)
        and (v_q is null or a.title ilike '%' || v_q || '%' or a.slug ilike '%' || v_q || '%' or v_q = any(a.keywords))), '[]'::jsonb),
    'counts', jsonb_build_object(
      'all', (select count(*) from public.mova_support_articles),
      'draft', (select count(*) from public.mova_support_articles where status = 'draft'),
      'published', (select count(*) from public.mova_support_articles where status = 'published'))
  );
end $$;

create function public.mova_admin_support_article_get(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_a public.mova_support_articles%rowtype;
begin
  perform public.mova_require_platform_admin();
  select * into v_a from public.mova_support_articles where id = p_id;
  if not found then raise exception using errcode = 'P0002', message = 'ARTICLE_NOT_FOUND'; end if;
  return public.mova_support_article_admin_json(v_a);
end $$;

-- Saves the article's fields. A new article starts as a draft; saving a published one updates it live.
-- p_mark_reviewed records that someone checked it against the app today.
create function public.mova_admin_support_article_save(p_id uuid, p_fields jsonb, p_mark_reviewed boolean default false)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_admin uuid := public.mova_require_platform_admin();
  v_slug text; v_problem text; v_screens text[] := '{}'; v_keywords text[] := '{}'; v_path text; v_a public.mova_support_articles%rowtype;
  v_item jsonb;
begin
  if p_fields is null or jsonb_typeof(p_fields) <> 'object' then raise exception using errcode = '22023', message = 'FIELDS_INVALID'; end if;
  if p_id is not null and not exists (select 1 from public.mova_support_articles where id = p_id) then
    raise exception using errcode = 'P0002', message = 'ARTICLE_NOT_FOUND';
  end if;
  v_slug := lower(btrim(coalesce(p_fields ->> 'slug', '')));
  if not coalesce(v_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(v_slug) between 3 and 120, false) then raise exception using errcode = '22023', message = 'SLUG_INVALID'; end if;
  if exists (select 1 from public.mova_support_articles where slug = v_slug and id is distinct from p_id) then raise exception using errcode = '23505', message = 'SLUG_TAKEN'; end if;
  if not public.mova_blog_text_ok(p_fields -> 'title', 1, 120) then raise exception using errcode = '22023', message = 'TITLE_INVALID'; end if;
  if not public.mova_blog_text_ok(coalesce(p_fields -> 'summary', '""'::jsonb), 0, 240) then raise exception using errcode = '22023', message = 'SUMMARY_TOO_LONG'; end if;
  if public.mova_support_topic_label(p_fields ->> 'topic') is null then raise exception using errcode = '22023', message = 'TOPIC_INVALID'; end if;
  v_problem := public.mova_blog_body_problem(p_fields -> 'body');
  if v_problem is not null then raise exception using errcode = '22023', message = v_problem; end if;
  if coalesce(jsonb_typeof(p_fields -> 'screens'), 'null') <> 'null' then
    if jsonb_typeof(p_fields -> 'screens') <> 'array' or jsonb_array_length(p_fields -> 'screens') > 8 then raise exception using errcode = '22023', message = 'SCREENS_INVALID'; end if;
    for v_item in select value from jsonb_array_elements(p_fields -> 'screens') loop
      if not coalesce(jsonb_typeof(v_item) = 'string' and (v_item #>> '{}') ~ '^[a-z0-9_]{1,40}$', false) then raise exception using errcode = '22023', message = 'SCREENS_INVALID'; end if;
    end loop;
    select coalesce(array_agg(distinct value #>> '{}' order by value #>> '{}'), '{}') into v_screens from jsonb_array_elements(p_fields -> 'screens');
  end if;
  if coalesce(jsonb_typeof(p_fields -> 'keywords'), 'null') <> 'null' then
    if jsonb_typeof(p_fields -> 'keywords') <> 'array' or jsonb_array_length(p_fields -> 'keywords') > 20 then raise exception using errcode = '22023', message = 'KEYWORDS_INVALID'; end if;
    for v_item in select value from jsonb_array_elements(p_fields -> 'keywords') loop
      if not public.mova_blog_text_ok(v_item, 1, 60) then raise exception using errcode = '22023', message = 'KEYWORDS_INVALID'; end if;
    end loop;
    select coalesce(array_agg(distinct lower(btrim(value #>> '{}')) order by lower(btrim(value #>> '{}'))), '{}') into v_keywords from jsonb_array_elements(p_fields -> 'keywords');
  end if;
  v_path := nullif(btrim(coalesce(p_fields ->> 'app_path', '')), '');
  if v_path is not null and not (v_path ~ '^[a-z0-9][a-z0-9/_-]{0,119}$' and v_path not like '%//%') then raise exception using errcode = '22023', message = 'APP_PATH_INVALID'; end if;
  if coalesce(jsonb_typeof(p_fields -> 'sort_order'), 'null') not in ('null', 'number') or coalesce((p_fields ->> 'sort_order')::numeric, 100) not between 0 and 10000 then
    raise exception using errcode = '22023', message = 'SORT_ORDER_INVALID';
  end if;

  if p_id is null then
    insert into public.mova_support_articles (slug, title, summary, topic, screens, keywords, body, app_path, sort_order, reviewed_at, updated_by)
    values (v_slug, btrim(p_fields ->> 'title'), btrim(coalesce(p_fields ->> 'summary', '')), p_fields ->> 'topic', v_screens, v_keywords,
      p_fields -> 'body', v_path, coalesce((p_fields ->> 'sort_order')::integer, 100), case when p_mark_reviewed then now() end, v_admin)
    returning * into v_a;
    perform public.mova_admin_log('support_article.created', 'support_article', v_a.id::text, null, null, jsonb_build_object('slug', v_a.slug));
  else
    update public.mova_support_articles set slug = v_slug, title = btrim(p_fields ->> 'title'), summary = btrim(coalesce(p_fields ->> 'summary', '')),
      topic = p_fields ->> 'topic', screens = v_screens, keywords = v_keywords, body = p_fields -> 'body', app_path = v_path,
      sort_order = coalesce((p_fields ->> 'sort_order')::integer, 100), reviewed_at = case when p_mark_reviewed then now() else reviewed_at end,
      updated_at = now(), updated_by = v_admin
    where id = p_id returning * into v_a;
    perform public.mova_admin_log('support_article.updated', 'support_article', v_a.id::text, null, null, jsonb_build_object('slug', v_a.slug, 'status', v_a.status));
  end if;
  return public.mova_support_article_admin_json(v_a);
end $$;

create function public.mova_admin_support_article_set_status(p_id uuid, p_status text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_admin uuid := public.mova_require_platform_admin(); v_a public.mova_support_articles%rowtype;
begin
  if p_status not in ('draft', 'published') then raise exception using errcode = '22023', message = 'STATUS_INVALID'; end if;
  update public.mova_support_articles set status = p_status,
    published_at = case when p_status = 'published' then coalesce(published_at, now()) else published_at end,
    updated_at = now(), updated_by = v_admin
  where id = p_id returning * into v_a;
  if not found then raise exception using errcode = 'P0002', message = 'ARTICLE_NOT_FOUND'; end if;
  if p_status = 'published' and jsonb_array_length(v_a.body) = 0 then raise exception using errcode = '22023', message = 'BODY_EMPTY'; end if;
  perform public.mova_admin_log(case when p_status = 'published' then 'support_article.published' else 'support_article.unpublished' end,
    'support_article', v_a.id::text, null, null, jsonb_build_object('slug', v_a.slug));
  return public.mova_support_article_admin_json(v_a);
end $$;

create function public.mova_admin_support_article_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_a public.mova_support_articles%rowtype;
begin
  perform public.mova_require_platform_admin();
  select * into v_a from public.mova_support_articles where id = p_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'ARTICLE_NOT_FOUND'; end if;
  if v_a.status = 'published' then raise exception using errcode = '55000', message = 'UNPUBLISH_BEFORE_DELETE'; end if;
  delete from public.mova_support_articles where id = p_id;
  perform public.mova_admin_log('support_article.deleted', 'support_article', p_id::text, null, null, jsonb_build_object('slug', v_a.slug));
end $$;

/* ---------------- Grants ---------------- */

revoke all on function public.mova_support_body_text(jsonb) from public, anon, authenticated;
revoke all on function public.mova_support_search_doc(text, text, text[], jsonb) from public, anon, authenticated;
revoke all on function public.mova_support_topic_label(text) from public, anon, authenticated;
revoke all on function public.mova_support_article_card(public.mova_support_articles) from public, anon, authenticated;
revoke all on function public.mova_support_article_admin_json(public.mova_support_articles) from public, anon, authenticated;
revoke all on function public.mova_help_require_member(uuid) from public, anon, authenticated;
revoke all on function public.mova_help_record(uuid, uuid, text, uuid, text, text, integer, boolean) from public, anon, authenticated;
revoke all on function public.mova_support_search(text, integer) from public, anon, authenticated;
grant execute on function public.mova_support_search(text, integer) to service_role;
revoke all on function public.mova_help_home(uuid, text) from public, anon;
revoke all on function public.mova_help_search(uuid, text, text) from public, anon;
revoke all on function public.mova_help_topic(uuid, text) from public, anon;
revoke all on function public.mova_help_article(uuid, text, text) from public, anon;
revoke all on function public.mova_help_track(uuid, text, uuid, boolean, text) from public, anon;
grant execute on function public.mova_help_home(uuid, text) to authenticated;
grant execute on function public.mova_help_search(uuid, text, text) to authenticated;
grant execute on function public.mova_help_topic(uuid, text) to authenticated;
grant execute on function public.mova_help_article(uuid, text, text) to authenticated;
grant execute on function public.mova_help_track(uuid, text, uuid, boolean, text) to authenticated;
revoke all on function public.mova_admin_support_articles(text, text, text) from public, anon;
revoke all on function public.mova_admin_support_article_get(uuid) from public, anon;
revoke all on function public.mova_admin_support_article_save(uuid, jsonb, boolean) from public, anon;
revoke all on function public.mova_admin_support_article_set_status(uuid, text) from public, anon;
revoke all on function public.mova_admin_support_article_delete(uuid) from public, anon;
grant execute on function public.mova_admin_support_articles(text, text, text) to authenticated, service_role;
grant execute on function public.mova_admin_support_article_get(uuid) to authenticated, service_role;
grant execute on function public.mova_admin_support_article_save(uuid, jsonb, boolean) to authenticated, service_role;
grant execute on function public.mova_admin_support_article_set_status(uuid, text) to authenticated, service_role;
grant execute on function public.mova_admin_support_article_delete(uuid) to authenticated, service_role;
