-- A launch baseline filters admin reporting without deleting the demo or operational ledgers.
create table public.mova_launch_analytics_baseline (
  singleton boolean primary key default true check (singleton),
  started_at timestamptz not null,
  excluded_business_id uuid not null
);
alter table public.mova_launch_analytics_baseline enable row level security;
revoke all on public.mova_launch_analytics_baseline from public, anon, authenticated, service_role;

create function public.mova_launch_analytics_started_at() returns timestamptz
language sql stable set search_path = '' as $$
  select coalesce((select started_at from public.mova_launch_analytics_baseline), '-infinity'::timestamptz);
$$;

create function public.mova_launch_analytics_includes(p_business_id uuid) returns boolean
language sql stable set search_path = '' as $$
  select not exists (
    select 1 from public.mova_launch_analytics_baseline where excluded_business_id = p_business_id
  );
$$;

revoke all on function public.mova_launch_analytics_started_at() from public, anon, authenticated, service_role;
revoke all on function public.mova_launch_analytics_includes(uuid) from public, anon, authenticated, service_role;

create or replace function public.mova_admin_overview_window(p_from timestamptz, p_to timestamptz) returns jsonb
language sql stable set search_path = public, pg_temp as $$
  with bounds as (
    select greatest(p_from, public.mova_launch_analytics_started_at()) as starts_at
  )
  select jsonb_build_object(
    'active_stylists', (select count(distinct a.artist_business_id) from public.mova_appointments a
      join public.mova_artist_businesses b on b.id = a.artist_business_id
      where public.mova_launch_analytics_includes(b.id) and b.status = 'active' and a.status <> 'draft' and a.created_at >= (select starts_at from bounds) and a.created_at < p_to),
    'new_signups', (select count(*) from public.mova_artist_businesses where public.mova_launch_analytics_includes(id) and created_at >= (select starts_at from bounds) and created_at < p_to),
    'bookings_made', (select count(*) from public.mova_appointments where public.mova_launch_analytics_includes(artist_business_id) and status <> 'draft' and created_at >= (select starts_at from bounds) and created_at < p_to),
    'appointments_due', (select count(*) from public.mova_appointments
      where public.mova_launch_analytics_includes(artist_business_id) and status in ('confirmed','completed','no_show') and starts_at >= (select starts_at from bounds) and starts_at < p_to),
    'completed', (select count(*) from public.mova_appointments where public.mova_launch_analytics_includes(artist_business_id) and status = 'completed' and starts_at >= (select starts_at from bounds) and starts_at < p_to),
    'no_shows', (select count(*) from public.mova_appointments where public.mova_launch_analytics_includes(artist_business_id) and status = 'no_show' and starts_at >= (select starts_at from bounds) and starts_at < p_to),
    'processed_minor', (select coalesce(sum(amount_minor), 0) from public.mova_payments
      where public.mova_launch_analytics_includes(artist_business_id) and collector = 'mova_processed' and status in ('succeeded', 'partially_refunded') and created_at >= (select starts_at from bounds) and created_at < p_to),
    'fees_minor', (select coalesce(sum(platform_fee_minor), 0) from public.mova_payments
      where public.mova_launch_analytics_includes(artist_business_id) and collector = 'mova_processed' and status in ('succeeded', 'partially_refunded') and created_at >= (select starts_at from bounds) and created_at < p_to),
    'recorded_minor', (select coalesce(sum(amount_minor), 0) from public.mova_payments
      where public.mova_launch_analytics_includes(artist_business_id) and collector = 'artist' and status = 'succeeded' and created_at >= (select starts_at from bounds) and created_at < p_to),
    'salon_minor', (select coalesce(sum(amount_minor), 0) from public.mova_payments
      where public.mova_launch_analytics_includes(artist_business_id) and collector = 'salon' and status = 'succeeded' and created_at >= (select starts_at from bounds) and created_at < p_to),
    'seat_filler_filled', (select count(*) from public.mova_slot_events where public.mova_launch_analytics_includes(artist_business_id) and status = 'filled' and created_at >= (select starts_at from bounds) and created_at < p_to),
    'seat_filler_offered', (select count(*) from public.mova_slot_events where public.mova_launch_analytics_includes(artist_business_id) and status in ('live', 'filled', 'expired') and created_at >= (select starts_at from bounds) and created_at < p_to),
    'seat_filler_total', (select count(*) from public.mova_slot_events where public.mova_launch_analytics_includes(artist_business_id) and created_at >= (select starts_at from bounds) and created_at < p_to),
    'autopilot_sent', (select count(*) from public.mova_autopilot_decisions where public.mova_launch_analytics_includes(artist_business_id) and action = 'sent' and created_at >= (select starts_at from bounds) and created_at < p_to),
    'autopilot_rebooked', (select count(*) from public.mova_autopilot_decisions where public.mova_launch_analytics_includes(artist_business_id) and action = 'rebooked' and created_at >= (select starts_at from bounds) and created_at < p_to),
    'concierge_conversations', (select count(*) from public.mova_conversations where public.mova_launch_analytics_includes(artist_business_id) and created_at >= (select starts_at from bounds) and created_at < p_to),
    'concierge_handed', (select count(distinct h.conversation_id) from public.mova_handoffs h where public.mova_launch_analytics_includes(h.artist_business_id) and h.created_at >= (select starts_at from bounds) and h.created_at < p_to)
  );
