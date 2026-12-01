-- A full location edit can omit the color to preserve a newer picker selection.
create or replace function public.mova_save_location(
  p_artist_business_id uuid, p_location_id uuid, p_name text, p_location_type text, p_booking_mode text, p_calendar_ownership text,
  p_payment_collector text, p_time_zone text, p_address jsonb, p_display_color_index smallint,
  p_hours jsonb, p_policies jsonb, p_exceptions jsonb default '[]'::jsonb
) returns uuid
language plpgsql security definer set search_path = public, auth, pg_temp as $$
declare business_id uuid := p_artist_business_id; saved_id uuid; current_user_id uuid := auth.uid();
begin
  if current_user_id is null or not exists(select 1 from public.mova_artist_memberships membership
      where membership.artist_business_id=business_id and membership.user_id=current_user_id and membership.role='owner' and membership.status='active') then
    raise exception using errcode='42501', message='OWNER_PROFILE_REQUIRED';
  end if;
  if p_time_zone not in (select name from pg_timezone_names) then raise exception using errcode='22023', message='TIME_ZONE_INVALID'; end if;
  if jsonb_typeof(p_hours) <> 'array' or jsonb_typeof(p_policies) <> 'object' or jsonb_typeof(coalesce(p_exceptions,'[]')) <> 'array' then raise exception using errcode='22023', message='LOCATION_DATA_INVALID'; end if;
  if p_calendar_ownership='external' and p_booking_mode<>'request' then raise exception using errcode='22023', message='EXTERNAL_CALENDAR_REQUIRES_REQUEST_MODE'; end if;
  if p_location_id is null then
    insert into public.mova_locations(artist_business_id,name,location_type,booking_mode,calendar_ownership,payment_collector,time_zone,address,display_color_index)
    values (business_id,trim(p_name),p_location_type,p_booking_mode,p_calendar_ownership,p_payment_collector,p_time_zone,coalesce(p_address,'{}'),coalesce(p_display_color_index,0)) returning id into saved_id;
  else
    update public.mova_locations set name=trim(p_name),location_type=p_location_type,booking_mode=p_booking_mode,calendar_ownership=p_calendar_ownership,
      payment_collector=p_payment_collector,time_zone=p_time_zone,address=coalesce(p_address,'{}'),display_color_index=coalesce(p_display_color_index,display_color_index)
    where id=p_location_id and artist_business_id=business_id returning id into saved_id;
    if saved_id is null then raise exception using errcode='P0002', message='LOCATION_NOT_FOUND'; end if;
    delete from public.mova_location_hours where location_id=saved_id and artist_business_id=business_id;
    delete from public.mova_location_exceptions where location_id=saved_id and artist_business_id=business_id;
  end if;
  insert into public.mova_location_hours(artist_business_id,location_id,weekday,opens_at,closes_at)
  select business_id,saved_id,(entry->>'weekday')::smallint,(entry->>'opens_at')::time,(entry->>'closes_at')::time from jsonb_array_elements(p_hours) entry;
  insert into public.mova_location_exceptions(artist_business_id,location_id,exception_date,is_closed,hours,reason)
  select business_id,saved_id,(entry->>'exception_date')::date,coalesce((entry->>'is_closed')::boolean,false),coalesce(entry->'hours','[]'),nullif(entry->>'reason','') from jsonb_array_elements(coalesce(p_exceptions,'[]')) entry;
  insert into public.mova_location_policies as existing_policy(location_id,artist_business_id,lead_time_minutes,booking_horizon_days,buffer_before_minutes,buffer_after_minutes,cancellation_window_minutes,request_expiry_hours,client_details,door_code_encrypted)
  values(saved_id,business_id,coalesce((p_policies->>'lead_time_minutes')::int,60),coalesce((p_policies->>'booking_horizon_days')::int,60),
    coalesce((p_policies->>'buffer_before_minutes')::int,0),coalesce((p_policies->>'buffer_after_minutes')::int,0),coalesce((p_policies->>'cancellation_window_minutes')::int,1440),
    coalesce((p_policies->>'request_expiry_hours')::int,24),coalesce(p_policies->'client_details','{}'),decode(nullif(p_policies->>'door_code_encrypted_hex',''), 'hex'))
  on conflict(location_id) do update set lead_time_minutes=excluded.lead_time_minutes,booking_horizon_days=excluded.booking_horizon_days,
    buffer_before_minutes=excluded.buffer_before_minutes,buffer_after_minutes=excluded.buffer_after_minutes,cancellation_window_minutes=excluded.cancellation_window_minutes,
    request_expiry_hours=excluded.request_expiry_hours,client_details=excluded.client_details,door_code_encrypted=coalesce(excluded.door_code_encrypted,existing_policy.door_code_encrypted),updated_at=now();
  return saved_id;
end $$;
