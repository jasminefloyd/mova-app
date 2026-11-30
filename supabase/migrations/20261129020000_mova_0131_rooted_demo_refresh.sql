-- Rooted Beauty's rolling demo is independent of the one-time full reset.
create table public.mova_rooted_demo_refresh_state (
  artist_business_id uuid primary key references public.mova_artist_businesses(id) on delete cascade
    check (artist_business_id = 'e2500000-0000-4000-8000-000000000001'),
  refreshed_at timestamptz not null,
  result jsonb not null
);
alter table public.mova_rooted_demo_refresh_state enable row level security;
revoke all on public.mova_rooted_demo_refresh_state from public, anon, authenticated;

-- Covers both trigger-generated notifications and later demo appointment actions,
-- including the scheduled stylist reminder and booking-request expiry.
create function public.mova_skip_rooted_demo_delivery()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.artist_business_id = 'e2500000-0000-4000-8000-000000000001' and (
    (new.aggregate_type = 'appointment' and exists (
      select 1 from public.mova_appointments a where a.id = new.aggregate_id
        and a.artist_business_id = new.artist_business_id and a.idempotency_key like 'rooted-demo-refresh:%'
    )) or (new.aggregate_type = 'review' and exists (
      select 1 from public.mova_reviews r join public.mova_appointments a on a.id = r.appointment_id
      where r.id = new.aggregate_id and r.artist_business_id = new.artist_business_id
        and a.artist_business_id = new.artist_business_id and a.idempotency_key like 'rooted-demo-refresh:%'
    )) or (new.aggregate_type = 'message' and exists (
      select 1 from public.mova_messages m where m.id = new.aggregate_id
        and m.artist_business_id = new.artist_business_id and m.idempotency_key like 'rooted-demo-refresh:%'
    ))
  ) then
    -- Keep the event idempotency key so a scheduler does not repeatedly enqueue it.
    new.delivered_at := coalesce(new.delivered_at, now());
  end if;
  return new;
end
$$;
revoke all on function public.mova_skip_rooted_demo_delivery() from public, anon, authenticated;

create trigger mova_skip_rooted_demo_delivery before insert on public.mova_outbox_events
for each row when (new.artist_business_id = 'e2500000-0000-4000-8000-000000000001')
execute function public.mova_skip_rooted_demo_delivery();

create function public.mova_refresh_rooted_demo(p_force boolean default false)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  target constant uuid := 'e2500000-0000-4000-8000-000000000001';
  fixture_prefix constant text := 'rooted-demo-refresh:';
  now_at constant timestamptz := now();
  today constant date := (now_at at time zone 'America/New_York')::date;
  date_index constant date := date '2026-01-01';
  owner_id uuid;
  day date;
  fixture record;
  booking record;
  client public.mova_clients%rowtype;
  start_at timestamptz;
  end_at timestamptz;
  reserved_from timestamptz;
  reserved_until timestamptz;
  new_id uuid;
  request_id uuid;
  payment_id uuid;
  month_start constant date := date_trunc('month', today)::date;
  month_end constant date := (month_start + interval '1 month')::date;
  fixture_key text;
  fixture_status text;
  pending_count integer;
  appointment_count integer := 0;
  request_count integer := 0;
  completed_count integer := 0;
  review_count integer := 0;
  conversation_count integer := 0;
  result jsonb;
