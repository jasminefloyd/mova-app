begin;
select plan(5);

insert into auth.users(id, email, email_confirmed_at) values
  ('ad380000-0000-4000-8000-000000000001', 'location-color-owner@example.invalid', now()),
  ('ad380000-0000-4000-8000-000000000002', 'location-color-other@example.invalid', now());

select set_config('request.jwt.claims', '{"sub":"ad380000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select public.mova_claim_artist_profile('Color Studio', 'color-studio-test', '{Braids}', '', 'en-US');
select public.mova_save_location(
  (select artist_business_id from public.mova_artist_memberships limit 1),
  null, 'Studio', 'suite', 'instant', 'mova', 'artist', 'America/New_York', '{}', null, '[]', '{}'
);
select is((select display_color_index from public.mova_locations), 0::smallint, 'New location uses the default color');
update public.mova_locations set display_color_index = 6 where name = 'Studio';
select is((select display_color_index from public.mova_locations), 6::smallint, 'Owner can save the color directly');
select public.mova_save_location(
  (select artist_business_id from public.mova_artist_memberships limit 1),
  (select id from public.mova_locations), 'Renamed Studio', 'suite', 'instant', 'mova', 'artist',
  'America/New_York', '{}', null, '[]', '{}'
);
select is((select display_color_index from public.mova_locations where name = 'Renamed Studio'), 6::smallint,
  'Editing other settings preserves the latest color');
select public.mova_save_location(
  (select artist_business_id from public.mova_artist_memberships limit 1),
  (select id from public.mova_locations), 'Renamed Studio', 'suite', 'instant', 'mova', 'artist',
  'America/New_York', '{}', 2::smallint, '[]', '{}'
);
select is((select display_color_index from public.mova_locations), 2::smallint, 'Explicit colors remain supported');
reset role;

select set_config('request.jwt.claims', '{"sub":"ad380000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select is_empty(
  $$update public.mova_locations set display_color_index = 7 where name = 'Renamed Studio' returning id$$,
  'Another account cannot change the color'
);
reset role;
select * from finish();
rollback;
