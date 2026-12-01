-- Reuse private, self-scoped account names for both stylist profile forms.
-- The existing profile RPCs continue to enforce verified signup and business ownership.
create function public.mova_save_own_account_name(p_first_name text, p_last_name text)
returns void language sql security invoker set search_path = '' as $$
  insert into public.mova_account_names (user_id, first_name, last_name)
  values (auth.uid(), btrim(p_first_name), btrim(p_last_name))
  on conflict (user_id) do update
  set first_name = excluded.first_name, last_name = excluded.last_name
  where (mova_account_names.first_name, mova_account_names.last_name)
    is distinct from (excluded.first_name, excluded.last_name);
$$;

create function public.mova_claim_artist_profile_with_names(
  p_display_name text, p_handle text, p_specialties text[], p_bio text, p_preferred_locale text,
  p_first_name text, p_last_name text
)
returns table(artist_business_id uuid, profile_id uuid, handle text)
language plpgsql security invoker set search_path = '' as $$
begin
  return query select * from public.mova_claim_artist_profile(
    p_display_name, p_handle, p_specialties, p_bio, p_preferred_locale
  );
  perform public.mova_save_own_account_name(p_first_name, p_last_name);
end;
$$;

create function public.mova_update_artist_profile_with_names(
  p_artist_business_id uuid, p_display_name text, p_handle text, p_specialties text[], p_bio text,
  p_preferred_locale text, p_first_name text, p_last_name text, p_contact jsonb default null
)
returns table(handle text)
language plpgsql security invoker set search_path = '' as $$
begin
  return query select * from public.mova_update_artist_profile(
    p_artist_business_id, p_display_name, p_handle, p_specialties, p_bio, p_preferred_locale
  );
  if p_contact is not null then
    perform public.mova_update_artist_contact(
      p_artist_business_id, p_contact ->> 'phone', p_contact ->> 'email',
      p_contact ->> 'website', p_contact -> 'social'
    );
  end if;
  perform public.mova_save_own_account_name(p_first_name, p_last_name);
end;
$$;

revoke all on function public.mova_save_own_account_name(text, text) from public, anon;
revoke all on function public.mova_claim_artist_profile_with_names(text, text, text[], text, text, text, text) from public, anon;
revoke all on function public.mova_update_artist_profile_with_names(uuid, text, text, text[], text, text, text, text, jsonb) from public, anon;
grant execute on function public.mova_save_own_account_name(text, text) to authenticated;
grant execute on function public.mova_claim_artist_profile_with_names(text, text, text[], text, text, text, text) to authenticated;
grant execute on function public.mova_update_artist_profile_with_names(uuid, text, text, text[], text, text, text, text, jsonb) to authenticated;

-- Only the existing security-definer admin reports may look up a business owner's private name.
create function public.mova_admin_stylist_owner(p_business_id uuid)
returns table(email text, first_name text, last_name text)
language sql stable security invoker set search_path = '' as $$
  select u.email::text,
    coalesce(n.first_name, left(nullif(btrim(u.raw_user_meta_data ->> 'first_name'), ''), 80)),
    coalesce(n.last_name, left(nullif(btrim(u.raw_user_meta_data ->> 'last_name'), ''), 80))
  from public.mova_artist_memberships m
  join auth.users u on u.id = m.user_id
  left join public.mova_account_names n on n.user_id = m.user_id
  where m.artist_business_id = p_business_id and m.role = 'owner' and m.status = 'active'
  order by m.created_at, m.user_id limit 1;
$$;

revoke all on function public.mova_admin_stylist_owner(uuid) from public, anon, authenticated;

create or replace function public.mova_admin_stylists(
  p_filter text default 'all', p_search text default null, p_limit integer default 25, p_offset integer default 0
) returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_q text := nullif(btrim(coalesce(p_search, '')), '');
  v_like text;
  v_bid bigint;