begin
  -- Manual and scheduled runs and the existing reset share the same lock.
  perform pg_advisory_xact_lock(hashtextextended('mova:rooted-beauty-demo-reset', 0));
  if not p_force and exists (
    select 1 from public.mova_rooted_demo_refresh_state
    where artist_business_id = target and (refreshed_at at time zone 'America/New_York')::date = today
  ) then
    return jsonb_build_object('status', 'already_refreshed');
  end if;

  select m.user_id into owner_id
  from public.mova_artist_businesses b
  join public.mova_artist_profiles p on p.artist_business_id = b.id
  join public.mova_artist_memberships m on m.artist_business_id = b.id and m.role = 'owner' and m.status = 'active'
  join auth.users u on u.id = m.user_id and u.email_confirmed_at is not null and u.deleted_at is null
  where b.id = target and b.name = 'Rooted Beauty' and b.business_number = 1
    and b.status = 'active' and p.handle = 'rooted-beauty'
    and (select count(*) from public.mova_artist_memberships
      where artist_business_id = target and role = 'owner' and status = 'active') = 1;
  if owner_id is null then return jsonb_build_object('status', 'demo_unavailable'); end if;

  if exists (select 1 from public.mova_billing_subscriptions where artist_business_id = target)
    or exists (select 1 from public.mova_stripe_connections where artist_business_id = target and stripe_account_id is not null)
    or exists (select 1 from public.mova_plan_trials where artist_business_id = target
      and started_at is not null and ended_at is null and released_at is null)
  then
    raise exception using errcode = '55000', message = 'DEMO_REFRESH_BILLING_CONNECTED';
  end if;

  insert into public.mova_business_plan_assignments as a (artist_business_id, plan_key, assignment_status, assignment_source)
  values (target, 'ai_growth', 'current', 'admin')
  on conflict (artist_business_id) do update
    set plan_key = excluded.plan_key, assignment_status = excluded.assignment_status,
        assignment_source = excluded.assignment_source, updated_at = now_at
    where (a.plan_key, a.assignment_status, a.assignment_source)
      is distinct from (excluded.plan_key, excluded.assignment_status, excluded.assignment_source);

  -- Synthetic clients have no contact endpoints, consents, or linked sign-ins.
  insert into public.mova_clients (id, artist_business_id, display_name, preferred_locale, marketing_opted_out, created_by)
  select md5(fixture_prefix || 'client:' || n)::uuid, target, name, locale, true, owner_id
  from (values
    (0, 'Camille Rivers', 'en-US'), (1, 'Brielle James', 'en-US'), (2, 'Lucía Santos', 'es-US'),
    (3, 'Sanaa Cole', 'en-US'), (4, 'Naomi Fields', 'en-US'), (5, 'Elena Rivera', 'es-US')
  ) as clients(n, name, locale)
  on conflict (id) do nothing;

  -- Lock the same location rows as booking creation. The refresh also checks
  -- the stylist's time across locations so it never fills a live commitment.
  perform 1 from public.mova_locations l
    where l.artist_business_id = target and l.is_active order by l.id for update;

  select count(*) into pending_count from public.mova_appointments a
    where a.artist_business_id = target and a.status = 'pending_artist'
      and a.idempotency_key like fixture_prefix || '%' and a.request_expires_at > now_at;

  for fixture in
    select today + delta as local_day, false as is_request from generate_series(-14, 7) delta
    union all select today + delta, true from generate_series(1, 7) delta
    order by is_request, local_day
  loop
    day := fixture.local_day;
    if fixture.is_request and pending_count >= 2 then continue; end if;
    fixture_key := fixture_prefix || case when fixture.is_request then 'request:' else 'visit:' end || day::text;
    if exists (select 1 from public.mova_appointments a where a.artist_business_id = target and a.idempotency_key = fixture_key)
      then continue; end if;

    select c.* into client from public.mova_clients c
    where c.id = md5(fixture_prefix || 'client:' || mod(abs(day - date_index) + case when fixture.is_request then 3 else 0 end, 6))::uuid
      and c.artist_business_id = target and c.email is null and c.phone is null;
    if not found then continue; end if;

    -- Try a few times during working hours. Leave the day alone when there is
    -- no room, the location is closed, or no active service is offered.
    for booking in
      select l.id as location_id, l.payment_collector, l.time_zone, s.id as service_id, s.name,
        coalesce(sl.duration_minutes_override, s.duration_minutes) + s.buffer_minutes as duration,
        coalesce(sl.price_minor_override, s.base_price_minor) as price,
        coalesce(p.buffer_before_minutes, 0) as before_minutes, coalesce(p.buffer_after_minutes, 0) as after_minutes,
        coalesce(p.lead_time_minutes, 60) as lead_minutes, coalesce(p.booking_horizon_days, 60) as horizon_days,
        times.local_time
      from public.mova_locations l
      left join public.mova_location_policies p on p.location_id = l.id
      join public.mova_services s on s.artist_business_id = l.artist_business_id and s.status = 'active'
      left join public.mova_service_locations sl on sl.location_id = l.id and sl.service_id = s.id
      cross join (values (time '10:30'), (time '12:30'), (time '14:30'), (time '15:30')) as times(local_time)
      where l.artist_business_id = target and l.is_active
        and (s.location_assignment_mode = 'all' or sl.service_id is not null)
        and s.id in ('e2500000-0000-4000-8000-000000000201', 'e2500000-0000-4000-8000-000000000202',
                     'e2500000-0000-4000-8000-000000000203', 'e2500000-0000-4000-8000-000000000204')
        and (not fixture.is_request or l.booking_mode = 'request')
        and (l.calendar_ownership = 'mova' or fixture.is_request)
      order by (l.booking_mode <> case when fixture.is_request or mod(day - date_index, 3) = 0 then 'request' else 'instant' end),
        md5(s.id::text || day::text), times.local_time, l.id
    loop
      start_at := (day + booking.local_time) at time zone booking.time_zone;
      end_at := start_at + make_interval(mins => booking.duration);
      reserved_from := start_at - make_interval(mins => booking.before_minutes);
      reserved_until := end_at + make_interval(mins => booking.after_minutes);

      if (day >= today and (start_at <= now_at + make_interval(mins => booking.lead_minutes)
          or day > today + booking.horizon_days))
        or (fixture.is_request and start_at <= now_at + interval '4 hours')
        or not public.mova_location_window_is_open(booking.location_id, start_at, end_at)
        or exists (select 1 from public.mova_appointments a where a.artist_business_id = target
          and a.status in ('pending_payment', 'pending_artist', 'confirmed', 'completed')
          and a.starts_at - make_interval(mins => a.buffer_before_minutes) < reserved_until
          and a.ends_at + make_interval(mins => a.buffer_after_minutes) > reserved_from)
        or exists (select 1 from public.mova_availability_blocks b where b.artist_business_id = target
          and b.starts_at < reserved_until and b.ends_at > reserved_from)
        or exists (select 1 from public.mova_booking_holds h where h.artist_business_id = target
          and h.status = 'active' and h.expires_at > now_at and h.starts_at < reserved_until and h.ends_at > reserved_from)
      then continue; end if;

      fixture_status := case when fixture.is_request then 'pending_artist' when day >= today then 'confirmed'
        when mod(day - date_index, 11) = 0 then 'no_show' else 'completed' end;
      insert into public.mova_appointments (
        artist_business_id, location_id, service_id, client_id, source, status, starts_at, ends_at,
        buffer_before_minutes, buffer_after_minutes, service_name_snapshot, service_price_minor, balance_due_minor,
        client_name, client_locale, request_expires_at, manage_token_hash, idempotency_key, confirmed_at, created_at, updated_at
      ) values (
        target, booking.location_id, booking.service_id, client.id, case when fixture.is_request then 'showcase' else 'artist' end,
        fixture_status, start_at, end_at, booking.before_minutes, booking.after_minutes, booking.name, booking.price, booking.price,
        client.display_name, client.preferred_locale,
        case when fixture.is_request then least(now_at + interval '48 hours', start_at - interval '2 hours') end,
        sha256(convert_to(gen_random_uuid()::text, 'UTF8')), fixture_key,
        case when not fixture.is_request then least(now_at, start_at - interval '1 day') end,
        least(now_at, start_at - interval '1 day'), least(now_at, start_at - interval '1 day')
      ) returning id into new_id;

      insert into public.mova_appointment_services (
        artist_business_id, appointment_id, service_id, position, service_name_snapshot,
        duration_minutes_snapshot, price_minor_snapshot, deposit_type_snapshot, deposit_value_snapshot, deposit_due_minor_snapshot
      ) values (target, new_id, booking.service_id, 1, booking.name, booking.duration, booking.price, 'none', 0, 0);

      insert into public.mova_appointment_events (artist_business_id, appointment_id, to_status, actor_type, reason, idempotency_key, occurred_at)
      values (target, new_id, fixture_status, 'worker', 'demo_seed_initial_state', fixture_key,
        case when fixture_status in ('completed', 'no_show') then end_at else now_at end);
      appointment_count := appointment_count + 1;
      if fixture.is_request then
        pending_count := pending_count + 1;
        request_count := request_count + 1;
      end if;
      exit;
    end loop;
  end loop;

  -- Settle untouched generated visits after they end. A stylist's edits,
  -- status changes, or payments win over automation.
  for booking in
    with settled as (
      update public.mova_appointments a set status = 'completed'
      where a.artist_business_id = target and a.idempotency_key like fixture_prefix || 'visit:%'
        and a.status = 'confirmed' and a.ends_at < now_at and a.created_at = a.updated_at
        and not exists (select 1 from public.mova_appointment_events e where e.appointment_id = a.id
          and e.idempotency_key <> a.idempotency_key)
      returning a.id, a.ends_at, a.idempotency_key
    )
    select * from settled
  loop
    insert into public.mova_appointment_events (artist_business_id, appointment_id, from_status, to_status, actor_type, reason, idempotency_key, occurred_at)
    values (target, booking.id, 'confirmed', 'completed', 'worker', 'demo_visit_completed', booking.idempotency_key || ':completed', booking.ends_at);
    completed_count := completed_count + 1;
  end loop;

  for booking in
    select a.*, l.payment_collector, (a.starts_at at time zone 'America/New_York')::date as local_day
    from public.mova_appointments a join public.mova_locations l on l.id = a.location_id
    where a.artist_business_id = target and a.idempotency_key like fixture_prefix || 'visit:%'
      and a.status = 'completed' and a.ends_at >= (today - 14)::timestamp at time zone 'America/New_York'
      and not exists (select 1 from public.mova_appointment_events e where e.appointment_id = a.id
        and e.idempotency_key not in (a.idempotency_key, a.idempotency_key || ':completed'))
    order by a.starts_at
    for update of a
  loop
    if booking.service_price_minor > 0 and not exists (
      select 1 from public.mova_payments p where p.appointment_id = booking.id
    ) then
      -- Record fictional cash or salon activity directly. No provider call,
      -- processor identifiers, customer payment method, or platform fees.
      insert into public.mova_payments (artist_business_id, appointment_id, method, collector, status, amount_minor,
        idempotency_key, created_by, created_at)
      values (target, booking.id, case when booking.payment_collector = 'salon' then 'salon_collected' else 'cash' end,
        booking.payment_collector, 'succeeded', booking.service_price_minor,
        'rooted-demo-payment-refresh-' || booking.id, owner_id, booking.ends_at)
      returning id into payment_id;
      insert into public.mova_payment_ledger (artist_business_id, appointment_id, payment_id, category, amount_minor, currency, idempotency_key, created_at)
      values (target, booking.id, payment_id, case when booking.payment_collector = 'salon' then 'collected_salon' else 'recorded_artist' end,
        booking.service_price_minor, 'USD', 'payment:' || payment_id, booking.ends_at);
    end if;

    if mod(booking.local_day - date_index, 5) = 0 then
      insert into public.mova_visit_notes (
        artist_business_id, client_id, appointment_id, what_was_done, for_next_time, created_by, created_at
      ) values (target, booking.client_id, booking.id, booking.service_name_snapshot || ' completed.',
        'Check how the style held up and review the at-home care routine.', owner_id, booking.ends_at)
      on conflict (appointment_id) do nothing;
    end if;

    if mod(booking.local_day - date_index, 3) = 0 then
      request_id := null;
      insert into public.mova_review_requests (artist_business_id, appointment_id, token_hash, status, expires_at, created_at, used_at)
      values (target, booking.id, sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'used',
        booking.ends_at + interval '30 days', booking.ends_at, booking.ends_at)
      on conflict (appointment_id) do nothing returning id into request_id;
      if request_id is not null then
        insert into public.mova_reviews (artist_business_id, appointment_id, request_id, rating, tags, body,
          display_name, locale, moderation_status, public_display_enabled, created_at, updated_at)
        values (target, booking.id, request_id, case when mod(booking.local_day - date_index, 2) = 0 then 5 else 4 end,
          array['listened_to_me', 'great_results'],
          case when booking.client_locale = 'es-US' then 'Me explicó cómo cuidar mi cabello entre visitas. Salí feliz con el resultado.'
            when mod(booking.local_day - date_index, 2) = 0 then 'My hair feels wonderful. I appreciated the tips for keeping the style fresh.'
            else 'A relaxed visit with a finish I loved. It was easy to find a time that worked.' end,
          left(booking.client_name, 80), booking.client_locale, 'approved', false, booking.ends_at, booking.ends_at);
        review_count := review_count + 1;
      end if;
    end if;
  end loop;

  -- Recent traffic belongs only to the stylist's own Reports, with stable event keys.
  insert into public.mova_profile_traffic_events (artist_business_id, event_type, source, event_key, occurred_at)
  select target, event.event_type, event.source, md5(fixture_prefix || 'traffic:' || d::date || ':' || event.seed)::uuid,
    (d::date + time '13:00') at time zone 'America/New_York'
  from generate_series((today - 14)::timestamp, (today - 1)::timestamp, interval '1 day') d
  cross join (values (1, 'page_view', 'instagram'), (2, 'page_view', 'direct'), (3, 'page_view', 'google'),
    (4, 'qr_scan', 'qr'), (5, 'booking_started', 'instagram'), (6, 'booking_completed', 'instagram')) event(seed, event_type, source)
  where event.seed <= 3 + mod(abs(d::date - date_index), 4)
  on conflict (artist_business_id, event_key) do nothing;

  -- Two inbox examples per week, with no external channel, model call or outbound message.
  for fixture in select * from (values
    (0, 'handled', 'How long should I plan to be there for a silk press?'),
    (1, 'needs_you', 'Could you quote a protective style for shoulder-length natural hair?')
  ) as threads(seed, status, message)
  loop
    fixture_key := fixture_prefix || 'chat:' || to_char(today, 'IYYY-IW') || ':' || fixture.seed;
    select c.* into client from public.mova_clients c
    where c.id = md5(fixture_prefix || 'client:' || fixture.seed)::uuid and c.artist_business_id = target;
    if not found then continue; end if;
    new_id := null;
    insert into public.mova_conversations (artist_business_id, channel, external_thread_id, client_id, locale, status, ai_enabled, last_message_at)
    values (target, 'web_chat', fixture_key, client.id, 'en-US', fixture.status, false, now_at)
    on conflict (artist_business_id, channel, external_thread_id) do nothing returning id into new_id;
    if new_id is null then continue; end if;
    insert into public.mova_messages (artist_business_id, client_id, conversation_id, direction, channel, purpose, origin, body, status, idempotency_key)
    values (target, client.id, new_id, 'inbound', 'web_chat', 'transactional', 'system', fixture.message, 'received', fixture_key);
    if fixture.status = 'needs_you' then
      insert into public.mova_handoffs (artist_business_id, conversation_id, type, status, summary)
      values (target, new_id, 'quote', 'open', 'Client asks about pricing for a shoulder-length protective style.');
      insert into public.mova_quote_requests (artist_business_id, conversation_id, client_id, service_category, details)
      values (target, new_id, client.id, 'Protective style', '{"goal":"Shoulder-length protective style","availability":"Weekends","demo_fixture":true}');
    end if;
    conversation_count := conversation_count + 1;
  end loop;

  perform public.mova_reports_refresh_daily(target, d::date)
    from generate_series((today - 14)::timestamp, today::timestamp, interval '1 day') d;

  -- Keep the Revenue Center tied to this month's demo appointments. Capacity
  -- and conversion are illustrative assumptions, as in the original seed.
  with activity as (
    select coalesce(sum(a.service_price_minor) filter (where a.status in ('confirmed', 'completed')
      and (a.starts_at at time zone 'America/New_York')::date >= month_start
      and (a.starts_at at time zone 'America/New_York')::date < month_end), 0)::bigint as booked,
      coalesce(round(avg(a.service_price_minor) filter (where a.status = 'completed'
        and (a.starts_at at time zone 'America/New_York')::date >= today - 28)), 9000)::bigint as ticket
    from public.mova_appointments a where a.artist_business_id = target
      and a.idempotency_key like fixture_prefix || '%'
  ), history as (
    select coalesce(array_agg(amount order by month), '{}'::bigint[]) as amounts
    from (
      select date_trunc('month', a.starts_at at time zone 'America/New_York') as month,
        sum(a.service_price_minor)::bigint as amount
      from public.mova_appointments a where a.artist_business_id = target and a.status = 'completed'
        and (a.starts_at at time zone 'America/New_York')::date >= (month_start - interval '3 months')::date
        and (a.starts_at at time zone 'America/New_York')::date < month_start
      group by 1
    ) months
  ), forecast as (
    select activity.*, history.amounts, (month_end - today - 1) * 2 as hours,
      (select count(*) from public.mova_growth_opportunities g
        where g.artist_business_id = target and g.status = 'due' and g.next_due_at < month_end::timestamp at time zone 'America/New_York') as due
    from activity cross join history
  )
  insert into public.mova_forecasts (
    artist_business_id, period_start, period_end, booked_minor, likely_minor, likely_low_minor,
    likely_high_minor, usual_minor, inputs, method_version, computed_at
  )
  select target, month_start, month_end, booked,
    booked + round((hours * 0.45 + due * 0.25) * ticket)::bigint,
    booked + round(hours * 0.30 * ticket)::bigint + round(due * 0.15 * ticket)::bigint,
    booked + round(hours * 0.60 * ticket)::bigint + round(due * 0.35 * ticket)::bigint,
    case when cardinality(amounts) = 3 then (select round(avg(amount)) from unnest(amounts) amount)::bigint end,
    jsonb_build_object('bookedMinor', booked, 'remainingHours', array[hours], 'fillRates', array[0.45],
      'avgTicketPerHourMinor', array[ticket], 'openLowMinor', round(hours * 0.30 * ticket),
      'openHighMinor', round(hours * 0.60 * ticket), 'dueClients', due, 'rebookConversion', 0.25, 'averageTicketMinor', ticket,
      'rebookLowMinor', round(due * 0.15 * ticket), 'rebookHighMinor', round(due * 0.35 * ticket), 'usualMonthsMinor', amounts),
    'rooted-demo-refresh-v1', now_at
  from forecast
  on conflict (artist_business_id, period_start, method_version) do update
    set booked_minor = excluded.booked_minor, likely_minor = excluded.likely_minor,
        likely_low_minor = excluded.likely_low_minor, likely_high_minor = excluded.likely_high_minor,
        usual_minor = excluded.usual_minor, inputs = excluded.inputs, computed_at = excluded.computed_at;

  result := jsonb_build_object('status', 'refreshed', 'refreshed_at', now_at,
    'appointments', appointment_count, 'requests', request_count, 'completed', completed_count,
    'reviews', review_count, 'conversations', conversation_count);
  insert into public.mova_rooted_demo_refresh_state (artist_business_id, refreshed_at, result)
  values (target, now_at, result)
  on conflict (artist_business_id) do update set refreshed_at = excluded.refreshed_at, result = excluded.result;
  return result;