$$;

create or replace function public.mova_admin_overview_for_period(
  p_period text, p_start date default null, p_end date default null
) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_now timestamptz := now();
  v_launch timestamptz := public.mova_launch_analytics_started_at();
  v_from timestamptz;
  v_to timestamptz;
  v_prior timestamptz;
begin
  perform public.mova_require_platform_admin();
  select b.period_start, b.period_end into v_from, v_to
  from public.mova_admin_report_bounds(p_period, p_start, p_end) b;
  v_prior := v_from - (v_to - v_from);
  return jsonb_build_object(
    'current', public.mova_admin_overview_window(v_from, v_to),
    'prior', public.mova_admin_overview_window(v_prior, v_from),
    'weekly_active', coalesce((
      select jsonb_agg(jsonb_build_object('week', w.week, 'stylists', w.stylists) order by w.week)
      from (
        select date_trunc('week', a.created_at at time zone 'UTC')::date as week, count(distinct a.artist_business_id) as stylists
        from public.mova_appointments a
        where a.status <> 'draft' and public.mova_launch_analytics_includes(a.artist_business_id)
          and a.created_at >= greatest(v_from, v_launch) and a.created_at < v_to
        group by 1
      ) w), '[]'::jsonb),
    'top_stylists', coalesce((
      select jsonb_agg(t || jsonb_build_object('first_name', ownr.first_name, 'last_name', ownr.last_name)
        order by (t ->> 'completed')::integer desc, (t ->> 'bid')::bigint) from (
        select jsonb_build_object(
          'business_id', b.id, 'bid', b.business_number, 'name', coalesce(p.display_name, b.name), 'business_name', b.name,
          'completed', count(distinct a.id), 'processed_minor', coalesce(sum(pay.amount_minor), 0)) as t
        from public.mova_appointments a
        join public.mova_artist_businesses b on b.id = a.artist_business_id
        left join public.mova_artist_profiles p on p.artist_business_id = b.id
        left join public.mova_payments pay on pay.appointment_id = a.id and pay.collector = 'mova_processed' and pay.status = 'succeeded'
        where a.status = 'completed' and public.mova_launch_analytics_includes(b.id)
          and a.starts_at >= greatest(v_from, v_launch) and a.starts_at < v_to
        group by b.id, b.business_number, b.name, p.display_name
        order by count(distinct a.id) desc, b.business_number
        limit 5
      ) top
      left join lateral public.mova_admin_stylist_owner((t ->> 'business_id')::uuid) ownr on true), '[]'::jsonb),
    'needs_nudge', jsonb_build_object(
      'quiet', (select count(*) from public.mova_artist_businesses b where public.mova_launch_analytics_includes(b.id) and b.status = 'active'
        and not exists (select 1 from public.mova_appointments a where a.artist_business_id = b.id and a.created_at >= v_now - interval '14 days')),
      'items', coalesce((
        select jsonb_agg(n || jsonb_build_object('first_name', ownr.first_name, 'last_name', ownr.last_name)
          order by n ->> 'reason') from (
          (select jsonb_build_object('business_id', b.id, 'bid', b.business_number, 'name', coalesce(p.display_name, b.name),
              'business_name', b.name, 'reason', 'quiet') as n
           from public.mova_artist_businesses b left join public.mova_artist_profiles p on p.artist_business_id = b.id
           where public.mova_launch_analytics_includes(b.id) and b.status = 'active' and exists (select 1 from public.mova_appointments a where a.artist_business_id = b.id)
             and not exists (select 1 from public.mova_appointments a where a.artist_business_id = b.id and a.created_at >= v_now - interval '14 days')
           order by b.business_number limit 2)
          union all
          (select jsonb_build_object('business_id', b.id, 'bid', b.business_number, 'name', coalesce(p.display_name, b.name),
              'business_name', b.name, 'reason', 'stripe_restricted')
           from public.mova_stripe_connections s join public.mova_artist_businesses b on b.id = s.artist_business_id
           left join public.mova_artist_profiles p on p.artist_business_id = b.id
           where public.mova_launch_analytics_includes(b.id) and s.status = 'restricted' order by b.business_number limit 2)
          union all
          (select jsonb_build_object('business_id', b.id, 'bid', b.business_number, 'name', coalesce(p.display_name, b.name),
              'business_name', b.name, 'reason', 'published_no_bookings')
           from public.mova_artist_profiles p join public.mova_artist_businesses b on b.id = p.artist_business_id
           where public.mova_launch_analytics_includes(b.id) and p.is_published and b.status = 'active'
             and not exists (select 1 from public.mova_appointments a where a.artist_business_id = b.id)
           order by b.business_number limit 2)
        ) items
        left join lateral public.mova_admin_stylist_owner((n ->> 'business_id')::uuid) ownr on true), '[]'::jsonb)),
    'language', jsonb_build_object(
      'en_us', (select count(*) from public.mova_artist_profiles p join public.mova_artist_businesses b on b.id = p.artist_business_id where public.mova_launch_analytics_includes(b.id) and b.status = 'active' and p.preferred_locale = 'en-US'),
      'es_us', (select count(*) from public.mova_artist_profiles p join public.mova_artist_businesses b on b.id = p.artist_business_id where public.mova_launch_analytics_includes(b.id) and b.status = 'active' and p.preferred_locale = 'es-US'))
  );
