begin;
set local time zone 'UTC';
select plan(15);
insert into auth.users(id,email,email_confirmed_at) values
 ('a1490000-0000-4000-8000-000000000011','marketing-owner@example.invalid',now());
insert into public.mova_artist_businesses(id,name) values
 ('a1490000-0000-4000-8000-000000000001','Marketing Studio'),
 ('a1490000-0000-4000-8000-000000000012','Other Studio');
insert into public.mova_artist_memberships(artist_business_id,user_id)
values ('a1490000-0000-4000-8000-000000000001','a1490000-0000-4000-8000-000000000011');
insert into public.mova_artist_profiles(artist_business_id,display_name,handle,specialties,is_published,published_at)
values ('a1490000-0000-4000-8000-000000000001','Marketing Studio','marketing-studio','{Braids}',true,now());
insert into public.mova_locations(id,artist_business_id,name,location_type,booking_mode,calendar_ownership,payment_collector,time_zone)
values ('a1490000-0000-4000-8000-000000000002','a1490000-0000-4000-8000-000000000001','Test salon','commission_salon','request','external','salon','UTC');
insert into public.mova_location_hours(artist_business_id,location_id,weekday,opens_at,closes_at)
select 'a1490000-0000-4000-8000-000000000001','a1490000-0000-4000-8000-000000000002',day,time '09:00',time '17:00' from generate_series(0,6) day;
insert into public.mova_services(id,artist_business_id,name,category,duration_minutes,base_price_minor,status,deposit_type,deposit_value)
values ('a1490000-0000-4000-8000-000000000003','a1490000-0000-4000-8000-000000000001','Braids','Styling',60,8000,'active','none',0);
select public.mova_stripe_booking_create(
 'a1490000-0000-4000-8000-000000000002',array['a1490000-0000-4000-8000-000000000003'::uuid],
 current_date+3+time '10:00','Synthetic Client','client@example.invalid',null,'en-US',
 'marketing-fixture',decode(repeat('ab',32),'hex'),null,null,null,'{}',null);
insert into public.mova_client_consents(artist_business_id,client_id,purpose,channel,granted,locale,changed_at)
select artist_business_id,id,'offers','email',true,'en-US',now()-interval '1 minute' from public.mova_clients where email_normalized='client@example.invalid';
create temp table fixture as
select null::uuid as campaign_id, null::uuid as channel_id, id as client_id, (current_date+1+time '12:00')::timestamptz as send_at
from public.mova_clients where email_normalized='client@example.invalid';
update fixture set campaign_id = (public.mova_marketing_save_draft(
 'a1490000-0000-4000-8000-000000000001','a1490000-0000-4000-8000-000000000011',null,
 'Hair care','offer','{"segment":"consented_clients"}','[{"channel":"email","provider":"resend","content":{"subject":"Care","text":"Hello"}}]')->>'id')::uuid;
update fixture f set channel_id = (select id from public.mova_marketing_campaign_channels where campaign_id=f.campaign_id);

select ok(not has_function_privilege('authenticated','public.mova_marketing_email_queue(uuid,uuid,uuid,timestamptz,uuid[],timestamptz)','execute'),'only the service role can queue a campaign');
select is(public.mova_marketing_email_gate('a1490000-0000-4000-8000-000000000001',client_id,'offer',send_at),true,'explicit email offer consent permits delivery during the sending window') from fixture;
select is(public.mova_marketing_email_gate('a1490000-0000-4000-8000-000000000001',client_id,'rebook',send_at),false,'offer consent does not authorize rebooking email') from fixture;
select is(public.mova_marketing_email_gate('a1490000-0000-4000-8000-000000000001',client_id,'offer',send_at + interval '10 hours'),false,'quiet hours are enforced') from fixture;
select throws_ok($$select public.mova_marketing_email_queue('a1490000-0000-4000-8000-000000000012',campaign_id,channel_id,now(),array[client_id],send_at) from fixture$$,'P0001','CAMPAIGN_NOT_FOUND','cross-tenant scheduling is blocked');
select throws_ok($$select public.mova_marketing_email_queue('a1490000-0000-4000-8000-000000000001',campaign_id,channel_id,now()-interval '1 second',array[client_id],send_at) from fixture$$,'P0001','CAMPAIGN_CHANGED_OR_UNSUPPORTED','a stale draft revision cannot be sent');
select is(public.mova_marketing_email_queue('a1490000-0000-4000-8000-000000000001',campaign_id,channel_id,
 (select updated_at from public.mova_marketing_campaigns where id=campaign_id),array[client_id,client_id],send_at),1,'queue one opted-in recipient and deduplicate input') from fixture;
select is(public.mova_marketing_email_queue('a1490000-0000-4000-8000-000000000001',campaign_id,channel_id,
 (select updated_at from public.mova_marketing_campaigns where id=campaign_id),array[client_id],send_at),1,'queue retry returns the existing delivery count') from fixture;
select is((select count(*) from public.mova_background_jobs where job_type='marketing_email'),1::bigint,'one durable worker job is scheduled');
select is(public.mova_marketing_email_start(id),false,'scheduled email cannot start early') from public.mova_marketing_deliveries;
select is((select status from public.mova_marketing_campaigns),'scheduled','campaign remains scheduled pending worker');
insert into public.mova_email_unsubscribe_tokens(token_hash,artist_business_id,client_id,address_hash,purpose)
select repeat('a',64),'a1490000-0000-4000-8000-000000000001',client_id,
 encode(sha256(convert_to('client@example.invalid','UTF8')),'hex'),'marketing' from fixture;
select is(public.mova_email_unsubscribe(repeat('a',64))->>'purpose','marketing','marketing links use the marketing opt-out');
select is(public.mova_marketing_email_gate('a1490000-0000-4000-8000-000000000001',client_id,'offer',send_at),false,'unsubscribing blocks even an already queued campaign') from fixture;
select is(public.mova_marketing_cancel_draft('a1490000-0000-4000-8000-000000000001',campaign_id)->>'status','cancelled','cancellation reaches the campaign') from fixture;
select is((select status from public.mova_marketing_deliveries),'cancelled','cancellation reaches the pending recipient');
select * from finish();
rollback;
