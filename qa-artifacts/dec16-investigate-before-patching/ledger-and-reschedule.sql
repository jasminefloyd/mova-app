\set ON_ERROR_STOP on
begin;
set local timezone to 'UTC';
select plan(8);

insert into public.mova_artist_businesses(id, name, status)
values ('e1600000-0000-4000-8000-000000000001', 'QA reconciliation', 'active');
insert into public.mova_locations(id, artist_business_id, name, location_type, booking_mode, calendar_ownership, payment_collector, time_zone)
values
  ('e1600000-0000-4000-8000-000000000101', 'e1600000-0000-4000-8000-000000000001', 'QA studio', 'suite', 'instant', 'mova', 'artist', 'UTC'),
  ('e1600000-0000-4000-8000-000000000102', 'e1600000-0000-4000-8000-000000000001', 'QA salon', 'commission_salon', 'request', 'external', 'salon', 'UTC');
insert into public.mova_location_hours(artist_business_id, location_id, weekday, opens_at, closes_at)
select 'e1600000-0000-4000-8000-000000000001', 'e1600000-0000-4000-8000-000000000101', day, '09:00', '17:00'
from generate_series(0,6) as day;
insert into public.mova_location_policies(location_id, artist_business_id, lead_time_minutes, booking_horizon_days, buffer_before_minutes, buffer_after_minutes)
values ('e1600000-0000-4000-8000-000000000101', 'e1600000-0000-4000-8000-000000000001', 60, 28, 10, 10);
insert into public.mova_services(id, artist_business_id, name, category, duration_minutes, base_price_minor, status, deposit_type, deposit_value)
values ('e1600000-0000-4000-8000-000000000201', 'e1600000-0000-4000-8000-000000000001', 'QA service', 'Styling', 60, 11000, 'active', 'none', 0);
insert into public.mova_clients(id, artist_business_id, display_name)
values ('e1600000-0000-4000-8000-000000000301', 'e1600000-0000-4000-8000-000000000001', 'Synthetic client');

insert into public.mova_appointments(id,artist_business_id,location_id,service_id,client_id,status,starts_at,ends_at,
    service_name_snapshot,service_price_minor,balance_due_minor,client_name,manage_token_hash,idempotency_key)
select ('e1600000-0000-4000-8000-00000000040' || n)::uuid,
  'e1600000-0000-4000-8000-000000000001',
  ('e1600000-0000-4000-8000-00000000010' || loc)::uuid,
  'e1600000-0000-4000-8000-000000000201',
  'e1600000-0000-4000-8000-000000000301',
  state, start_at, start_at + interval '1 hour',
  'QA service', price, price, 'Synthetic client', decode(repeat(lpad(n::text,2,'0'),32),'hex'), 'qa-r4-' || n
from (values
  (1,1,'completed',date_trunc('day',now()) - interval '3 days' + interval '10 hours',72000),
  (2,2,'completed',date_trunc('day',now()) - interval '2 days' + interval '10 hours',18000),
  (3,1,'confirmed',date_trunc('day',now()) + interval '3 days 10 hours',11000),
  (4,1,'confirmed',date_trunc('day',now()) + interval '3 days 12 hours',10000)
) fixture(n,loc,state,start_at,price);

insert into public.mova_payment_ledger(artist_business_id,appointment_id,category,amount_minor,currency,idempotency_key)
values
  ('e1600000-0000-4000-8000-000000000001','e1600000-0000-4000-8000-000000000401','recorded_artist',72000,'USD','qa-recorded'),
  ('e1600000-0000-4000-8000-000000000001','e1600000-0000-4000-8000-000000000402','collected_salon',18000,'USD','qa-salon');

update public.mova_appointments set status='cancelled' where idempotency_key='qa-r4-4';
create temp view qa_money as
select public.mova_money_month_summary('e1600000-0000-4000-8000-000000000001',date_trunc('month',now())::date)->'totals' as totals;
select is((select totals->>'service_value_minor' from qa_money),'111000','S10-008 booked service value is $1,110, including the already posted canceled service');
select is((select (totals->>'recorded_by_artist_minor')::int + (totals->>'collected_by_salon_minor')::int from qa_money),90000,'S10-008 collections total $900');
select is((select totals->>'estimated_to_artist_minor' from qa_money),'72000','S10-008 artist estimate excludes salon collections and open balances');

select ok(public.mova_location_window_is_open('e1600000-0000-4000-8000-000000000101',date_trunc('day',now())+interval '3 days 14 hours', date_trunc('day',now())+interval '3 days 15 hours'),'S09-005 the alternative is within the studio schedule');
select is((public.mova_booking_reschedule_artist('e1600000-0000-4000-8000-000000000403','e1600000-0000-4000-8000-000000000001',date_trunc('day',now())+interval '3 days 14 hours','r4-reschedule')->>'status'),'confirmed','S09-005 confirmed booking moves to eligible alternative');
select ok((select starts_at=date_trunc('day',now())+interval '3 days 14 hours' and ends_at-starts_at=interval '1 hour' from public.mova_appointments where idempotency_key='qa-r4-3'),'S09-005 the new slot and duration are stored');

create temp table qa_before as select totals from qa_money;
select ok(public.mova_delete_client('e1600000-0000-4000-8000-000000000001','e1600000-0000-4000-8000-000000000301'),'Deleting the synthetic client succeeds');
select is((select totals from qa_money),(select totals from qa_before),'Deletion retains the monthly financial totals');
select * from finish();
rollback;