end
$$;
revoke all on function public.mova_refresh_rooted_demo(boolean) from public, anon, authenticated;
grant execute on function public.mova_refresh_rooted_demo(boolean) to service_role;

create function public.mova_admin_rooted_demo_refresh(p_artist_business_id uuid, p_refresh boolean default false)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare result jsonb;
begin
  perform public.mova_require_platform_admin();
  if p_artist_business_id is distinct from 'e2500000-0000-4000-8000-000000000001'::uuid then
    raise exception using errcode = '22023', message = 'DEMO_REFRESH_WRONG_ACCOUNT';
  end if;
  if not p_refresh then
    return coalesce((select s.result from public.mova_rooted_demo_refresh_state s
      where s.artist_business_id = p_artist_business_id), '{"status":"never_refreshed"}');
  end if;

  result := public.mova_refresh_rooted_demo(true);
  if result->>'status' = 'refreshed' then
    perform public.mova_admin_log('stylist.demo_refreshed', 'artist_business', p_artist_business_id::text,
      p_artist_business_id, null, result);
  end if;
  return result;
end
$$;
revoke all on function public.mova_admin_rooted_demo_refresh(uuid, boolean) from public, anon, authenticated;
grant execute on function public.mova_admin_rooted_demo_refresh(uuid, boolean) to authenticated;
