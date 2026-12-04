-- Mova Help, phase 3 (2026-12-04): answers that know the stylist's own setup.
-- A read-only snapshot of settings that explain most "why is X happening" questions. Only the help-chat
-- Edge Function (service role) calls it, after it has checked the caller belongs to the business.
-- Never includes client names, contact details, notes, appointments or money amounts.

create function public.mova_help_account_context(p_business_id uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'plan', coalesce((select plan_key from public.mova_business_plan_assignments
        where artist_business_id = p_business_id and assignment_status = 'current' order by assigned_at desc limit 1), 'free'),
    'trial_ends_at', (select ends_at from public.mova_plan_trials
        where artist_business_id = p_business_id and started_at is not null and ended_at is null and ends_at > now() order by started_at desc limit 1),
    'page', (select jsonb_build_object('published', is_published, 'link', handle) from public.mova_artist_profiles where artist_business_id = p_business_id limit 1),
    'locations', coalesce((select jsonb_agg(jsonb_build_object(
        'name', l.name, 'type', l.location_type, 'booking_mode', l.booking_mode, 'who_collects_payment', l.payment_collector,
        'calendar', l.calendar_ownership, 'booking_on', l.is_active,
        'open_days', (select count(distinct h.weekday) from public.mova_location_hours h where h.location_id = l.id)) order by l.created_at)
      from public.mova_locations l where l.artist_business_id = p_business_id), '[]'::jsonb),
    'services', (select jsonb_build_object('active', count(*) filter (where status = 'active'),
        'with_deposit', count(*) filter (where status = 'active' and deposit_type <> 'none'))
      from public.mova_services where artist_business_id = p_business_id),
    'stripe', (select jsonb_build_object('status', status, 'charges_enabled', charges_enabled, 'payouts_enabled', payouts_enabled, 'details_submitted', details_submitted)
      from public.mova_stripe_connections where artist_business_id = p_business_id order by updated_at desc limit 1),
    'payment_settings', (select jsonb_build_object('cash', cash_enabled, 'other', other_enabled, 'deposits_enabled', deposits_enabled, 'pay_links_enabled', pay_links_enabled)
      from public.mova_payment_method_settings where artist_business_id = p_business_id),
    'reviews', (select jsonb_build_object('ask_after_visit', ask_after_visit, 'google_review_link_added', coalesce(google_review_url, '') <> '')
      from public.mova_review_settings where artist_business_id = p_business_id),
    'concierge_on', coalesce((select enabled from public.mova_concierge_settings where artist_business_id = p_business_id), false)
  );
$$;
revoke all on function public.mova_help_account_context(uuid) from public, anon, authenticated;
grant execute on function public.mova_help_account_context(uuid) to service_role;
