begin;
select plan(17);

insert into auth.users(id,aud,role,email)
values ('e1520000-0000-4000-8000-000000000001','authenticated','authenticated','stylist@example.invalid');
insert into public.mova_artist_businesses(id,name,status) values
  ('e1520000-0000-4000-8000-000000000101','Independent QA studio','active'),
  ('e1520000-0000-4000-8000-000000000102','Other QA studio','active');
insert into public.mova_artist_memberships(artist_business_id,user_id,role,status)
values ('e1520000-0000-4000-8000-000000000101','e1520000-0000-4000-8000-000000000001','owner','active');
insert into public.mova_locations(id,artist_business_id,name,location_type,booking_mode,calendar_ownership,payment_collector,time_zone) values
  ('e1520000-0000-4000-8000-000000000201','e1520000-0000-4000-8000-000000000101','Main studio','suite','instant','mova','artist','America/New_York'),
  ('e1520000-0000-4000-8000-000000000202','e1520000-0000-4000-8000-000000000101','Second location','suite','instant','mova','artist','America/New_York'),
  ('e1520000-0000-4000-8000-000000000203','e1520000-0000-4000-8000-000000000102','Other studio','suite','instant','mova','artist','America/New_York');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"e1520000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select set_config('mova.test_service',
  '{"name":"QA service","category":"Styling","description":"Synthetic service","duration_minutes":60,"buffer_minutes":10,"base_price_minor":8500,"status":"active","deposit_type":"none","deposit_value":0}',true);
select set_config('mova.test_location','[{"location_id":"e1520000-0000-4000-8000-000000000201","price_minor_override":8200,"duration_minutes_override":55}]',true);
select is(public.mova_save_service(
  'e1520000-0000-4000-8000-000000000101','e1520000-0000-4000-8000-000000000301',true,
  current_setting('mova.test_service')::jsonb,current_setting('mova.test_location')::jsonb
),'e1520000-0000-4000-8000-000000000301'::uuid,'MV-001 stylist saves service and overrides');
select lives_ok($$select public.mova_save_service(
  'e1520000-0000-4000-8000-000000000101','e1520000-0000-4000-8000-000000000301',true,
  current_setting('mova.test_service')::jsonb,current_setting('mova.test_location')::jsonb
)$$,'MV-001 retry uses the same service ID');
select throws_ok($$select public.mova_save_service(
  'e1520000-0000-4000-8000-000000000101','e1520000-0000-4000-8000-000000000302',true,
  current_setting('mova.test_service')::jsonb,
  '[{"location_id":"e1520000-0000-4000-8000-000000000201","duration_minutes_override":0}]'
)$$,'23514',null,'MV-001 invalid location override rolls the service insert back');
select throws_ok($$select public.mova_save_service(
  'e1520000-0000-4000-8000-000000000101','e1520000-0000-4000-8000-000000000302',true,
  current_setting('mova.test_service')::jsonb,
  '[{"location_id":"e1520000-0000-4000-8000-000000000203"}]'
)$$,'23514','SERVICE_LOCATIONS_INVALID','MV-001 rejects another tenant location');
select is((select count(*)::int from public.mova_services),1,'MV-001 failed save and retry leave one service');
select is((select duration_minutes_override from public.mova_service_locations),55,'MV-001 location overrides persist');
select public.mova_save_service(
  'e1520000-0000-4000-8000-000000000101','e1520000-0000-4000-8000-000000000303',true,
  current_setting('mova.test_service')::jsonb || '{"name":"QA paused","status":"inactive"}',
  current_setting('mova.test_location')::jsonb
);
select is((select status from public.mova_services where id='e1520000-0000-4000-8000-000000000303'),
  'inactive','MV-001 paused service persists as inactive');
select ok(not has_function_privilege(current_user,'public.mova_delete_client(uuid,uuid)','execute'),
  'MV-002 stylist cannot bypass the authenticated function');
reset role;

select ok(public.mova_service_available_at_location('e1520000-0000-4000-8000-000000000301','e1520000-0000-4000-8000-000000000201')
  and not public.mova_service_available_at_location('e1520000-0000-4000-8000-000000000301','e1520000-0000-4000-8000-000000000202'),
  'MV-001 only the selected location offers the service');

