begin;
set local time zone 'UTC';
select plan(7);

insert into public.mova_artist_businesses (id, name, status)
values ('a1350000-0000-4000-8000-000000000001', 'Time suggestion test', 'active');
insert into public.mova_locations (id, artist_business_id, name, location_type, booking_mode, calendar_ownership, payment_collector, time_zone)
values ('a1350000-0000-4000-8000-000000000002', 'a1350000-0000-4000-8000-000000000001', 'Test salon', 'commission_salon', 'request', 'external', 'salon', 'UTC');
insert into public.mova_location_hours (artist_business_id, location_id, weekday, opens_at, closes_at)
select 'a1350000-0000-4000-8000-000000000001', 'a1350000-0000-4000-8000-000000000002', day, time '09:00', time '17:00'
from generate_series(0, 6) day;
insert into public.mova_services (id, artist_business_id, name, category, duration_minutes, buffer_minutes, base_price_minor, status, deposit_type, deposit_value)
values ('a1350000-0000-4000-8000-000000000003', 'a1350000-0000-4000-8000-000000000001', 'Hydration Treatment', 'Treatment', 60, 10, 8000, 'active', 'none', 0);
insert into public.mova_appointments (
  id, artist_business_id, location_id, service_id, status, starts_at, ends_at, request_expires_at,
  service_name_snapshot, service_price_minor, balance_due_minor, client_name, manage_token_hash, idempotency_key
)
values (
  'a1350000-0000-4000-8000-000000000004', 'a1350000-0000-4000-8000-000000000001',
  'a1350000-0000-4000-8000-000000000002', 'a1350000-0000-4000-8000-000000000003',
  'pending_artist', current_date + 3 + time '10:00', current_date + 3 + time '11:10', now() + interval '24 hours',
  'Hydration Treatment', 8000, 8000, 'Synthetic Client', decode(repeat('ab', 32), 'hex'), 'qa-booking'
);

select is(public.mova_booking_suggest_time(
  'a1350000-0000-4000-8000-000000000004', 'a1350000-0000-4000-8000-000000000001',
  current_date + 4 + time '14:00', 'qa-suggestion'
)->>'status', 'pending_artist', 'a suggestion leaves the booking pending');

select ok((select starts_at = current_date + 3 + time '10:00'
  and artist_suggested_starts_at = current_date + 4 + time '14:00'
  and artist_suggested_ends_at = current_date + 4 + time '15:10'
  from public.mova_appointments where id = 'a1350000-0000-4000-8000-000000000004'),
  'suggestion preserves both the original start and the exact duration');

select is((select count(*)::int from public.mova_outbox_events
  where aggregate_id = 'a1350000-0000-4000-8000-000000000004' and event_type = 'appointment.time_suggested'),
  1, 'one time suggestion event is queued');

select is(public.mova_booking_suggest_time(
  'a1350000-0000-4000-8000-000000000004', 'a1350000-0000-4000-8000-000000000001',
  current_date + 4 + time '14:00', 'qa-suggestion'
)->>'replayed', 'true', 'retrying the same suggestion reuses the result');

select is((select count(*)::int from public.mova_outbox_events
  where aggregate_id = 'a1350000-0000-4000-8000-000000000004' and event_type = 'appointment.time_suggested'),
  1, 'retrying does not queue a duplicate event');

select is(public.mova_booking_suggestion_response(
  'a1350000-0000-4000-8000-000000000004', decode(repeat('ab', 32), 'hex'), 'accept', 'qa-client-acceptance'
)->>'status', 'confirmed', 'client acceptance confirms the booking');

select ok((select starts_at = current_date + 4 + time '14:00' and ends_at = current_date + 4 + time '15:10'
  and artist_suggested_starts_at is null
  from public.mova_appointments where id = 'a1350000-0000-4000-8000-000000000004'),
  'the confirmed appointment uses the offered time and duration');

select * from finish();
rollback;
