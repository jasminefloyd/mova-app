alter table public.mova_artist_profiles
  add column search_title text not null default '' check (char_length(search_title) <= 70),
  add column search_description text not null default '' check (char_length(search_description) <= 160);

-- Preserve the existing profile update contract and save optional search fields in the same transaction.
create function public.mova_update_artist_profile_with_names(
  p_artist_business_id uuid, p_display_name text, p_handle text, p_specialties text[], p_bio text,
  p_preferred_locale text, p_first_name text, p_last_name text, p_contact jsonb, p_search jsonb
)
returns table(handle text)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception using errcode='42501', message='PROFILE_FORBIDDEN'; end if;
  -- The original update enforces verified ownership before any search fields are saved.
  return query select * from public.mova_update_artist_profile_with_names(
    p_artist_business_id,p_display_name,p_handle,p_specialties,p_bio,p_preferred_locale,p_first_name,p_last_name,p_contact
  );
  update public.mova_artist_profiles
  set search_title = coalesce(btrim(p_search->>'title'),''),
      search_description = coalesce(btrim(p_search->>'description'),''),
      search_index_enabled = p_artist_business_id <> 'e2500000-0000-4000-8000-000000000001'::uuid
        and coalesce((p_search->>'enabled')::boolean,search_index_enabled)
  where artist_business_id=p_artist_business_id;
end;
$$;
revoke all on function public.mova_update_artist_profile_with_names(uuid,text,text,text[],text,text,text,text,jsonb,jsonb) from public,anon;
grant execute on function public.mova_update_artist_profile_with_names(uuid,text,text,text[],text,text,text,text,jsonb,jsonb) to authenticated;

create or replace function public.mova_public_sitemap()
returns table (handle text, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.handle,p.updated_at
  from public.mova_artist_profiles p
  join public.mova_artist_businesses b on b.id=p.artist_business_id
  where p.is_published and p.search_index_enabled and b.status='active'
    and p.artist_business_id <> 'e2500000-0000-4000-8000-000000000001'::uuid
  order by p.handle
$$;

-- The owner approved the published hair-pricing guide for organic discovery.
update public.mova_blog_posts
set noindex=false
where slug='how-to-price-hair-services' and status='published' and noindex;
