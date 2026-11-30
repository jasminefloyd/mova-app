begin;
select plan(8);

select ok(not has_column_privilege('authenticated', 'public.mova_google_connections', 'calendar_refresh_token_encrypted', 'SELECT'),
  'a stylist cannot read encrypted Calendar credentials');
select ok(not has_function_privilege('authenticated', 'public.mova_save_google_grant(uuid,text,bytea,text,text,text)', 'EXECUTE'),
  'a stylist cannot save a token directly');
select ok(has_function_privilege('service_role', 'public.mova_save_google_grant(uuid,text,bytea,text,text,text)', 'EXECUTE'),
  'the callback can save Google credentials');

insert into public.mova_artist_businesses (id, name, status)
values ('f6a00000-0000-4000-8000-000000000134', 'Calendar OAuth test', 'active'),
       ('f6a00000-0000-4000-8000-000000000135', 'New calendar test', 'active');
insert into public.mova_google_connections (artist_business_id, refresh_token_encrypted, granted_scopes, calendar_id, calendar_enabled)
values ('f6a00000-0000-4000-8000-000000000134', '\x01',
  array['https://www.googleapis.com/auth/calendar.events','https://www.googleapis.com/auth/calendar.calendarlist.readonly'], 'work', true);

select public.mova_save_google_grant('f6a00000-0000-4000-8000-000000000134', 'business', '\x02',
  'https://www.googleapis.com/auth/business.manage', null, null);
select ok((select calendar_refresh_token_encrypted = '\x01'::bytea and calendar_id = 'work' and calendar_enabled
    and 'https://www.googleapis.com/auth/calendar.events' = any(calendar_granted_scopes)
    and refresh_token_encrypted = '\x02'::bytea and business_profile_enabled
  from public.mova_google_connections where artist_business_id = 'f6a00000-0000-4000-8000-000000000134'),
  'Business Profile consent preserves the legacy Calendar grant');

select public.mova_save_google_grant('f6a00000-0000-4000-8000-000000000134', 'calendar', '\x03',
  'https://www.googleapis.com/auth/calendar.app.created', 'mova-calendar', null);
select ok((select calendar_refresh_token_encrypted = '\x03'::bytea and calendar_id = 'mova-calendar'
    and calendar_granted_scopes = array['https://www.googleapis.com/auth/calendar.app.created']
    and refresh_token_encrypted = '\x02'::bytea and business_profile_enabled
  from public.mova_google_connections where artist_business_id = 'f6a00000-0000-4000-8000-000000000134'),
  'switching to Mova Appointments preserves the Business Profile grant');

select public.mova_save_google_grant('f6a00000-0000-4000-8000-000000000134', 'business', '\x04',
  'https://www.googleapis.com/auth/business.manage', null, null);
select ok((select calendar_refresh_token_encrypted = '\x03'::bytea and calendar_id = 'mova-calendar' and refresh_token_encrypted = '\x04'::bytea
  from public.mova_google_connections where artist_business_id = 'f6a00000-0000-4000-8000-000000000134'),
  'renewing a Business Profile grant preserves the dedicated Calendar grant');

select public.mova_save_google_grant('f6a00000-0000-4000-8000-000000000135', 'calendar', '\x05',
  'https://www.googleapis.com/auth/calendar.app.created', 'new-mova-calendar', null);
select ok((select c.calendar_enabled and s.google_enabled and c.calendar_id = 'new-mova-calendar'
    and c.granted_scopes = '{}'::text[] and c.refresh_token_encrypted = '\x'::bytea and not c.business_profile_enabled
  from public.mova_google_connections c join public.mova_calendar_sync_settings s using (artist_business_id)
  where artist_business_id = 'f6a00000-0000-4000-8000-000000000135'),
  'a fresh Calendar grant starts calendar sync without granting Business Profile access');

select throws_ok($$select public.mova_save_google_grant('f6a00000-0000-4000-8000-000000000135', 'calendar', '\x05',
  'https://www.googleapis.com/auth/calendar.events', 'primary', null)$$, 'P0001', 'Invalid Google OAuth purpose or scope',
  'new Calendar grants require the dedicated scope');

select * from finish();
rollback;