end $$;

create or replace function public.mova_admin_activation() returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  launch_at timestamptz := public.mova_launch_analytics_started_at();
  current_month timestamp := date_trunc('month', now() at time zone 'UTC');
begin
  perform public.mova_require_platform_admin();
  return (
    with signups as (
      select u.id, u.email_confirmed_at as verified
      from auth.users u
      where u.email_confirmed_at >= greatest(launch_at, (current_month - interval '5 months') at time zone 'UTC')
        and u.email_confirmed_at <= now() and u.deleted_at is null
        and not exists (select 1 from public.mova_platform_admins a where a.user_id = u.id)
        and not exists (select 1 from public.mova_artist_memberships m
          where m.user_id = u.id and not public.mova_launch_analytics_includes(m.artist_business_id))
        and (
          exists (select 1 from public.mova_artist_memberships m where m.user_id = u.id and m.role = 'owner')
          or nullif(u.raw_user_meta_data ->> 'mova_discovery_visit', '') is not null
          or (launch_at = '-infinity'::timestamptz and exists (
            select 1 from public.mova_account_names n where n.user_id = u.id))
        )
    ), milestones as (
      select date_trunc('month', s.verified at time zone 'UTC')::date as cohort, s.verified,
        activity.published, activity.booked, activity.completed
      from signups s
      cross join lateral (
        select min(p.published_at) filter (where p.published_at >= s.verified) as published,
          min(bk.booked) as booked, min(bk.completed) as completed
        from public.mova_artist_memberships m
        join public.mova_artist_businesses b on b.id = m.artist_business_id and b.status <> 'deleted'
        left join public.mova_artist_profiles p on p.artist_business_id = b.id
        cross join lateral (
          select min(a.created_at) filter (where a.created_at >= s.verified) as booked,
            min(e.completed_at) filter (where e.completed_at >= s.verified) as completed
          from public.mova_appointments a
          left join lateral (
            select min(ev.occurred_at) as completed_at from public.mova_appointment_events ev
            where ev.appointment_id = a.id and ev.to_status = 'completed'
          ) e on a.status = 'completed'
          where a.artist_business_id = b.id and a.status <> 'draft'
        ) bk
        where m.user_id = s.id and m.role = 'owner'
          and public.mova_launch_analytics_includes(b.id)
      ) activity
    ), cohorts as (
      select cohort, count(*) as verified, count(published) as published,
        count(booked) as booked, count(completed) as completed,
        percentile_cont(0.5) within group (order by extract(epoch from published - verified) / 3600)::numeric(12,1) as published_hours,
        percentile_cont(0.5) within group (order by extract(epoch from booked - verified) / 3600)::numeric(12,1) as booked_hours,
        percentile_cont(0.5) within group (order by extract(epoch from completed - verified) / 3600)::numeric(12,1) as completed_hours
      from milestones group by cohort
    )
    select coalesce(jsonb_agg(to_jsonb(c) order by cohort desc), '[]'::jsonb) from cohorts c
  );
