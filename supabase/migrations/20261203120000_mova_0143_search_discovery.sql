alter table public.mova_profile_traffic_events
  add column attribution_ready boolean not null default false;
create index mova_profile_traffic_attributed_period_idx on public.mova_profile_traffic_events(occurred_at)
  where event_type='page_view' and attribution_ready;

create table public.mova_profile_booking_attribution (
  appointment_id uuid primary key references public.mova_appointments(id) on delete cascade,
  profile_event_id uuid not null references public.mova_profile_traffic_events(id) on delete cascade
);
create index mova_profile_booking_attribution_visit_idx on public.mova_profile_booking_attribution(profile_event_id);
alter table public.mova_profile_booking_attribution enable row level security;
revoke all on public.mova_profile_booking_attribution from public,anon,authenticated;

create function public.mova_track_profile_event(p_handle text,p_event_type text,p_source text,p_event_key uuid,p_attribution_ready boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.mova_track_profile_event(p_handle,p_event_type,p_source,p_event_key) then return false; end if;
  if p_attribution_ready and p_event_type='page_view' then
    update public.mova_profile_traffic_events e set attribution_ready=true
    from public.mova_artist_profiles p
    where p.handle=p_handle and e.artist_business_id=p.artist_business_id
      and e.event_key=p_event_key and e.event_type='page_view' and not e.attribution_ready;
  end if;
  return true;
end;
$$;
revoke all on function public.mova_track_profile_event(text,text,text,uuid,boolean) from public,anon,authenticated;
grant execute on function public.mova_track_profile_event(text,text,text,uuid,boolean) to service_role;

-- Bind attribution to a successful booking and a recent page view for the same stylist.
create function public.mova_stripe_booking_create(
 p_location_id uuid,p_service_ids uuid[],p_starts_at timestamptz,p_client_name text,p_client_email text,p_client_phone text,
 p_client_locale text,p_idempotency_key text,p_manage_token_hash bytea,p_alternate_starts_at timestamptz,
 p_client_note text,p_portfolio_item_id uuid,p_consent_choices jsonb,p_livemode boolean,p_profile_visit_key uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare result jsonb;
begin
  result := public.mova_stripe_booking_create(p_location_id,p_service_ids,p_starts_at,p_client_name,p_client_email,
    p_client_phone,p_client_locale,p_idempotency_key,p_manage_token_hash,p_alternate_starts_at,p_client_note,
    p_portfolio_item_id,p_consent_choices,p_livemode);
  insert into public.mova_profile_booking_attribution(appointment_id,profile_event_id)
  select a.id,e.id
  from public.mova_appointments a
  join public.mova_profile_traffic_events e
    on e.artist_business_id=a.artist_business_id and e.event_key=p_profile_visit_key
  where a.id=(result->>'id')::uuid and e.event_type='page_view' and e.attribution_ready
    and e.occurred_at <= a.created_at and e.occurred_at >= a.created_at - interval '30 minutes'
  on conflict (appointment_id) do nothing;
  return result;
end;
$$;
revoke all on function public.mova_stripe_booking_create(uuid,uuid[],timestamptz,text,text,text,text,text,bytea,timestamptz,text,uuid,jsonb,boolean,uuid) from public,anon,authenticated;
grant execute on function public.mova_stripe_booking_create(uuid,uuid[],timestamptz,text,text,text,text,text,bytea,timestamptz,text,uuid,jsonb,boolean,uuid) to service_role;

create function public.mova_admin_search_discovery(p_period text default '28d',p_start date default null,p_end date default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare from_time timestamptz; through_time timestamptz;
begin
  perform public.mova_require_platform_admin();
  select r.period_start,r.period_end into from_time,through_time
    from public.mova_admin_report_bounds(p_period,p_start,p_end) r;
  return (
    with search_visits as (
      select v.*,
        case when lower(v.referrer_host) ~ '(^|\.)(chatgpt\.com|perplexity\.ai|claude\.ai|copilot\.microsoft\.com|gemini\.google\.com)$'
          then 'ai' when v.channel='organic search' then 'organic' end as kind
      from public.mova_discovery_visits v
      where v.started_at >= from_time and v.started_at < through_time
    ), ranked as (
      select kind,landing_path as landing,case when kind='ai' then referrer_host else '' end as referrer,
        count(*) as sessions,coalesce(sum(signups),0) as signups,count(*) filter(where signups>0) as converted
      from search_visits where kind is not null group by 1,2,3
    ), profiles as (
      select p.handle,count(distinct e.id) as visits,count(a.id) as bookings,
        count(a.id) filter(where a.status='completed') as completed,
        count(distinct e.id) filter(where a.status='completed') as converted
      from public.mova_profile_traffic_events e
      join public.mova_artist_profiles p on p.artist_business_id=e.artist_business_id
      left join public.mova_profile_booking_attribution link on link.profile_event_id=e.id
      left join public.mova_appointments a on a.id=link.appointment_id and a.artist_business_id=e.artist_business_id
      where e.event_type='page_view' and e.attribution_ready and e.occurred_at >= from_time and e.occurred_at < through_time
        and e.artist_business_id <> 'e2500000-0000-4000-8000-000000000001'::uuid
      group by p.handle
    )
    select jsonb_build_object(
      'search',coalesce((select jsonb_agg(to_jsonb(r)) from (select * from ranked order by sessions desc,landing,referrer limit 100) r),'[]'::jsonb),
      'profiles',coalesce((select jsonb_agg(to_jsonb(p)) from (select * from profiles order by visits desc,handle limit 100) p),'[]'::jsonb)
    )
  );
end;
$$;
revoke all on function public.mova_admin_search_discovery(text,date,date) from public,anon;
grant execute on function public.mova_admin_search_discovery(text,date,date) to authenticated;
