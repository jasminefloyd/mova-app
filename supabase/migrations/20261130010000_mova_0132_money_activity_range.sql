create function public.mova_money_activity(
  p_artist_business_id uuid,
  p_start date,
  p_end date,
  p_before_at timestamptz default null,
  p_before_id uuid default null
)
returns jsonb
language sql stable security definer set search_path=public,pg_temp as $$
  with page as (
    select l.id, l.category, l.amount_minor, l.created_at,
      (l.created_at at time zone loc.time_zone)::date as activity_date,
      a.client_name, a.service_name_snapshot as service_name, p.method as payment_method
    from public.mova_payment_ledger l
    join public.mova_appointments a on a.id=l.appointment_id and a.artist_business_id=l.artist_business_id
    join public.mova_locations loc on loc.id=a.location_id and loc.artist_business_id=a.artist_business_id
    left join public.mova_payments p on p.id=l.payment_id and p.artist_business_id=l.artist_business_id
    where l.artist_business_id=p_artist_business_id
      and l.category in ('mova_processed','recorded_artist','collected_salon','refund')
      -- Bound the indexed timestamp scan before applying the location's calendar dates.
      and l.created_at >= (p_start::timestamp at time zone 'UTC') - interval '1 day'
      and l.created_at < ((p_end + 1)::timestamp at time zone 'UTC') + interval '1 day'
      and (l.created_at at time zone loc.time_zone)::date between p_start and p_end
      and (p_before_at is null or (l.created_at,l.id) < (p_before_at,p_before_id))
    order by l.created_at desc,l.id desc
    limit 21
  ), activity as (
    select * from page order by created_at desc,id desc limit 20
  )
  select jsonb_build_object(
    'activity', coalesce((select jsonb_agg(to_jsonb(activity) order by created_at desc,id desc) from activity),'[]'::jsonb),
    'next_cursor', case when (select count(*) from page)>20 then (
      select jsonb_build_object('created_at',created_at,'id',id) from activity order by created_at,id limit 1
    ) end
  );
$$;

revoke all on function public.mova_money_activity(uuid,date,date,timestamptz,uuid) from public,anon,authenticated;
grant execute on function public.mova_money_activity(uuid,date,date,timestamptz,uuid) to service_role;