insert into public.mova_clients(id,artist_business_id,display_name) values
  ('e1520000-0000-4000-8000-000000000401','e1520000-0000-4000-8000-000000000101','Synthetic QA client');
insert into public.mova_appointments(id,artist_business_id,location_id,service_id,client_id,status,starts_at,ends_at,
  service_name_snapshot,service_price_minor,balance_due_minor,client_name,manage_token_hash,idempotency_key)
values ('e1520000-0000-4000-8000-000000000501','e1520000-0000-4000-8000-000000000101',
  'e1520000-0000-4000-8000-000000000201','e1520000-0000-4000-8000-000000000301',
  'e1520000-0000-4000-8000-000000000401','completed',now()-interval '2 days',now()-interval '2 days'+'1 hour'::interval,
  'QA service',8500,8500,'Synthetic QA client',decode(repeat('15',32),'hex'),'qa-0152-appointment');
insert into public.mova_visit_notes(id,artist_business_id,client_id,appointment_id)
values ('e1520000-0000-4000-8000-000000000601','e1520000-0000-4000-8000-000000000101',
  'e1520000-0000-4000-8000-000000000401','e1520000-0000-4000-8000-000000000501');
insert into public.mova_visit_note_media(artist_business_id,client_id,visit_note_id,kind,storage_path,content_type)
values ('e1520000-0000-4000-8000-000000000101','e1520000-0000-4000-8000-000000000401',
  'e1520000-0000-4000-8000-000000000601','before','synthetic-qa-photo.jpg','image/jpeg');

insert into public.mova_payment_method_settings(artist_business_id,deposits_enabled,pay_links_enabled)
values ('e1520000-0000-4000-8000-000000000101',false,false);
set local role service_role;
select is((select other_enabled from public.mova_save_recorded_payment_settings(
  'e1520000-0000-4000-8000-000000000101','e1520000-0000-4000-8000-000000000001',true,false
)),false,'MV-003 the write confirms Other is off');
select ok((select cash_enabled and not other_enabled and not deposits_enabled and not pay_links_enabled
  from public.mova_payment_method_settings where artist_business_id='e1520000-0000-4000-8000-000000000101'),
  'MV-003 fresh read persists false and preserves card settings');
select throws_ok($$select public.mova_payment_record_manual(
  'e1520000-0000-4000-8000-000000000101','e1520000-0000-4000-8000-000000000501',
  'other',8500,'artist','Check',null,'qa-0152-manual-payment','e1520000-0000-4000-8000-000000000001'
)$$,'22023','PAYMENT_METHOD_DISABLED','MV-003 checkout backend rejects disabled Other');
select is((select other_enabled from public.mova_save_recorded_payment_settings(
  'e1520000-0000-4000-8000-000000000101','e1520000-0000-4000-8000-000000000001',true,true
)),true,'MV-003 Other can be re-enabled');
select is(public.mova_delete_client('e1520000-0000-4000-8000-000000000102','e1520000-0000-4000-8000-000000000401'),false,
  'MV-002 another business cannot delete this client');
select is(public.mova_delete_client('e1520000-0000-4000-8000-000000000101','e1520000-0000-4000-8000-000000000401'),true,
  'MV-002 deletion commits with a completed appointment');
reset role;
select ok(not exists(select 1 from public.mova_clients where id='e1520000-0000-4000-8000-000000000401')
  and not exists(select 1 from public.mova_visit_note_media where client_id='e1520000-0000-4000-8000-000000000401')
  and exists(select 1 from public.mova_background_jobs where job_type='client_media_delete' and payload->>'path'='synthetic-qa-photo.jpg'),
  'MV-002 the client and photo record disappear and private storage cleanup is queued');
select ok((select client_id is null and status='completed' and service_price_minor=8500
  from public.mova_appointments where idempotency_key='qa-0152-appointment'),
  'MV-002 preserves the completed visit and service value');
select * from finish();
rollback;
