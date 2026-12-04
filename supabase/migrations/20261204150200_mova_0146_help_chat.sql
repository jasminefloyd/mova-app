-- Mova Help, phase 2 (2026-12-04): answers from Support Articles, hand-off to a person, and usage tracking.
-- The help-chat Edge Function writes these tables with the service role; stylists never read them directly.
-- AI answers stay off until an admin turns on the new `mova_help` platform switch (default off everywhere).

-- 1. Platform switch. Also fixes 0109's list, which named 'marketing_push' instead of 'marketing_web_push'.
alter table public.mova_platform_switches drop constraint if exists mova_platform_switches_key_check;
alter table public.mova_platform_switches add constraint mova_platform_switches_key_check
  check (key in ('autopilot','concierge','seat_filler','zelle','reviews','spanish','tap_to_pay','marketing_email','marketing_social','marketing_web_push','marketing_wallet','trial_enabled','mova_help'));
insert into public.mova_platform_switches (key, enabled, reason)
values ('mova_help', false, 'Turn on after the AI provider keys are set and the starter articles are published')
on conflict (key) do nothing;

create or replace function public.mova_admin_set_platform_switch(p_key text, p_enabled boolean, p_reason text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_before boolean; v_admin uuid := public.mova_require_platform_admin();
begin
  if p_key not in ('autopilot','concierge','seat_filler','zelle','reviews','spanish','tap_to_pay','marketing_email','marketing_social','marketing_web_push','marketing_wallet','trial_enabled','mova_help') then
    raise exception using errcode = '22023', message = 'SWITCH_INVALID';
  end if;
  if p_key = 'tap_to_pay' and p_enabled then raise exception using errcode = '55000', message = 'SWITCH_NOT_BUILT'; end if;
  if length(btrim(coalesce(p_reason,''))) not between 5 and 500 then raise exception using errcode = '22023', message = 'REASON_REQUIRED'; end if;
  select enabled into v_before from public.mova_platform_switches where key=p_key for update;
  update public.mova_platform_switches set enabled=p_enabled,reason=btrim(p_reason),updated_by=v_admin,updated_at=now() where key=p_key;
  perform public.mova_admin_log('switch.updated','platform_switch',p_key,null,p_reason,jsonb_build_object('from',v_before,'to',p_enabled));
  return public.mova_admin_switches();
end $$;

-- 2. Conversations and messages.
create table public.mova_help_conversations (
  id uuid primary key default gen_random_uuid(),
  artist_business_id uuid not null references public.mova_artist_businesses(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  screen text check (screen is null or screen ~ '^[a-z0-9_]{1,40}$'),
  locale text not null default 'en-US' check (locale in ('en-US', 'es-US')),
  status text not null default 'open' check (status in ('open', 'handed_off')),
  support_message_id uuid references public.mova_support_messages(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index mova_help_conversations_business_idx on public.mova_help_conversations (artist_business_id, created_at desc);
create index mova_help_conversations_created_idx on public.mova_help_conversations (created_at desc);

create table public.mova_help_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.mova_help_conversations(id) on delete cascade,
  role text not null check (role in ('stylist', 'assistant')),
  body text not null check (length(body) between 1 and 4000),
  status text check (status is null or status in ('answered', 'unsure', 'handoff_suggested', 'failed')),
  source_slugs text[] not null default '{}',
  app_path text,
  used_account boolean not null default false,
  helpful boolean,
  model text,
  cost_micros integer not null default 0 check (cost_micros >= 0),
  latency_ms integer check (latency_ms is null or latency_ms >= 0),
  created_at timestamptz not null default now(),
  constraint mova_help_messages_role_status check ((role = 'stylist') = (status is null))
);
create index mova_help_messages_conversation_idx on public.mova_help_messages (conversation_id, created_at);
create index mova_help_messages_created_idx on public.mova_help_messages (created_at desc);

alter table public.mova_help_conversations enable row level security;
alter table public.mova_help_messages enable row level security;
revoke all on public.mova_help_conversations from public, anon, authenticated;
revoke all on public.mova_help_messages from public, anon, authenticated;
grant select, insert, update on public.mova_help_conversations to service_role;
grant select, insert, update on public.mova_help_messages to service_role;
grant select, insert, delete on public.mova_help_events to service_role;

-- 3. More event kinds for answers, hand-offs and (phase 3) walkthroughs and screen tips.
alter table public.mova_help_events drop constraint if exists mova_help_events_kind_check;
alter table public.mova_help_events add constraint mova_help_events_kind_check check (kind in (
  'open', 'search', 'topic', 'article_view', 'article_feedback', 'take_me_there',
  'question', 'answer_feedback', 'handoff', 'walkthrough_start', 'walkthrough_done', 'tip_open', 'tip_dismiss'));
alter table public.mova_help_events add column conversation_id uuid references public.mova_help_conversations(id) on delete set null;

-- 4. Spend this month, for the platform-wide Mova Help cap the function enforces.
create function public.mova_help_month_spend_micros() returns bigint
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(sum(cost_micros), 0)::bigint from public.mova_help_messages where created_at >= date_trunc('month', now());
$$;
revoke all on function public.mova_help_month_spend_micros() from public, anon, authenticated;
grant execute on function public.mova_help_month_spend_micros() to service_role;

-- 5. Walkthrough and tip events from the app (phase 3 uses them; the kinds are checked here).
create function public.mova_help_ui_event(p_business_id uuid, p_kind text, p_ref text, p_screen text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_user uuid := public.mova_help_require_member(p_business_id);
begin
  if p_kind not in ('walkthrough_start', 'walkthrough_done', 'tip_open', 'tip_dismiss') then raise exception using errcode = '22023', message = 'KIND_INVALID'; end if;
  if p_ref is null or p_ref !~ '^[a-z0-9-]{1,80}$' then raise exception using errcode = '22023', message = 'REF_INVALID'; end if;
  perform public.mova_help_record(p_business_id, v_user, p_kind, null, p_screen, p_ref, null, null);
end $$;
revoke all on function public.mova_help_ui_event(uuid, text, text, text) from public, anon;
grant execute on function public.mova_help_ui_event(uuid, text, text, text) to authenticated;

-- 6. The admin Help usage dashboard.
create function public.mova_admin_help_usage(p_days integer default 30) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_from timestamptz;
begin
  perform public.mova_require_platform_admin();
  if p_days not in (7, 30, 90) then raise exception using errcode = '22023', message = 'PERIOD_INVALID'; end if;
  v_from := now() - make_interval(days => p_days);
  return jsonb_build_object(
    'days', p_days,
    'switch_enabled', coalesce((select enabled from public.mova_platform_switches where key = 'mova_help'), false),
    'month_spend_micros', public.mova_help_month_spend_micros(),
    'totals', (select jsonb_build_object(
        'opens', count(*) filter (where kind = 'open'),
        'searches', count(*) filter (where kind = 'search'),
        'searches_no_results', count(*) filter (where kind = 'search' and result_count = 0),
        'article_views', count(*) filter (where kind = 'article_view'),
        'take_me_there', count(*) filter (where kind = 'take_me_there'),
        'walkthroughs_started', count(*) filter (where kind = 'walkthrough_start'),
        'walkthroughs_done', count(*) filter (where kind = 'walkthrough_done'),
        'stylists', count(distinct artist_business_id))
      from public.mova_help_events where created_at >= v_from)
      || (select jsonb_build_object(
        'questions', count(*) filter (where m.role = 'stylist'),
        'answered', count(*) filter (where m.status = 'answered'),
        'unsure', count(*) filter (where m.status in ('unsure', 'handoff_suggested')),
        'failed', count(*) filter (where m.status = 'failed'),
        'helpful_yes', count(*) filter (where m.helpful),
        'helpful_no', count(*) filter (where m.helpful = false),
        'cost_micros', coalesce(sum(m.cost_micros), 0),
        'avg_latency_ms', coalesce(round(avg(m.latency_ms) filter (where m.role = 'assistant')), 0))
      from public.mova_help_messages m where m.created_at >= v_from)
      || (select jsonb_build_object('handoffs', count(*)) from public.mova_help_conversations c where c.status = 'handed_off' and c.updated_at >= v_from),
    'daily', coalesce((select jsonb_agg(jsonb_build_object('day', d.day, 'opens', d.opens, 'questions', d.questions) order by d.day)
      from (select g.day::date as day,
          (select count(*) from public.mova_help_events e where e.kind = 'open' and e.created_at >= g.day and e.created_at < g.day + interval '1 day') as opens,
          (select count(*) from public.mova_help_messages m where m.role = 'stylist' and m.created_at >= g.day and m.created_at < g.day + interval '1 day') as questions
        from generate_series(date_trunc('day', v_from), date_trunc('day', now()), interval '1 day') g(day)) d), '[]'::jsonb),
    'top_questions', coalesce((select jsonb_agg(jsonb_build_object('text', q.text, 'count', q.n) order by q.n desc, q.text)
      from (select lower(btrim(body)) as text, count(*) as n from public.mova_help_messages
            where role = 'stylist' and created_at >= v_from group by lower(btrim(body)) order by count(*) desc limit 10) q), '[]'::jsonb),
    -- What to write next: questions Help was unsure about, and searches that found nothing.
    'gaps', coalesce((select jsonb_agg(jsonb_build_object('text', g.text, 'kind', g.kind, 'count', g.n) order by g.n desc, g.text)
      from (
        select lower(btrim(q.body)) as text, 'unsure' as kind, count(*) as n
        from public.mova_help_messages a
        join lateral (select body from public.mova_help_messages s where s.conversation_id = a.conversation_id and s.role = 'stylist' and s.created_at <= a.created_at order by s.created_at desc limit 1) q on true
        where a.role = 'assistant' and a.status in ('unsure', 'handoff_suggested') and a.created_at >= v_from
        group by lower(btrim(q.body))
        union all
        select lower(btrim(query)), 'search', count(*) from public.mova_help_events
        where kind = 'search' and result_count = 0 and created_at >= v_from and query is not null group by lower(btrim(query))
        order by 3 desc limit 15) g), '[]'::jsonb),
    'articles', coalesce((select jsonb_agg(to_jsonb(t) order by t.views + t.cited desc, t.title) from (
      select a.slug, a.title, coalesce(v.views, 0) as views, coalesce(c.cited, 0) as cited,
        coalesce(v.yes, 0) as helpful_yes, coalesce(v.no, 0) as helpful_no
      from public.mova_support_articles a
      left join (select article_id, count(*) filter (where kind = 'article_view') as views,
          count(*) filter (where kind = 'article_feedback' and helpful) as yes, count(*) filter (where kind = 'article_feedback' and not helpful) as no
        from public.mova_help_events where created_at >= v_from group by article_id) v on v.article_id = a.id
      left join (select slug, count(*) as cited from public.mova_help_messages, unnest(source_slugs) slug
        where role = 'assistant' and created_at >= v_from group by slug) c on c.slug = a.slug
      where a.status = 'published' and (coalesce(v.views, 0) + coalesce(c.cited, 0)) > 0
      order by coalesce(v.views, 0) + coalesce(c.cited, 0) desc, a.title limit 15) t), '[]'::jsonb),
    'handoffs', coalesce((select jsonb_agg(jsonb_build_object('created_at', h.updated_at, 'question', h.question, 'support_message_id', h.support_message_id, 'business', h.business) order by h.updated_at desc)
      from (select c.updated_at, c.support_message_id, b.name as business,
          (select body from public.mova_help_messages m where m.conversation_id = c.id and m.role = 'stylist' order by m.created_at limit 1) as question
        from public.mova_help_conversations c join public.mova_artist_businesses b on b.id = c.artist_business_id
        where c.status = 'handed_off' and c.updated_at >= v_from order by c.updated_at desc limit 10) h), '[]'::jsonb)
  );
end $$;
revoke all on function public.mova_admin_help_usage(integer) from public, anon;
grant execute on function public.mova_admin_help_usage(integer) to authenticated, service_role;