begin
  perform public.mova_require_platform_admin();
  if p_filter not in ('all', 'active', 'onboarding', 'quiet', 'restricted', 'suspended') then
    raise exception using errcode = '22023', message = 'STYLIST_FILTER_INVALID';
  end if;
  if v_q is not null then
    v_like := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
    if v_q ~* '^(BID-)?[0-9]{1,12}$' then v_bid := regexp_replace(v_q, '[^0-9]', '', 'g')::bigint; end if;
  end if;
  return (
    with base as (
      select b.id, b.business_number, b.name as business_name, b.status as business_status,
        p.display_name, p.handle, coalesce(p.is_published, false) as is_published,
        s.status as stripe_status,
        coalesce(plan.plan_name, 'Free') as plan_name,
        (select f.fee_bps from public.mova_business_fee(b.id) f) as fee_bps,
        (select max(a.created_at) from public.mova_appointments a where a.artist_business_id = b.id and a.status <> 'draft') as last_booking_at,
        (select count(*) from public.mova_appointments a where a.artist_business_id = b.id and a.status = 'completed' and a.starts_at >= now() - interval '30 days') as done_30d,
        ownr.email as owner_email, ownr.first_name, ownr.last_name
      from public.mova_artist_businesses b
      left join public.mova_artist_profiles p on p.artist_business_id = b.id
      left join public.mova_stripe_connections s on s.artist_business_id = b.id
      left join lateral (
        select c.display_name as plan_name from public.mova_business_plan_assignments pa
        join public.mova_plan_catalog c on c.plan_key = pa.plan_key
        where pa.artist_business_id = b.id and pa.assignment_status = 'current'
      ) plan on true
      left join lateral public.mova_admin_stylist_owner(b.id) ownr on true
      where b.status <> 'deleted'
    ), keyed as (
      select base.*,
        case when business_status = 'suspended' then 'suspended'
          when not is_published and last_booking_at is null then 'onboarding'
          when last_booking_at is null or last_booking_at < now() - interval '14 days' then 'quiet'
          else 'active' end as status_key
      from base
    ), searched as (
      select k.* from keyed k
      where v_q is null
        or k.business_name ilike v_like or coalesce(k.display_name, '') ilike v_like
        or coalesce(k.handle, '') ilike v_like or coalesce(k.owner_email, '') ilike v_like
        or concat_ws(' ', k.first_name, k.last_name) ilike v_like
        or (v_bid is not null and k.business_number = v_bid)
    ), filtered as (
      select f.* from searched f
      where p_filter = 'all' or (p_filter = 'restricted' and f.stripe_status = 'restricted') or f.status_key = p_filter
    ), page as (
      select f.* from filtered f
      order by f.last_booking_at desc nulls last, f.business_number
      limit least(greatest(coalesce(p_limit, 25), 1), 100) offset greatest(coalesce(p_offset, 0), 0)
    )
    select jsonb_build_object(
      'stylists', coalesce((select jsonb_agg(jsonb_build_object(
          'id', g.id, 'bid', g.business_number, 'name', coalesce(g.display_name, g.business_name),
          'first_name', g.first_name, 'last_name', g.last_name,
          'business_name', g.business_name, 'handle', g.handle, 'status_key', g.status_key,
          'stripe_status', coalesce(g.stripe_status, 'not_connected'), 'plan_name', g.plan_name,
          'fee_bps', g.fee_bps, 'done_30d', g.done_30d, 'last_booking_at', g.last_booking_at
        ) order by g.last_booking_at desc nulls last, g.business_number) from page g), '[]'::jsonb),
      'total', (select count(*) from filtered),
      'counts', jsonb_build_object(
        'all', (select count(*) from keyed),
        'active', (select count(*) from keyed where status_key = 'active'),
        'onboarding', (select count(*) from keyed where status_key = 'onboarding'),
        'quiet', (select count(*) from keyed where status_key = 'quiet'),
        'restricted', (select count(*) from keyed where stripe_status = 'restricted'),
        'suspended', (select count(*) from keyed where status_key = 'suspended'))
    )
  );
end $$;

