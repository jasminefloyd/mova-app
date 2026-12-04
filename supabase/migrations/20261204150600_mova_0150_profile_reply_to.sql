-- Save Reply-To with the profile through the existing owner-only setter.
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
  perform public.mova_save_own_account_name(p_first_name, p_last_name);
end;
$$;