end;
$$;

create or replace function public.mova_admin_subscription_summary_for_period(
  p_period text, p_start date default null, p_end date default null
)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  since timestamptz;
  launch_at timestamptz := public.mova_launch_analytics_started_at();
  until_at timestamptz;
begin
  perform public.mova_require_platform_admin();
  select b.period_start, b.period_end into since, until_at
  from public.mova_admin_report_bounds(p_period, p_start, p_end) b;
  since := greatest(since, launch_at);
  return (
    with plans as (
      select coalesce(a.plan_key, 'free') as plan, count(*) as accounts
      from public.mova_artist_businesses b
      left join public.mova_business_plan_assignments a on a.artist_business_id = b.id and a.assignment_status = 'current'
      where public.mova_launch_analytics_includes(b.id) and b.status = 'active' and public.mova_account_available(b.id)
      group by 1
    ), subscriptions as (
      select s.*, c.monthly_price_minor from public.mova_billing_subscriptions s
      join public.mova_plan_catalog c on c.plan_key = s.plan_key
      where public.mova_launch_analytics_includes(s.artist_business_id) and s.livemode and s.stripe_subscription_id is not null
    ), trials as (
      select t.* from public.mova_plan_trials t
      join subscriptions s on s.stripe_subscription_id = t.stripe_subscription_id
      where t.started_at is not null
    )
    select jsonb_build_object(
      'plans', coalesce((select jsonb_object_agg(plan, accounts) from plans), '{}'::jsonb),
      'mrr_minor', (select coalesce(sum(monthly_price_minor), 0) from subscriptions where status = 'active'),
      'paid_subscriptions', (select count(*) from subscriptions where status = 'active'),
      'active_trials', (select count(*) from subscriptions where status = 'trialing' and trial_end > now()),
      'expiring_trials', (select count(*) from subscriptions where status = 'trialing' and trial_end > now() and trial_end <= now() + interval '7 days'),
      'trials_converted', (select count(*) from trials where converted_at >= since and converted_at < until_at),
      'trials_resolved', (select count(*) from trials where coalesce(converted_at, ended_at) >= since and coalesce(converted_at, ended_at) < until_at),
      'past_due', (select count(*) from subscriptions where status = 'past_due'),
      'pending_cancellations', (select count(*) from subscriptions where status in ('active', 'trialing', 'past_due') and cancel_at_period_end),
      'billing_events', (select jsonb_build_object(
        'payment_failures', count(*) filter (where type = 'invoice.payment_failed'),
        'cancellations', count(*) filter (where type = 'customer.subscription.deleted')
      ) from public.mova_billing_events
        where livemode and received_at >= since and received_at < until_at and processed_at is not null and error is null),
      'deletion_requests', (select count(*) from public.mova_account_closures where public.mova_launch_analytics_includes(artist_business_id) and source = 'stylist' and created_at >= since and created_at < until_at),
      'open_deletion_requests', (select count(*) from public.mova_account_closures where public.mova_launch_analytics_includes(artist_business_id) and source = 'stylist')
    )
  );
end;
$$;
