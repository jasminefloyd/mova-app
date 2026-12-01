-- Return the fields required for the stylist's Google Calendar and private ICS sync.
create function public.mova_calendar_event_details(
  p_artist_business_id uuid, p_location_ids uuid[], p_ends_after timestamptz, p_limit integer
)
returns table (
  id uuid, appointment_number bigint, business_number bigint, service_name text,
  location_name text, starts_at timestamptz, ends_at timestamptz, status text,
  client_type text, deposit_status text, updated_at timestamptz
)
language sql stable set search_path = ''
as $$
  with appointments as (
    select a.*
    from public.mova_appointments a
    where a.artist_business_id = p_artist_business_id
      and a.status in ('pending_artist', 'confirmed', 'completed', 'cancelled')
      and (coalesce(cardinality(p_location_ids), 0) = 0 or a.location_id = any(p_location_ids))
      and (p_ends_after is null or a.ends_at > p_ends_after)
      and (p_artist_business_id <> 'e2500000-0000-4000-8000-000000000001'::uuid
        or a.idempotency_key not like 'rooted-demo-refresh:%')
    order by a.starts_at, a.id
    limit greatest(1, least(coalesce(p_limit, 500), 1000))
  )
  select a.id, a.appointment_number::bigint, b.business_number::bigint,
    coalesce(first_service.service_name_snapshot, a.service_name_snapshot), l.name,
    a.starts_at, a.ends_at, a.status,
    case when a.client_id is null then 'unknown'
      when visit.updated_at is not null then 'existing'
      else 'new' end,
    case when deposit.captured > 0 and deposit.refunded >= deposit.captured then 'refunded'
      when deposit.refunded > 0 then 'partially_refunded'
      when deposit.captured > 0 then 'paid'
      when a.deposit_due_minor > 0 then 'due'
      else 'not_required' end,
    greatest(a.updated_at, l.updated_at, visit.updated_at, deposit.updated_at)
  from appointments a
  join public.mova_artist_businesses b on b.id = a.artist_business_id
  join public.mova_locations l on l.id = a.location_id and l.artist_business_id = a.artist_business_id
  left join lateral (
    select max(previous.updated_at) as updated_at
    from public.mova_appointments previous
    where previous.artist_business_id = a.artist_business_id and previous.client_id = a.client_id
      and previous.status = 'completed' and previous.starts_at < a.starts_at
      and (p_artist_business_id <> 'e2500000-0000-4000-8000-000000000001'::uuid
        or previous.idempotency_key not like 'rooted-demo-refresh:%')
  ) visit on true
  left join lateral (
    select s.service_name_snapshot
    from public.mova_appointment_services s
    where s.appointment_id = a.id and s.artist_business_id = a.artist_business_id
    order by s.position limit 1
  ) first_service on true
  left join lateral (
    select coalesce(sum(p.amount_minor), 0) as captured,
      coalesce(sum(refunds.amount), 0) as refunded, max(p.updated_at) as updated_at
    from public.mova_payments p
    left join lateral (
      select sum(r.amount_minor) as amount
      from public.mova_payment_refunds r
      where r.payment_id = p.id and r.artist_business_id = p.artist_business_id and r.status = 'succeeded'
    ) refunds on true
    where p.appointment_id = a.id and p.artist_business_id = a.artist_business_id
      and p.checkout_kind = 'deposit' and p.status in ('succeeded', 'partially_refunded', 'refunded')
  ) deposit on true
  order by a.starts_at, a.id;
$$;

revoke all on function public.mova_calendar_event_details(uuid,uuid[],timestamptz,integer) from public, anon, authenticated;
grant execute on function public.mova_calendar_event_details(uuid,uuid[],timestamptz,integer) to service_role;
