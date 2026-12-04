begin;
set local time zone 'UTC';
select plan(11);

insert into auth.users(id,email,email_confirmed_at) values
 ('ad430000-0000-4000-8000-000000000011','search-admin@example.invalid',now()),
 ('ad430000-0000-4000-8000-000000000012','search-owner@example.invalid',now());
select public.mova_grant_platform_admin('ad430000-0000-4000-8000-000000000011','Search Admin');
insert into public.mova_artist_businesses(id,name)
values ('ad430000-0000-4000-8000-000000000001','Search Studio');
insert into public.mova_artist_memberships(artist_business_id,user_id)
values ('ad430000-0000-4000-8000-000000000001','ad430000-0000-4000-8000-000000000012');
insert into public.mova_artist_profiles(artist_business_id,display_name,handle,specialties,is_published,published_at)
values ('ad430000-0000-4000-8000-000000000001','Search Studio','search-studio','{Braids}',true,now());

select set_config('request.jwt.claims','{"sub":"ad430000-0000-4000-8000-000000000012","role":"authenticated","aal":"aal1"}',true);
set local role authenticated;
select is((select search_index_enabled from public.mova_artist_profiles),false,'New profiles are excluded by default');
select lives_ok($$select public.mova_update_artist_profile_with_names('ad430000-0000-4000-8000-000000000001',
 'Search Studio','search-studio','{Braids}','','en-US','Search','Owner',null,
 '{"enabled":true,"title":"Braids at Search Studio","description":"Book braids and natural hair styling."}')$$,'The stylist can edit their search settings');
select is((select search_title from public.mova_artist_profiles),'Braids at Search Studio','The override is persisted');
select throws_ok($$select public.mova_admin_search_discovery('7d')$$,'42501','PLATFORM_ADMIN_REQUIRED','Stylists cannot read platform acquisition data');
reset role;
select is((select handle from public.mova_public_sitemap()),'search-studio','Opted-in profiles appear in the sitemap');

insert into public.mova_locations(id,artist_business_id,name,location_type,booking_mode,calendar_ownership,payment_collector,time_zone)
values ('ad430000-0000-4000-8000-000000000002','ad430000-0000-4000-8000-000000000001','Test salon','commission_salon','request','external','salon','UTC');
insert into public.mova_location_hours(artist_business_id,location_id,weekday,opens_at,closes_at)
select 'ad430000-0000-4000-8000-000000000001','ad430000-0000-4000-8000-000000000002',day,time '09:00',time '17:00' from generate_series(0,6) day;
insert into public.mova_services(id,artist_business_id,name,category,duration_minutes,base_price_minor,status,deposit_type,deposit_value)
values ('ad430000-0000-4000-8000-000000000003','ad430000-0000-4000-8000-000000000001','Braids','Styling',60,8000,'active','none',0);

select public.mova_track_profile_event('search-studio','page_view','google','ad430000-0000-4000-8000-000000000004',true);
update public.mova_profile_traffic_events set occurred_at=now()-interval '1 minute';
insert into public.mova_discovery_visits(id,started_at,landing_path,channel,source,medium,campaign,referrer_host,signups) values
 ('ad430000-0000-4000-8000-000000000005',now()-interval '1 minute','/calculator','organic search','google','','','google.com',1),
 ('ad430000-0000-4000-8000-000000000006',now()-interval '1 minute','/pricing','referral','chatgpt.com','','','chatgpt.com',1),
 ('ad430000-0000-4000-8000-000000000007',now()-interval '1 minute','/features','referral','notchatgpt.com','','','notchatgpt.com',1);

select lives_ok($$select public.mova_stripe_booking_create(
 'ad430000-0000-4000-8000-000000000002',array['ad430000-0000-4000-8000-000000000003'::uuid],
 current_date+3+time '10:00','Synthetic Client','client@example.invalid',null,'en-US',
 'search-discovery-test',decode(repeat('ab',32),'hex'),null,null,null,'{}',null,'ad430000-0000-4000-8000-000000000004'
 )$$,'A booking made after the profile view is created and attributed');
select is((select count(*) from public.mova_profile_booking_attribution),1::bigint,'The appointment has exactly one originating visit');

select set_config('request.jwt.claims','{"sub":"ad430000-0000-4000-8000-000000000011","role":"authenticated","aal":"aal1"}',true);
set local role authenticated;
select is(public.mova_admin_search_discovery('7d') #>> '{profiles,0,completed}','0','A booking request is not a completed visit');
select is(public.mova_admin_search_discovery('7d') #>> '{profiles,0,bookings}','1','The booking appears as an intermediate step');
select is(jsonb_array_length(public.mova_admin_search_discovery('7d')->'search'),2,'Discovery attributes organic search and AI referrals but excludes lookalike hosts');
reset role;
update public.mova_appointments set status='completed' where idempotency_key='search-discovery-test';
set local role authenticated;
select is(public.mova_admin_search_discovery('7d') #>> '{profiles,0,converted}','1','Completing the appointment converts the originating profile visit');
reset role;

select * from finish();
rollback;
