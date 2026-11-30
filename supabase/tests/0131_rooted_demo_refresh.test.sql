begin;
select plan(28);

insert into auth.users (id, email, email_confirmed_at) values
  ('e2500000-0000-4000-8000-000000000010', 'rooted-test-owner@example.invalid', now()),
  ('e2500000-0000-4000-8000-000000000011', 'rooted-test-admin@example.invalid', now());
select public.mova_grant_platform_admin('e2500000-0000-4000-8000-000000000011', 'Demo QA admin');

insert into public.mova_artist_businesses (id, business_number, name, status) values
  ('e2500000-0000-4000-8000-000000000001', 1, 'Rooted Beauty', 'active'),
  ('e2500000-0000-4000-8000-000000000009', 2, 'Another stylist', 'active');
insert into public.mova_artist_profiles (artist_business_id, display_name, handle, bio, specialties) values
  ('e2500000-0000-4000-8000-000000000001', 'Rooted Beauty', 'rooted-beauty', 'Keep this profile', '{Natural hair}');
insert into public.mova_artist_memberships (artist_business_id, user_id, role, status)
values ('e2500000-0000-4000-8000-000000000001', 'e2500000-0000-4000-8000-000000000010', 'owner', 'active');

insert into public.mova_locations
  (id, artist_business_id, name, location_type, booking_mode, calendar_ownership, payment_collector, time_zone)
values
  ('e2500000-0000-4000-8000-000000000101', 'e2500000-0000-4000-8000-000000000001', 'Studio', 'suite', 'instant', 'mova', 'artist', 'America/New_York'),
  ('e2500000-0000-4000-8000-000000000102', 'e2500000-0000-4000-8000-000000000001', 'Salon', 'commission_salon', 'request', 'mova', 'salon', 'America/New_York');
insert into public.mova_location_hours (artist_business_id, location_id, weekday, opens_at, closes_at)
select l.artist_business_id, l.id, d, '09:00', '18:00'
from public.mova_locations l cross join generate_series(0,6) d;

insert into public.mova_services (id, artist_business_id, name, category, duration_minutes, buffer_minutes, base_price_minor, location_assignment_mode, status)
values ('e2500000-0000-4000-8000-000000000201', 'e2500000-0000-4000-8000-000000000001', 'Silk Press', 'Styling', 60, 15, 9000, 'all', 'active');

-- An existing staff-created booking spans tomorrow's working hours.
insert into public.mova_appointments (artist_business_id, location_id, service_id, source, status, starts_at, ends_at,
  service_name_snapshot, service_price_minor, client_name, manage_token_hash, idempotency_key)
values (
  'e2500000-0000-4000-8000-000000000001','e2500000-0000-4000-8000-000000000101','e2500000-0000-4000-8000-000000000201',
  'artist', 'confirmed', (((now() at time zone 'America/New_York')::date + 1) + time '09:00') at time zone 'America/New_York',
  (((now() at time zone 'America/New_York')::date + 1) + time '18:00') at time zone 'America/New_York',
  'Staff-created appointment', 9000, 'Walkthrough guest', decode(repeat('af',32),'hex'), 'staff-created-appointment'
);

select ok(not has_function_privilege('anon', 'public.mova_admin_rooted_demo_refresh(uuid,boolean)', 'execute'), 'anonymous visitors cannot reach the admin RPC');
select ok(not has_function_privilege('authenticated', 'public.mova_refresh_rooted_demo(boolean)', 'execute'), 'browser sessions cannot reach the scheduler RPC');
select set_config('request.jwt.claims', '{"sub":"e2500000-0000-4000-8000-000000000010","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select public.mova_admin_rooted_demo_refresh('e2500000-0000-4000-8000-000000000001', true)$$,
  '42501', 'PLATFORM_ADMIN_REQUIRED', 'a demo stylist cannot invoke the admin refresh');
reset role;
select set_config('request.jwt.claims', '{"sub":"e2500000-0000-4000-8000-000000000011","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select public.mova_admin_rooted_demo_refresh('e2500000-0000-4000-8000-000000000009', true)$$,
  '22023', 'DEMO_REFRESH_WRONG_ACCOUNT', 'an administrator cannot run the refresh for another stylist');
select is((public.mova_admin_rooted_demo_refresh('e2500000-0000-4000-8000-000000000001')->>'status'), 'never_refreshed', 'admin can see refresh status');
reset role;

