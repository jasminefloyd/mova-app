-- Store the sender's campaign footer address separately from public contact details.
alter table public.mova_artist_profiles
  add column marketing_postal_address text
    check (marketing_postal_address is null or (
      char_length(marketing_postal_address) <= 500 and marketing_postal_address ~ '[^[:space:]]'
    ));

create function public.mova_set_marketing_postal_address(p_business uuid, p_address text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  address text := nullif(btrim(p_address, E' \t\r\n'), '');
begin
  if not exists (
    select 1 from public.mova_artist_memberships
    where artist_business_id = p_business and user_id = auth.uid()
      and role = 'owner' and status = 'active'
  ) then
    raise exception 'ARTIST_ACCESS_DENIED' using errcode = '42501';
  end if;
  if char_length(address) > 500 then
    raise exception 'MARKETING_POSTAL_ADDRESS_INVALID' using errcode = '22023';
  end if;
  update public.mova_artist_profiles
    set marketing_postal_address = address
    where artist_business_id = p_business;
end;
$$;

revoke all on function public.mova_set_marketing_postal_address(uuid, text) from public, anon;
grant execute on function public.mova_set_marketing_postal_address(uuid, text) to authenticated;

create or replace function public.mova_update_artist_profile_with_names(
  p_artist_business_id uuid, p_display_name text, p_handle text, p_specialties text[], p_bio text,
  p_preferred_locale text, p_first_name text, p_last_name text, p_contact jsonb default null
)
returns table(handle text)
language plpgsql security invoker set search_path = '' as $$
begin
  return query select * from public.mova_update_artist_profile(
    p_artist_business_id, p_display_name, p_handle, p_specialties, p_bio, p_preferred_locale
  );
  if p_contact is not null then
    perform public.mova_update_artist_contact(
      p_artist_business_id, p_contact ->> 'phone', p_contact ->> 'email',
      p_contact ->> 'website', p_contact -> 'social'
    );
  end if;
  if p_contact ? 'reply_to_email' then
    perform public.mova_set_client_reply_to(p_artist_business_id, p_contact ->> 'reply_to_email');
  end if;
  if p_contact ? 'marketing_postal_address' then
    perform public.mova_set_marketing_postal_address(p_artist_business_id, p_contact ->> 'marketing_postal_address');
  end if;
  perform public.mova_save_own_account_name(p_first_name, p_last_name);
end;
$$;
