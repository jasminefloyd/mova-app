-- Save the service and its active location assignments as one transaction.
create function public.mova_save_service(
  p_business_id uuid, p_service_id uuid, p_create boolean, p_service jsonb, p_locations jsonb
) returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  service public.mova_services := jsonb_populate_record(null::public.mova_services, p_service);
  saved_id uuid;
  has_locations boolean;
begin
  if not public.mova_has_artist_membership(p_business_id) then
    raise insufficient_privilege using message = 'SERVICE_ACCESS_DENIED';
  end if;

  select exists(
    select 1 from public.mova_locations where artist_business_id = p_business_id and is_active
  ) into has_locations;
  if (has_locations and jsonb_array_length(p_locations) = 0) or exists (
    select 1 from jsonb_to_recordset(p_locations) as selected(location_id uuid)
    where not exists (
      select 1 from public.mova_locations l
      where l.id = selected.location_id and l.artist_business_id = p_business_id and l.is_active
    )
  ) then
    raise check_violation using message = 'SERVICE_LOCATIONS_INVALID';
  end if;
  service.location_assignment_mode := case when has_locations then 'selected' else 'all' end;

  if p_create then
    insert into public.mova_services (
      id, artist_business_id, name, category, description, duration_minutes, buffer_minutes,
      base_price_minor, status, deposit_type, deposit_value, location_assignment_mode
    ) values (
      p_service_id, p_business_id, service.name, service.category, service.description,
      service.duration_minutes, service.buffer_minutes, service.base_price_minor, service.status,
      service.deposit_type, service.deposit_value, service.location_assignment_mode
    ) on conflict (id) do nothing returning id into saved_id;
  end if;
  if saved_id is null then
    update public.mova_services set
      name = service.name, category = service.category, description = service.description,
      duration_minutes = service.duration_minutes, buffer_minutes = service.buffer_minutes,
      base_price_minor = service.base_price_minor, status = service.status, deposit_type = service.deposit_type,
      deposit_value = service.deposit_value, location_assignment_mode = service.location_assignment_mode
    where id = p_service_id and artist_business_id = p_business_id returning id into saved_id;
  end if;
  if saved_id is null then
    raise no_data_found using message = 'SERVICE_NOT_FOUND';
  end if;

  insert into public.mova_service_locations (
    artist_business_id, service_id, location_id, price_minor_override, duration_minutes_override
  )
  select p_business_id, saved_id, selected.location_id, selected.price_minor_override, selected.duration_minutes_override
  from jsonb_to_recordset(p_locations) as selected (
    location_id uuid, price_minor_override integer, duration_minutes_override integer
  )
  on conflict (service_id, location_id) do update set
    price_minor_override = excluded.price_minor_override,
    duration_minutes_override = excluded.duration_minutes_override;

  delete from public.mova_service_locations sl
  using public.mova_locations l
  where sl.artist_business_id = p_business_id and sl.service_id = saved_id
    and l.id = sl.location_id and l.artist_business_id = p_business_id and l.is_active
    and not exists (
      select 1 from jsonb_to_recordset(p_locations) as selected(location_id uuid)
      where selected.location_id = sl.location_id
    );
  return saved_id;
end;
$$;
revoke all on function public.mova_save_service(uuid, uuid, boolean, jsonb, jsonb) from public, anon;
grant execute on function public.mova_save_service(uuid, uuid, boolean, jsonb, jsonb) to authenticated;

-- Detach retained appointments from the deleted address-book entry.
alter table public.mova_appointments
  drop constraint mova_appointments_client_business_fk,
  add constraint mova_appointments_client_business_fk
    foreign key (client_id, artist_business_id) references public.mova_clients(id, artist_business_id)
    on delete set null (client_id);

create function public.mova_delete_client(p_business_id uuid, p_client_id uuid)
returns boolean
language plpgsql security invoker set search_path = ''
as $$
begin
  perform 1 from public.mova_clients
  where id = p_client_id and artist_business_id = p_business_id
  for update;
  if not found then
    return false;
  end if;

  insert into public.mova_background_jobs (job_type, payload, idempotency_key)
  select 'client_media_delete', jsonb_build_object('path', storage_path), 'client_media_delete:' || id
  from public.mova_visit_note_media
  where client_id = p_client_id and artist_business_id = p_business_id
  on conflict (idempotency_key) do nothing;

  delete from public.mova_clients where id = p_client_id and artist_business_id = p_business_id;
  return found;
end;
$$;
revoke all on function public.mova_delete_client(uuid, uuid) from public, anon, authenticated;
grant execute on function public.mova_delete_client(uuid, uuid) to service_role;

-- Write explicit booleans without changing the unrelated Stripe switches.
create function public.mova_save_recorded_payment_settings(
  p_business_id uuid, p_updated_by uuid, p_cash_enabled boolean, p_other_enabled boolean
) returns table (cash_enabled boolean, other_enabled boolean)
language sql security invoker set search_path = ''
as $$
  insert into public.mova_payment_method_settings as settings (
    artist_business_id, cash_enabled, other_enabled, zelle_recorded_enabled, updated_by
  ) values (p_business_id, p_cash_enabled, p_other_enabled, false, p_updated_by)
  on conflict (artist_business_id) do update set
    cash_enabled = excluded.cash_enabled,
    other_enabled = excluded.other_enabled,
    zelle_recorded_enabled = excluded.zelle_recorded_enabled,
    updated_by = excluded.updated_by,
    updated_at = now()
  returning settings.cash_enabled, settings.other_enabled;
$$;
revoke all on function public.mova_save_recorded_payment_settings(uuid, uuid, boolean, boolean) from public, anon, authenticated;
grant execute on function public.mova_save_recorded_payment_settings(uuid, uuid, boolean, boolean) to service_role;
