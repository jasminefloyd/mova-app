begin;
select plan(7);

insert into public.mova_artist_businesses(id,name,status) values
  ('e1320000-0000-4000-8000-000000000001','Activity studio','active'),
  ('e1320000-0000-4000-8000-000000000002','Other studio','active');

insert into public.mova_locations(id,artist_business_id,name,location_type,booking_mode,calendar_ownership,payment_collector,time_zone)
select replace(id::text,'00000000000','00000000010')::uuid,id,'Studio','suite','instant','mova','artist','America/New_York'
from public.mova_artist_businesses where id::text like 'e1320000-%';

insert into public.mova_services(id,artist_business_id,name,category,duration_minutes,base_price_minor,status)
select replace(id::text,'00000000000','00000000020')::uuid,id,'Silk press','Styling',60,5000,'active'
from public.mova_artist_businesses where id::text like 'e1320000-%';

insert into public.mova_appointments(id,artist_business_id,location_id,service_id,source,status,starts_at,ends_at,service_name_snapshot,service_price_minor,
  deposit_due_minor,balance_due_minor,client_name,client_email,manage_token_hash,idempotency_key)
select replace(id::text,'00000000000','00000000030')::uuid,id,
  replace(id::text,'00000000000','00000000010')::uuid,replace(id::text,'00000000000','00000000020')::uuid,
  'showcase','confirmed','2026-10-31T16:00:00Z','2026-10-31T17:00:00Z','Silk press',5000,0,5000,name,
  'qa@example.invalid',decode(md5(id::text)||md5(id::text),'hex'),'activity-fixture'
from public.mova_artist_businesses where id::text like 'e1320000-%';

insert into public.mova_payment_ledger(artist_business_id,appointment_id,category,amount_minor,currency,idempotency_key,created_at)
select a.artist_business_id,a.id,'recorded_artist',g,'USD','activity-receipt-'||g,
  case when g=24 then '2026-11-02T05:00:00Z'::timestamptz when g=25 then '2026-10-31T03:59:59Z'::timestamptz
       when g=23 then '2026-10-31T04:00:00Z'::timestamptz else '2026-11-02T04:59:59Z'::timestamptz end
from public.mova_appointments a cross join generate_series(1,25) g
where a.id::text like 'e1320000-%';

create temp table money_activity_test as
select public.mova_money_activity('e1320000-0000-4000-8000-000000000001','2026-10-31','2026-11-01') as first;
alter table money_activity_test add column second jsonb;
update money_activity_test set second=public.mova_money_activity(
  'e1320000-0000-4000-8000-000000000001','2026-10-31','2026-11-01',
  (first#>>'{next_cursor,created_at}')::timestamptz,(first#>>'{next_cursor,id}')::uuid
);

select is((select jsonb_array_length(first->'activity') from money_activity_test),20,'first page is full');
select is((select jsonb_array_length(second->'activity') from money_activity_test),3,'cursor retrieves remaining receipts with duplicate timestamps');
select is((select second->'next_cursor' from money_activity_test),'null'::jsonb,'last page has no cursor');
select is((select count(distinct item->>'id') from money_activity_test,jsonb_array_elements((first->'activity')||(second->'activity')) item),23::bigint,'pages contain no duplicate receipts');
select is((select max(item->>'activity_date') from money_activity_test,jsonb_array_elements(first->'activity') item),'2026-11-01','end is inclusive in the appointment location time zone');
select is((select min(item->>'activity_date') from money_activity_test,jsonb_array_elements(second->'activity') item),'2026-10-31','start is inclusive in the appointment location time zone');
select ok(not has_function_privilege('authenticated','public.mova_money_activity(uuid,date,date,timestamptz,uuid)','EXECUTE'),'the activity RPC requires the service role');

select * from finish();
rollback;