-- A4: one stylist. Viewing is logged.
create or replace function public.mova_admin_stylist_detail(p_business_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_business public.mova_artist_businesses%rowtype;
  v_fee record;
  v_owner record;
  v_result jsonb;
begin
  perform public.mova_require_platform_admin();
  select * into v_business from public.mova_artist_businesses where id = p_business_id and status <> 'deleted';
  if not found then raise exception using errcode = 'P0002', message = 'BUSINESS_NOT_FOUND'; end if;
  select * into v_owner from public.mova_admin_stylist_owner(p_business_id);
  select * into v_fee from public.mova_business_fee(p_business_id);
  perform public.mova_admin_log('stylist.viewed', 'artist_business', p_business_id::text, p_business_id, null, '{}'::jsonb);

  v_result := jsonb_build_object(
    'business', jsonb_build_object('id', v_business.id, 'bid', v_business.business_number, 'name', v_business.name,
      'status', v_business.status, 'created_at', v_business.created_at),
    'profile', (select jsonb_build_object('display_name', p.display_name, 'handle', p.handle, 'is_published', p.is_published,
        'published_at', p.published_at, 'preferred_locale', p.preferred_locale, 'has_photo', p.profile_photo_path is not null)
      from public.mova_artist_profiles p where p.artist_business_id = p_business_id),
    'owner_email', v_owner.email, 'first_name', v_owner.first_name, 'last_name', v_owner.last_name,
    'plan', jsonb_build_object('key', coalesce(v_fee.plan_key, 'free'),
      'name', coalesce((select c.display_name from public.mova_plan_catalog c where c.plan_key = v_fee.plan_key), 'Free')),
    'fee', jsonb_build_object('fee_bps', v_fee.fee_bps,
      'source', case when exists (select 1 from public.mova_stylist_fee_overrides o where o.artist_business_id = p_business_id
          and o.starts_at <= now() and (o.ends_at is null or o.ends_at > now())) then 'override'
        when v_fee.plan_key is not null then 'plan' else 'platform' end),
    'stripe', (select jsonb_build_object('status', s.status, 'charges_enabled', s.charges_enabled, 'payouts_enabled', s.payouts_enabled)
      from public.mova_stripe_connections s where s.artist_business_id = p_business_id),
    'metrics', jsonb_build_object(
      'completed_30d', (select count(*) from public.mova_appointments a where a.artist_business_id = p_business_id and a.status = 'completed' and a.starts_at >= now() - interval '30 days'),
      'processed_30d_minor', (select coalesce(sum(pay.amount_minor), 0) from public.mova_payments pay where pay.artist_business_id = p_business_id and pay.collector = 'mova_processed' and pay.status = 'succeeded' and pay.created_at >= now() - interval '30 days'),
      'fees_30d_minor', (select coalesce(sum(pay.platform_fee_minor), 0) from public.mova_payments pay where pay.artist_business_id = p_business_id and pay.collector = 'mova_processed' and pay.status = 'succeeded' and pay.created_at >= now() - interval '30 days'),
      'repeat_clients_90d', (select count(*) from (select a.client_id from public.mova_appointments a
          where a.artist_business_id = p_business_id and a.status = 'completed' and a.client_id is not null and a.starts_at >= now() - interval '90 days'
          group by a.client_id having count(*) >= 2) r),
      'clients_90d', (select count(distinct a.client_id) from public.mova_appointments a
          where a.artist_business_id = p_business_id and a.status = 'completed' and a.client_id is not null and a.starts_at >= now() - interval '90 days'),
      'locations', (select count(*) from public.mova_locations l where l.artist_business_id = p_business_id and l.is_active),
      'services', (select count(*) from public.mova_services sv where sv.artist_business_id = p_business_id and sv.status = 'active'),
      'clients', (select count(*) from public.mova_clients c where c.artist_business_id = p_business_id)),
    'switches', jsonb_build_object(
      'zelle_recorded', coalesce((select pm.zelle_recorded_enabled from public.mova_payment_method_settings pm where pm.artist_business_id = p_business_id), true),
      'rebooking_autopilot', coalesce((select a.enabled from public.mova_autopilot_settings a where a.artist_business_id = p_business_id), false),
      'ai_concierge', coalesce((select c.enabled from public.mova_concierge_settings c where c.artist_business_id = p_business_id), false),
      'wallet_card', coalesce((select f.wallet_card from public.mova_feature_settings f where f.artist_business_id = p_business_id), true),
      'social_share', coalesce((select f.social_share from public.mova_feature_settings f where f.artist_business_id = p_business_id), true)),
    'feedback', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'type', m.type, 'status', m.status,
        'created_at', m.created_at, 'preview', left(m.message, 120)) order by m.created_at desc)
      from (select * from public.mova_support_messages where artist_business_id = p_business_id order by created_at desc limit 3) m), '[]'::jsonb),
    'overrides', coalesce((select jsonb_agg(jsonb_build_object('fee_bps', o.fee_bps, 'starts_at', o.starts_at, 'ends_at', o.ends_at, 'reason', o.reason)
      order by o.starts_at desc) from public.mova_stylist_fee_overrides o where o.artist_business_id = p_business_id), '[]'::jsonb)
  );
  return v_result;
