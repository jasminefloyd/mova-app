begin;
select plan(7);

insert into public.mova_artist_businesses(id, name, status)
values ('a1360000-0000-4000-8000-000000000001', 'Calendar details fixture', 'active');
insert into public.mova_locations(id, artist_business_id, name, location_type, booking_mode, calendar_ownership, payment_collector, time_zone)
values ('a1360000-0000-4000-8000-000000000002', 'a1360000-0000-4000-8000-000000000001', 'Suite 9', 'suite', 'instant', 'mova', 'artist', 'UTC');
insert into public.mova_services(id, artist_business_id, name, category, duration_minutes, base_price_minor, status)
values
  ('a1360000-0000-4000-8000-000000000003', 'a1360000-0000-4000-8000-000000000001', 'Silk Press', 'Styling', 60, 5000, 'active'),
  ('a1360000-0000-4000-8000-000000000004', 'a1360000-0000-4000-8000-000000000001', 'Trim', 'Styling', 30, 3000, 'active');
insert into public.mova_clients(id, artist_business_id, display_name)
values ('a1360000-0000-4000-8000-000000000005', 'a1360000-0000-4000-8000-000000000001', 'Private Client');
insert into public.mova_appointments(
  id, artist_business_id, location_id, service_id, client_id, status, starts_at, ends_at,
  service_name_snapshot, service_price_minor, deposit_due_minor, balance_due_minor,
  client_name, manage_token_hash, idempotency_key
)
select appointment_id, 'a1360000-0000-4000-8000-000000000001',
  'a1360000-0000-4000-8000-000000000002', 'a1360000-0000-4000-8000-000000000003',
  'a1360000-0000-4000-8000-000000000005', state, now() + day, now() + day + interval '90 minutes',
  label, 8000, deposit, 8000 - deposit, 'Private Client', decode(md5(appointment_id::text), 'hex'), appointment_id::text
from (values
  ('a1360000-0000-4000-8000-000000000006'::uuid, 'completed', interval '-2 days', 'Silk Press', 0),
  ('a1360000-0000-4000-8000-000000000007'::uuid, 'confirmed', interval '2 days', 'Silk Press + Trim', 1000)
) as fixture(appointment_id, state, day, label, deposit);
insert into public.mova_appointment_services(
  artist_business_id, appointment_id, service_id, position, service_name_snapshot,
  duration_minutes_snapshot, price_minor_snapshot, deposit_type_snapshot, deposit_value_snapshot, deposit_due_minor_snapshot
)
values
  ('a1360000-0000-4000-8000-000000000001', 'a1360000-0000-4000-8000-000000000007', 'a1360000-0000-4000-8000-000000000004', 2, 'Trim', 30, 3000, 'none', 0, 0),
  ('a1360000-0000-4000-8000-000000000001', 'a1360000-0000-4000-8000-000000000007', 'a1360000-0000-4000-8000-000000000003', 1, 'Silk Press', 60, 5000, 'fixed', 1000, 1000);

create temp view calendar_details as
select * from public.mova_calendar_event_details('a1360000-0000-4000-8000-000000000001', '{}', null, 10);

select results_eq(
  $$select service_name, client_type, deposit_status from calendar_details order by starts_at$$,
  $$values ('Silk Press'::text, 'new'::text, 'not_required'::text), ('Silk Press', 'existing', 'due')$$,
  'Uses the first service and distinguishes new clients, returning clients, and deposits due'
);
select ok((select bool_and(appointment_number > 0 and business_number > 0 and location_name = 'Suite 9') from calendar_details),
  'Every appointment includes its deep-link numbers and booked location');
select ok((select not (to_jsonb(d) ?| array['client_name','client_email','manage_token_hash']) from calendar_details d limit 1),
  'Exports neither client identity nor the booking management token');
select is((select count(*)::integer from public.mova_calendar_event_details(
  'a1360000-0000-4000-8000-000000000001', array['a1360000-0000-4000-8000-000000000002'::uuid], now(), 10)), 1,
  'The location and time filters exclude prior visits from export');
select is((select count(*)::integer from public.mova_calendar_event_details(
  'a1360000-0000-4000-8000-000000000008', '{}', null, 10)), 0, 'Does not expose appointments from another business');
select ok(has_function_privilege('service_role', 'public.mova_calendar_event_details(uuid,uuid[],timestamptz,integer)', 'execute')
  and not has_function_privilege('authenticated', 'public.mova_calendar_event_details(uuid,uuid[],timestamptz,integer)', 'execute')
  and not has_function_privilege('anon', 'public.mova_calendar_event_details(uuid,uuid[],timestamptz,integer)', 'execute'),
  'Only the service role can execute the calendar query');
insert into public.mova_payments(
  artist_business_id, appointment_id, method, collector, status, amount_minor, provider, provider_payment_id, idempotency_key, checkout_kind
)
values ('a1360000-0000-4000-8000-000000000001', 'a1360000-0000-4000-8000-000000000007',
  'card_checkout', 'mova_processed', 'succeeded', 1000, 'stripe', 'pi_calendar_deposit', 'calendar-deposit', 'deposit');
update public.mova_appointments set deposit_due_minor = 0 where id = 'a1360000-0000-4000-8000-000000000007';
select is((select deposit_status from calendar_details where id = 'a1360000-0000-4000-8000-000000000007'),
  'paid', 'Recognizes the captured deposit after Stripe clears the amount due');
select * from finish();
rollback;
