begin;
select plan(13);

insert into auth.users (id, email) values
  ('ad133000-0000-4000-8000-000000000001', 'admin133@example.com'),
  ('ad133000-0000-4000-8000-000000000002', 'stylist133@example.com');
select public.mova_grant_platform_admin('ad133000-0000-4000-8000-000000000001', 'Stripe Admin');
insert into public.mova_artist_businesses (id,name,status) values
  ('e2500000-0000-4000-8000-000000000001', 'Rooted Beauty', 'active'),
  ('ad133000-0000-4000-8000-000000000101', 'Another Stylist', 'active');

select is(public.mova_stripe_connect_route('ad133000-0000-4000-8000-000000000101'), 'live', 'new stylists use the live route');
select is(public.mova_stripe_connect_route('e2500000-0000-4000-8000-000000000001'), 'disabled', 'demo has no live fallback');
select ok(not has_table_privilege('authenticated','public.mova_stripe_sandbox_settings','UPDATE'), 'stylists cannot edit the settings table');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"ad133000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$select public.mova_admin_set_stripe_sandbox('e2500000-0000-4000-8000-000000000001',true,'QA checkout')$$,
  '42501','PLATFORM_ADMIN_REQUIRED','a stylist cannot enable sandbox');
select set_config('request.jwt.claims', '{"sub":"ad133000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$select public.mova_admin_set_stripe_sandbox('ad133000-0000-4000-8000-000000000101',true,'QA checkout')$$,
  '42501','STRIPE_SANDBOX_DEMO_ONLY','admin cannot enable sandbox for a different stylist');
select throws_ok($$select public.mova_admin_set_stripe_sandbox('e2500000-0000-4000-8000-000000000001',true,'')$$,
  '22023','REASON_REQUIRED','audit reason is required');
select is(public.mova_admin_set_stripe_sandbox('e2500000-0000-4000-8000-000000000001',true,'QA checkout'),
  '{"eligible":true,"enabled":true}'::jsonb,'admin enables the demo only');
reset role;

select is(public.mova_stripe_connect_route('e2500000-0000-4000-8000-000000000001'), 'test', 'demo uses test');
select is((select reason from public.mova_admin_activity where action='stylist.stripe_sandbox.updated'), 'QA checkout', 'reason is recorded');
select throws_ok($$select public.mova_stripe_store_connection('e2500000-0000-4000-8000-000000000001',true,'acct_livefixture',true,true,true)$$,
  '42501','STRIPE_MODE_UNAVAILABLE','demo cannot store a live account');
select throws_ok($$select public.mova_stripe_store_connection('ad133000-0000-4000-8000-000000000101',false,'acct_testfixture',true,true,true)$$,
  '42501','STRIPE_MODE_UNAVAILABLE','ordinary stylist cannot store a test account');
select lives_ok($$select public.mova_stripe_store_connection('e2500000-0000-4000-8000-000000000001',false,'acct_testfixture',true,true,true)$$,
  'demo can store its sandbox account');
select is((select livemode from public.mova_stripe_connections where artist_business_id='e2500000-0000-4000-8000-000000000001'),
  false,'connection stores test mode');
select * from finish();
rollback;