end $$;

create or replace function public.mova_admin_overview_for_period(
  p_period text, p_start date default null, p_end date default null
) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_now timestamptz := now();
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
        where a.status <> 'draft' and a.created_at >= v_from and a.created_at < v_to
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
        where a.status = 'completed' and a.starts_at >= v_from and a.starts_at < v_to
        group by b.id, b.business_number, b.name, p.display_name
        order by count(distinct a.id) desc, b.business_number
        limit 5
      ) top
      left join lateral public.mova_admin_stylist_owner((t ->> 'business_id')::uuid) ownr on true), '[]'::jsonb),
    'needs_nudge', jsonb_build_object(
      'quiet', (select count(*) from public.mova_artist_businesses b where b.status = 'active'
        and not exists (select 1 from public.mova_appointments a where a.artist_business_id = b.id and a.created_at >= v_now - interval '14 days')),
      'items', coalesce((
        select jsonb_agg(n || jsonb_build_object('first_name', ownr.first_name, 'last_name', ownr.last_name)
          order by n ->> 'reason') from (
          (select jsonb_build_object('business_id', b.id, 'bid', b.business_number, 'name', coalesce(p.display_name, b.name),
              'business_name', b.name, 'reason', 'quiet') as n
           from public.mova_artist_businesses b left join public.mova_artist_profiles p on p.artist_business_id = b.id
           where b.status = 'active' and exists (select 1 from public.mova_appointments a where a.artist_business_id = b.id)
             and not exists (select 1 from public.mova_appointments a where a.artist_business_id = b.id and a.created_at >= v_now - interval '14 days')
           order by b.business_number limit 2)
          union all
          (select jsonb_build_object('business_id', b.id, 'bid', b.business_number, 'name', coalesce(p.display_name, b.name),
              'business_name', b.name, 'reason', 'stripe_restricted')
           from public.mova_stripe_connections s join public.mova_artist_businesses b on b.id = s.artist_business_id
           left join public.mova_artist_profiles p on p.artist_business_id = b.id
           where s.status = 'restricted' order by b.business_number limit 2)
          union all
          (select jsonb_build_object('business_id', b.id, 'bid', b.business_number, 'name', coalesce(p.display_name, b.name),
              'business_name', b.name, 'reason', 'published_no_bookings')
           from public.mova_artist_profiles p join public.mova_artist_businesses b on b.id = p.artist_business_id
           where p.is_published and b.status = 'active'
             and not exists (select 1 from public.mova_appointments a where a.artist_business_id = b.id)
           order by b.business_number limit 2)
        ) items
        left join lateral public.mova_admin_stylist_owner((n ->> 'business_id')::uuid) ownr on true), '[]'::jsonb)),
    'language', jsonb_build_object(
      'en_us', (select count(*) from public.mova_artist_profiles p join public.mova_artist_businesses b on b.id = p.artist_business_id where b.status = 'active' and p.preferred_locale = 'en-US'),
      'es_us', (select count(*) from public.mova_artist_profiles p join public.mova_artist_businesses b on b.id = p.artist_business_id where b.status = 'active' and p.preferred_locale = 'es-US'))
  );
end $$;

