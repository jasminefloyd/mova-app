-- Store independent Calendar grants while preserving existing Google connections.
alter table public.mova_google_oauth_states
  add column purpose text not null default 'legacy' check (purpose in ('legacy', 'calendar', 'business'));

alter table public.mova_google_connections
  add column calendar_refresh_token_encrypted bytea,
  add column calendar_granted_scopes text[] not null default '{}';

create function public.mova_save_google_grant(
  p_business_id uuid, p_purpose text, p_token bytea, p_scope text, p_calendar_id text, p_email text
) returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_token is null or octet_length(p_token) = 0 then
    raise exception 'Missing Google credentials';
  end if;

  if p_purpose = 'calendar' and p_scope = 'https://www.googleapis.com/auth/calendar.app.created' then
    insert into public.mova_google_connections (
      artist_business_id, refresh_token_encrypted, calendar_refresh_token_encrypted,
      calendar_granted_scopes, calendar_id, calendar_enabled, google_account_email
    ) values (p_business_id, '\x'::bytea, p_token, array[p_scope], p_calendar_id, true, p_email)
    on conflict (artist_business_id) do update set
      calendar_refresh_token_encrypted = excluded.calendar_refresh_token_encrypted,
      calendar_granted_scopes = excluded.calendar_granted_scopes,
      calendar_id = excluded.calendar_id,
      calendar_enabled = true,
      status = 'active',
      connected_at = now();

    insert into public.mova_calendar_sync_settings (artist_business_id, google_enabled)
      values (p_business_id, true)
      on conflict (artist_business_id) do update set google_enabled = true;
  elsif p_purpose = 'business' and p_scope = 'https://www.googleapis.com/auth/business.manage' then
    insert into public.mova_google_connections as existing (
      artist_business_id, refresh_token_encrypted, granted_scopes, business_profile_enabled, google_account_email
    ) values (p_business_id, p_token, array[p_scope], true, p_email)
    on conflict (artist_business_id) do update set
      -- Keep a previously shared Calendar token when Business Profile gets its own grant.
      calendar_refresh_token_encrypted = case
        when existing.calendar_refresh_token_encrypted is null
          and existing.refresh_token_encrypted <> '\x'::bytea
          and 'https://www.googleapis.com/auth/calendar.events' = any(existing.granted_scopes)
          then existing.refresh_token_encrypted
        else existing.calendar_refresh_token_encrypted
      end,
      calendar_granted_scopes = case
        when existing.calendar_refresh_token_encrypted is null
          and existing.refresh_token_encrypted <> '\x'::bytea
          and 'https://www.googleapis.com/auth/calendar.events' = any(existing.granted_scopes)
          then existing.granted_scopes
        else existing.calendar_granted_scopes
      end,
      refresh_token_encrypted = excluded.refresh_token_encrypted,
      granted_scopes = excluded.granted_scopes,
      business_profile_enabled = true,
      google_account_email = excluded.google_account_email,
      status = 'active',
      connected_at = now();
  else
    raise exception 'Invalid Google OAuth purpose or scope';
  end if;
end;
$$;

revoke all on function public.mova_save_google_grant(uuid, text, bytea, text, text, text) from public, anon, authenticated;
grant execute on function public.mova_save_google_grant(uuid, text, bytea, text, text, text) to service_role;
