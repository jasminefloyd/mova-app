-- First-party event details for the two-salons campaign. Keep visit attribution
-- on the existing visit row so the verified-signup trigger can credit it.
alter table public.mova_discovery_visits
  drop constraint if exists mova_discovery_visits_landing_path_check,
  add constraint mova_discovery_visits_landing_path_check
    check (landing_path ~ '^/(features|pricing|calculator|signup|two-salons|guides(/[a-z0-9-]{1,140})?)?$');

alter table public.mova_discovery_page_views
  drop constraint if exists mova_discovery_page_views_path_check,
  add constraint mova_discovery_page_views_path_check
    check (path ~ '^/(features|pricing|calculator|signup|two-salons|guides(/[a-z0-9-]{1,140})?)?$');

create table public.mova_discovery_campaign_events (
  id uuid primary key,
  visit_id uuid not null references public.mova_discovery_visits(id) on delete cascade,
  event_name text not null check (event_name in ('signup_cta_click','demo_play')),
  path text not null check (path ~ '^/(features|pricing|calculator|signup|two-salons|guides(/[a-z0-9-]{1,140})?)?$'),
  placement text not null default '' check (placement in ('','hero','footer')),
  occurred_at timestamptz not null default now()
);
create index mova_discovery_campaign_events_visit_idx on public.mova_discovery_campaign_events(visit_id, occurred_at);
alter table public.mova_discovery_campaign_events enable row level security;
revoke all on public.mova_discovery_campaign_events from public, anon, authenticated;

create or replace function public.mova_record_website_traffic_event(
  p_visit uuid, p_event uuid, p_path text, p_landing text, p_channel text, p_source text,
  p_campaign text, p_content text, p_signup_click boolean, p_audience jsonb
) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  browser_id uuid := nullif(p_audience->>'visitor', '')::uuid;
  started timestamptz;
  incoming_country text := coalesce(p_audience->>'country', '');
  incoming_region text := coalesce(p_audience->>'region', '');
  incoming_city text := coalesce(p_audience->>'city', '');
  event_name text := coalesce(p_audience->>'event_name', case when p_signup_click then 'signup_cta_click' else 'page_view' end);
  placement text := coalesce(p_audience->>'placement', '');
  medium_value text := coalesce(p_audience->>'medium', '');
begin
  if p_path !~ '^/(features|pricing|calculator|signup|two-salons|guides(/[a-z0-9-]{1,140})?)?$'
    or p_landing !~ '^/(features|pricing|calculator|signup|two-salons|guides(/[a-z0-9-]{1,140})?)?$'
    or event_name not in ('page_view','signup_cta_click','demo_play')
    or (event_name = 'signup_cta_click' and placement not in ('hero','footer',''))
  then raise exception using errcode = '22023', message = 'DISCOVERY_EVENT_INVALID'; end if;

  insert into public.mova_discovery_visits(id, landing_path, channel, source, medium, campaign, signup_click, content)
  values (p_visit, p_landing, p_channel, p_source, medium_value, p_campaign, p_signup_click, p_content)
  on conflict (id) do nothing;

  if event_name = 'page_view' then
    insert into public.mova_discovery_page_views(id, visit_id, path)
    values (p_event, p_visit, p_path) on conflict (id) do nothing;
  elsif event_name = 'signup_cta_click' then
    update public.mova_discovery_visits set signup_click = true where id = p_visit and not signup_click;
    insert into public.mova_discovery_campaign_events(id, visit_id, event_name, path, placement)
    values (p_event, p_visit, event_name, p_path, placement) on conflict (id) do nothing;
  else
    insert into public.mova_discovery_campaign_events(id, visit_id, event_name, path, placement)
    values (p_event, p_visit, event_name, p_path, '') on conflict (id) do nothing;
  end if;

  select started_at into started from public.mova_discovery_visits where id = p_visit;
  if browser_id is not null then
    insert into public.mova_discovery_visitors (id, first_seen_at) values (browser_id, started)
    on conflict (id) do update set first_seen_at = excluded.first_seen_at
      where excluded.first_seen_at < mova_discovery_visitors.first_seen_at;
  end if;

  update public.mova_discovery_visits
  set visitor_id = coalesce(visitor_id, browser_id),
      referrer_host = case when referrer_host = '' then coalesce(p_audience->>'referrer', '') else referrer_host end,
      device = case when device = 'Unknown' then coalesce(p_audience->>'device', 'Unknown') else device end,
      browser = case when browser = 'Unknown' then coalesce(p_audience->>'browser', 'Unknown') else browser end,
      country = case when country = '' then incoming_country else country end,
      region_code = case when region_code = '' and country in ('', incoming_country) then incoming_region else region_code end,
      city = case when city = '' and country in ('', incoming_country)
        and region_code in ('', incoming_region) then incoming_city else city end
  where id = p_visit and (
    visitor_id is null or device = 'Unknown' or browser = 'Unknown'
    or (country = '' and incoming_country <> '')
    or (region_code = '' and incoming_region <> '')
    or (city = '' and incoming_city <> '')
  );
end;
$$;
revoke all on function public.mova_record_website_traffic_event(uuid,uuid,text,text,text,text,text,text,boolean,jsonb) from public, anon, authenticated;
grant execute on function public.mova_record_website_traffic_event(uuid,uuid,text,text,text,text,text,text,boolean,jsonb) to service_role;