insert into public.mova_stripe_connections (artist_business_id, stripe_account_id, livemode)
values ('e2500000-0000-4000-8000-000000000001', 'acct_rootedSandboxFixture', false);

set local role service_role;
select is((public.mova_refresh_rooted_demo(false)->>'status'), 'refreshed', 'cron seeds the demo with a sandbox connection');
select is((public.mova_refresh_rooted_demo(false)->>'status'), 'already_refreshed', 'scheduled retries skip an already refreshed day');
reset role;
select is((select count(*)::int from public.mova_appointments where artist_business_id = 'e2500000-0000-4000-8000-000000000009'), 0, 'other tenants are untouched');
select is((select count(*)::int from public.mova_clients where marketing_opted_out and email is null and phone is null), 6, 'clients are fictional and lack deliverable contacts');
select is((select status from public.mova_appointments where idempotency_key = 'staff-created-appointment'), 'confirmed', 'keeps a staff-created booking');
select ok(not exists (
  select 1 from public.mova_appointments a join public.mova_appointments b
  on b.idempotency_key = 'staff-created-appointment' and a.starts_at < b.ends_at and a.ends_at > b.starts_at
  where a.idempotency_key like 'rooted-demo-refresh:%'
), 'generated bookings avoid existing commitments across locations');
select is((select count(*)::int from public.mova_appointments where status = 'pending_artist'), 2, 'two actionable requests are seeded');
select ok(exists(select 1 from public.mova_appointments where status = 'completed'), 'recent completed visits are seeded');
select ok(exists(select 1 from public.mova_reviews where artist_reply is null and not public_display_enabled), 'private reviews are available for replies');
select ok(exists(select 1 from public.mova_payment_ledger where category = 'recorded_artist'), 'Money shows fictional manual receipts');
select ok(not exists(select 1 from public.mova_payments where provider is not null), 'no processor payments exist');
select is((select count(*)::int from public.mova_conversations), 2, 'Concierge has two inbox examples');
select ok(exists(select 1 from public.mova_reports_daily_rollups where page_views > 0 and service_value_minor > 0), 'Reports combines traffic with completed visits');
select is((select plan_key || ':' || assignment_source from public.mova_business_plan_assignments
  where artist_business_id = 'e2500000-0000-4000-8000-000000000001'), 'ai_growth:admin', 'demo keeps a full license outside trials');
select ok(not exists(select 1 from public.mova_outbox_events where delivered_at is null), 'the synthetic outbox events are ineligible for delivery');

select public.mova_enqueue_stylist_reminders(starts_at - interval '1 hour')
from public.mova_appointments where idempotency_key like 'rooted-demo-refresh:visit:%' and starts_at > now()
order by starts_at limit 1;
select ok(exists(select 1 from public.mova_outbox_events where event_type = 'appointment.stylist_reminder' and delivered_at is not null)
  and not exists(select 1 from public.mova_outbox_events where event_type = 'appointment.stylist_reminder' and delivered_at is null),
  'later reminders for seeded appointments are also ineligible for delivery');

set local role authenticated;
select is((public.mova_admin_rooted_demo_refresh('e2500000-0000-4000-8000-000000000001', true)->>'appointments')::int, 0,
  'manual retry does not duplicate appointments or requests');
reset role;
select ok(exists(select 1 from public.mova_admin_activity where action = 'stylist.demo_refreshed'), 'the manual refresh is audited');

select is((select bio from public.mova_artist_profiles where handle = 'rooted-beauty'), 'Keep this profile', 'keeps the profile content');
select ok(exists(select 1 from public.mova_forecasts where method_version = 'rooted-demo-refresh-v1'
  and booked_minor > 0 and likely_minor >= booked_minor), 'Revenue Center estimate uses seeded visits');
select is(public.mova_dispatch_outbox_events(), 0, 'the dispatcher does not lease generated messages, reviews or reminders');

select is((select stripe_account_id from public.mova_stripe_connections where artist_business_id='e2500000-0000-4000-8000-000000000001'),
  'acct_rootedSandboxFixture', 'the refresh keeps the sandbox connection');
update public.mova_stripe_connections set livemode=true where artist_business_id='e2500000-0000-4000-8000-000000000001';
select throws_ok($$select public.mova_refresh_rooted_demo(true)$$,
  '55000','DEMO_REFRESH_BILLING_CONNECTED','the refresh continues to refuse a live connection');
select * from finish();
rollback;
