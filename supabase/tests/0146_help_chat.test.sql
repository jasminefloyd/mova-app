begin;
set local time zone 'UTC';
select plan(14);

insert into auth.users(id,email,email_confirmed_at) values
 ('ad460000-0000-4000-8000-000000000011','help2-admin@example.invalid',now()),
 ('ad460000-0000-4000-8000-000000000012','help2-owner@example.invalid',now());
select public.mova_grant_platform_admin('ad460000-0000-4000-8000-000000000011','Help Admin');
insert into public.mova_artist_businesses(id,name) values ('ad460000-0000-4000-8000-000000000001','Chat Studio');
insert into public.mova_artist_memberships(artist_business_id,user_id) values ('ad460000-0000-4000-8000-000000000001','ad460000-0000-4000-8000-000000000012');
insert into public.mova_locations(id,artist_business_id,name,location_type,booking_mode,calendar_ownership,payment_collector,time_zone)
values ('ad460000-0000-4000-8000-000000000002','ad460000-0000-4000-8000-000000000001','Luxe Salon','commission_salon','request','external','salon','UTC');

select is((select enabled from public.mova_platform_switches where key='mova_help'),false,'Mova Help answers start switched off');

-- The function writes with the service role.
set local role service_role;
insert into public.mova_help_conversations(id,artist_business_id,user_id,screen) values
 ('ad460000-0000-4000-8000-000000000003','ad460000-0000-4000-8000-000000000001','ad460000-0000-4000-8000-000000000012','locations');
insert into public.mova_help_messages(conversation_id,role,body) values ('ad460000-0000-4000-8000-000000000003','stylist','How do I make the salon confirm bookings?');
insert into public.mova_help_messages(conversation_id,role,body,status,source_slugs,cost_micros,latency_ms) values
 ('ad460000-0000-4000-8000-000000000003','assistant','Set Luxe Salon to Request.','answered','{instant-vs-request}',1200,900),
 ('ad460000-0000-4000-8000-000000000003','assistant','I am not sure.','unsure','{}',800,700);
select throws_ok($$insert into public.mova_help_messages(conversation_id,role,body,status) values ('ad460000-0000-4000-8000-000000000003','stylist','x','answered')$$,'23514',null,'Only answers carry a status');
select is(public.mova_help_month_spend_micros(),2000::bigint,'Spend this month adds up the answers');
select is(public.mova_help_account_context('ad460000-0000-4000-8000-000000000001') #>> '{locations,0,booking_mode}','request','The account snapshot includes each location''s rules');
select is(public.mova_help_account_context('ad460000-0000-4000-8000-000000000001') ->> 'plan','free','No plan row means Free');
select ok(public.mova_help_account_context('ad460000-0000-4000-8000-000000000001')::text !~ 'example.invalid','The snapshot has no contact details');
reset role;

-- Stylists can't read the tables or the snapshot.
select set_config('request.jwt.claims','{"sub":"ad460000-0000-4000-8000-000000000012","role":"authenticated","aal":"aal1"}',true);
set local role authenticated;
select throws_ok($$select * from public.mova_help_messages$$,'42501',null,'Stylists cannot read help messages directly');
select throws_ok($$select public.mova_help_account_context('ad460000-0000-4000-8000-000000000001')$$,'42501',null,'Stylists cannot call the snapshot');
select lives_ok($$select public.mova_help_ui_event('ad460000-0000-4000-8000-000000000001','walkthrough_start','request-to-book','locations')$$,'Walkthrough starts are recorded');
select throws_ok($$select public.mova_help_ui_event('ad460000-0000-4000-8000-000000000001','question','x',null)$$,'22023','KIND_INVALID','Only UI kinds go through this call');
select throws_ok($$select public.mova_admin_help_usage(30)$$,'42501','PLATFORM_ADMIN_REQUIRED','Stylists cannot read usage');

-- Admin dashboard.
select set_config('request.jwt.claims','{"sub":"ad460000-0000-4000-8000-000000000011","role":"authenticated","aal":"aal2"}',true);
select is((public.mova_admin_help_usage(30) #>> '{totals,questions}')::int,1,'Usage counts questions');
select is(public.mova_admin_help_usage(30) #>> '{gaps,0,text}','how do i make the salon confirm bookings?','Unsure answers show up as gaps to write about');
select lives_ok($$select public.mova_admin_set_platform_switch('mova_help', true, 'Turn on Mova Help for the pilot')$$,'An admin can turn Mova Help on');
reset role;

select * from finish();
rollback;
