begin;
select plan(9);

insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
 ('ad390000-0000-4000-8000-000000000001','launch-admin@example.invalid',now(),'{}'),
 ('ad390000-0000-4000-8000-000000000002','launch-demo@example.invalid',now()-interval '1 hour','{}'),
 ('ad390000-0000-4000-8000-000000000003','launch-live@example.invalid',now()-interval '1 hour','{}'),
 ('ad390000-0000-4000-8000-000000000004','launch-older@example.invalid',now()-interval '3 days','{"first_name":"Older","last_name":"Signup"}'),
 ('ad390000-0000-4000-8000-000000000005','launch-shared@example.invalid',now()-interval '1 hour','{"first_name":"Shared","last_name":"Signup"}'),
 ('ad390000-0000-4000-8000-000000000006','launch-onboard@example.invalid',now()-interval '1 hour',
   '{"first_name":"Mova","last_name":"Signup","mova_discovery_visit":"ad390000-0000-4000-8000-000000000100"}');

select public.mova_grant_platform_admin('ad390000-0000-4000-8000-000000000001','Launch Admin');
insert into public.mova_artist_businesses(id,name,created_at) values
 ('ad390000-0000-4000-8000-000000000102','Demo Studio',now()-interval '2 hours'),
 ('ad390000-0000-4000-8000-000000000103','Live Studio',now()-interval '2 hours');
insert into public.mova_artist_memberships(artist_business_id,user_id) values
 ('ad390000-0000-4000-8000-000000000102','ad390000-0000-4000-8000-000000000002'),
 ('ad390000-0000-4000-8000-000000000103','ad390000-0000-4000-8000-000000000003');
insert into public.mova_artist_profiles(artist_business_id,display_name,handle,specialties,is_published,published_at) values
 ('ad390000-0000-4000-8000-000000000102','Demo Studio','launch-demo-studio','{Braids}',true,now()),
 ('ad390000-0000-4000-8000-000000000103','Live Studio','launch-live-studio','{Braids}',true,now());

insert into public.mova_billing_events(stripe_event_id,type,livemode,received_at,processed_at) values
 ('evt_launch_old','invoice.payment_failed',true,now()-interval '2 days',now()),
 ('evt_launch_new','invoice.payment_failed',true,now()-interval '1 hour',now());

insert into public.mova_launch_analytics_baseline(started_at,excluded_business_id)
values(now()-interval '1 day','ad390000-0000-4000-8000-000000000102');

select set_config('request.jwt.claims','{"sub":"ad390000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}',true);
set local role authenticated;
select is(public.mova_admin_overview_for_period('7d') #>> '{current,new_signups}', '1', 'Overview counts live signups only');
select is(public.mova_admin_overview_for_period('7d') #>> '{prior,new_signups}', '0', 'Previous period excludes prelaunch signups');
select is(public.mova_admin_overview_for_period('7d') #>> '{language,en_us}', '1', 'Demo language is excluded');
select is(jsonb_array_length(public.mova_admin_overview_for_period('7d') #> '{needs_nudge,items}'), 1, 'Demo does not appear in action suggestions');
select is(public.mova_admin_activation() #>> '{0,verified}', '2', 'Mova onboarding and owner count but shared and demo logins do not');
select is(public.mova_admin_activation() #>> '{0,published}', '1', 'Only the live publication counts');
select is(public.mova_admin_subscription_summary_for_period('7d') #>> '{plans,free}', '1', 'Demo plan does not contribute to totals');
select is(public.mova_admin_subscription_summary_for_period('7d') #>> '{billing_events,payment_failures}', '1', 'The postlaunch billing event counts');
reset role;
select is((select count(*) from public.mova_billing_events), 2::bigint, 'Historical billing events remain available for webhook deduplication');
select * from finish();
rollback;
