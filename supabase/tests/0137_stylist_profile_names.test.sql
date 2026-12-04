begin;
select plan(21);

insert into auth.users(id, email, email_confirmed_at, raw_user_meta_data) values
  ('ad370000-0000-4000-8000-000000000001', 'name-admin@example.invalid', now(), '{}'),
  ('ad370000-0000-4000-8000-000000000002', 'name-owner@example.invalid', now(), '{"first_name":"Signup","last_name":"Original"}'),
  ('ad370000-0000-4000-8000-000000000003', 'name-other@example.invalid', now(), '{}');
select public.mova_grant_platform_admin('ad370000-0000-4000-8000-000000000001', 'Names Admin');

select set_config('request.jwt.claims', '{"sub":"ad370000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select lives_ok($$select public.mova_claim_artist_profile_with_names(
  'Example Studio', 'example-studio-name-test', '{Braids}', '', 'en-US', ' Zoë ', ' O’Connor ')$$,
  'Onboarding claims the public profile and saves trimmed private names');
select results_eq($$select first_name, last_name from public.mova_account_names$$,
  $$values ('Zoë'::text, 'O’Connor'::text)$$, 'Signup names are replaced without copying them into the public profile');
select lives_ok($$select public.mova_update_artist_profile_with_names(
  (select artist_business_id from public.mova_artist_memberships limit 1),
  'Example Studio', 'example-studio-name-test', '{Braids}', '', 'en-US', 'Zoë', 'Díaz',
  '{"phone":"2125550100","email":"studio@example.invalid","social":{}}')$$, 'Settings updates the private name and profile together');
select throws_ok($$select public.mova_update_artist_profile_with_names(
  (select artist_business_id from public.mova_artist_memberships limit 1),
  'Do not save', 'example-studio-name-test', '{Braids}', '', 'en-US', 'Changed', 'Name',
  '{"phone":"2125550100","email":"invalid","social":{}}')$$,
  '22023', 'CONTACT_EMAIL_INVALID', 'Invalid public contact details roll back the edit');
select is((select display_name from public.mova_artist_profiles), 'Example Studio', 'Private names and failed changes never replace the public name');
select is((select first_name || ' ' || last_name from public.mova_account_names), 'Zoë Díaz', 'A failed edit leaves both saved names unchanged');
select lives_ok($$select public.mova_update_artist_profile_with_names(
  (select artist_business_id from public.mova_artist_memberships limit 1),
  'Example Studio', 'example-studio-name-test', '{Braids}', '', 'en-US', 'Zoë', 'Díaz',
  '{"phone":"2125550100","email":"studio@example.invalid","social":{},"reply_to_email":" Bookings@Example.invalid "}')$$,
  'Profile saves the private Reply-To address');
select results_eq($$select contact_email, reply_to_email from public.mova_artist_profiles$$,
  $$values ('studio@example.invalid'::text, 'bookings@example.invalid'::text)$$, 'Public email and Reply-To are separate');
select throws_ok($$select public.mova_update_artist_profile_with_names(
  (select artist_business_id from public.mova_artist_memberships limit 1),
  'Invalid change', 'example-studio-name-test', '{Braids}', '', 'en-US', 'Zoë', 'Díaz',
  '{"phone":"2125550100","email":"studio@example.invalid","social":{},"reply_to_email":"invalid"}')$$,
  '22023', 'INVALID_EMAIL', 'An invalid Reply-To rolls back the save');
select is((select display_name from public.mova_artist_profiles), 'Example Studio', 'Failed Reply-To validation preserves other fields');
select lives_ok($$select public.mova_update_artist_profile_with_names(
  (select artist_business_id from public.mova_artist_memberships limit 1),
  'Example Studio', 'example-studio-name-test', '{Braids}', '', 'en-US', 'Zoë', 'Díaz',
  '{"phone":"2125550100","email":"studio@example.invalid","social":{},"reply_to_email":""}')$$,
  'Clearing Reply-To restores the existing sign-up email fallback');
select lives_ok($$select public.mova_update_artist_profile_with_names(
  (select artist_business_id from public.mova_artist_memberships limit 1),
  'Example Studio', 'example-studio-name-test', '{Braids}', '', 'en-US', 'Zoë', 'Díaz',
  '{"phone":"2125550100","email":"studio@example.invalid","social":{},"marketing_postal_address":" PO Box 100, Atlanta, GA 30301 "}')$$,
  'Profile saves the campaign mailing address with the other fields');
select is((select marketing_postal_address from public.mova_artist_profiles), 'PO Box 100, Atlanta, GA 30301',
  'The address is trimmed and kept in the private profile column');
select throws_ok($$select public.mova_set_marketing_postal_address(
  (select artist_business_id from public.mova_artist_memberships limit 1), repeat('a',501))$$, '22023',
  'MARKETING_POSTAL_ADDRESS_INVALID', 'Overlong addresses are rejected');
select set_config('mova_test.artist_business_id', (select artist_business_id::text from public.mova_artist_memberships limit 1), true);
reset role;

-- Add a published no-bookings fixture to the report without invoking send jobs.
update public.mova_artist_profiles set is_published = true, published_at = now() where handle = 'example-studio-name-test';
select set_config('request.jwt.claims', '{"sub":"ad370000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(marketing_postal_address) from public.mova_artist_profiles), 0::bigint,
  'Another account cannot read the marketing mailing address');
select throws_ok($$select public.mova_set_marketing_postal_address(
  current_setting('mova_test.artist_business_id')::uuid, 'Another address')$$,
  '42501', 'ARTIST_ACCESS_DENIED', 'Another account cannot edit the marketing address');
select is((select count(*) from public.mova_account_names), 0::bigint, 'Another account cannot read the stylist name');
select throws_ok($$select public.mova_admin_stylists('all', 'Zoë Díaz')$$,
  '42501', 'PLATFORM_ADMIN_REQUIRED', 'Private name search requires an admin');
reset role;

select set_config('request.jwt.claims', '{"sub":"ad370000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(public.mova_admin_stylists('all', 'Zoë Díaz') #>> '{stylists,0,first_name}', 'Zoë', 'The Admin list searches and returns the private first name');
select is(public.mova_admin_stylist_detail((public.mova_admin_stylists('all', 'Zoë Díaz') #>> '{stylists,0,id}')::uuid) ->> 'last_name',
  'Díaz', 'Admin detail shows the saved private last name');
select is(public.mova_admin_overview_for_period('7d') #>> '{needs_nudge,items,0,last_name}',
  'Díaz', 'Admin Overview report includes the private account name with the public display name');
reset role;
select * from finish();
rollback;
