alter table public.mova_marketing_deliveries add column email_address_hash text;
alter table public.mova_email_unsubscribe_tokens drop constraint mova_email_unsubscribe_tokens_purpose_check;
alter table public.mova_email_unsubscribe_tokens add constraint mova_email_unsubscribe_tokens_purpose_check
  check (purpose in ('review_requests', 'marketing'));

create function public.mova_marketing_email_gate(p_business uuid, p_client uuid, p_goal text, p_when timestamptz)
returns boolean language sql security definer set search_path = public, pg_temp as $$
  select coalesce((public.mova_can_send(p_business, p_client, 'email',
    case when p_goal in ('rebook', 'rebooking_reminder') then 'rebooking_reminders' else 'offers' end, p_when)->>'allowed')::boolean, false)
    and not exists (
      select from public.mova_client_customer_links l
      join public.mova_client_feature_overrides o using (artist_business_id, customer_account_id)
      where l.artist_business_id = p_business and l.client_id = p_client and l.unlinked_at is null
        and o.feature_key = 'marketing_email' and not o.enabled
    );
$$;

create function public.mova_marketing_email_queue(
  p_business uuid, p_campaign uuid, p_channel uuid, p_revision timestamptz, p_clients uuid[], p_when timestamptz
) returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare campaign public.mova_marketing_campaigns%rowtype; queued integer;
begin
  if p_when is null or p_when < now() - interval '1 minute' or p_when > now() + interval '30 days'
    or coalesce(cardinality(p_clients), 0) > 500 then
    raise exception using errcode = '22023', message = 'MARKETING_SCHEDULE_INVALID';
  end if;
  select * into campaign from public.mova_marketing_campaigns where id = p_campaign and artist_business_id = p_business for update;
  if not found then raise exception using errcode = 'P0001', message = 'CAMPAIGN_NOT_FOUND'; end if;
  if campaign.status <> 'draft' then
    if campaign.status in ('scheduled', 'sending', 'sent', 'partial', 'failed') then
      return (select count(*)::integer from public.mova_marketing_deliveries where campaign_channel_id = p_channel and artist_business_id = p_business);
    end if;
    raise exception using errcode = 'P0001', message = 'CAMPAIGN_NOT_EDITABLE';
  end if;
  if campaign.updated_at is distinct from p_revision
    or not exists (select from public.mova_marketing_campaign_channels where id = p_channel and campaign_id = p_campaign and artist_business_id = p_business and channel = 'email')
    or exists (select from public.mova_marketing_campaign_channels where campaign_id = p_campaign and channel <> 'email') then
    raise exception using errcode = 'P0001', message = 'CAMPAIGN_CHANGED_OR_UNSUPPORTED';
  end if;

  with eligible as (
    select distinct on (lower(btrim(c.email_normalized))) c.id, lower(btrim(c.email_normalized)) as address
    from public.mova_clients c
    where c.artist_business_id = p_business and c.id = any(p_clients)
      and c.email_normalized ~ '^[^[:space:]@<>]+@[^[:space:]@<>]+[.][^[:space:]@<>]+$'
      and public.mova_marketing_email_gate(p_business, c.id, campaign.goal, p_when)
    order by lower(btrim(c.email_normalized)), c.id
  ), deliveries as (
    insert into public.mova_marketing_deliveries(campaign_channel_id, artist_business_id, client_id, channel, scheduled_at, email_address_hash)
    select p_channel, p_business, id, 'email', p_when, encode(sha256(convert_to(address, 'UTF8')), 'hex') from eligible
    returning id
  )
  insert into public.mova_background_jobs(job_type, artist_business_id, payload, run_at, idempotency_key)
  select 'marketing_email', p_business, jsonb_build_object('delivery_id', id), p_when, 'marketing-email:' || id from deliveries;
  get diagnostics queued = row_count;
  if queued = 0 then return 0; end if;
  update public.mova_marketing_campaign_channels set status = 'scheduled', updated_at = now() where id = p_channel;
  update public.mova_marketing_campaigns set status = 'scheduled', scheduled_at = p_when, updated_at = now() where id = p_campaign;
  return queued;
end;
$$;

create function public.mova_marketing_email_start(p_delivery uuid)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare campaign public.mova_marketing_campaigns%rowtype;
begin
  select c.* into campaign
  from public.mova_marketing_deliveries d join public.mova_marketing_campaign_channels ch on ch.id = d.campaign_channel_id
  join public.mova_marketing_campaigns c on c.id = ch.campaign_id and c.artist_business_id = d.artist_business_id
  where d.id = p_delivery and d.channel = 'email' and d.status = 'queued' and d.scheduled_at <= now() for update of c;
  if not found or campaign.status not in ('scheduled', 'sending') then return false; end if;
  if campaign.status = 'scheduled' then
    update public.mova_marketing_campaigns set status = 'sending', updated_at = now() where id = campaign.id;
    update public.mova_marketing_campaign_channels set status = 'sending', updated_at = now() where campaign_id = campaign.id;
  end if;
  return true;
end;
$$;

create function public.mova_marketing_email_finish(p_delivery uuid, p_status text, p_reference text, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare delivery public.mova_marketing_deliveries%rowtype; campaign public.mova_marketing_campaigns%rowtype;
  final_status text; sent_count integer; pending_count integer; total_count integer;
begin
  if p_status not in ('sent', 'failed', 'suppressed') then raise exception 'MARKETING_OUTCOME_INVALID'; end if;
  select c.* into campaign
  from public.mova_marketing_deliveries d join public.mova_marketing_campaign_channels ch on ch.id = d.campaign_channel_id
  join public.mova_marketing_campaigns c on c.id = ch.campaign_id and c.artist_business_id = d.artist_business_id
  where d.id = p_delivery for update of c;
  if not found or campaign.status not in ('sending', 'scheduled') then return; end if;
  update public.mova_marketing_deliveries set status = p_status, provider_reference = p_reference, error_code = p_reason,
    sent_at = case when p_status = 'sent' then now() end
  where id = p_delivery and status = 'queued' returning * into delivery;
  if not found then return; end if;
  update public.mova_messages set status = p_status, provider_message_id = p_reference, error_code = p_reason,
    sent_at = delivery.sent_at
  where artist_business_id = campaign.artist_business_id and idempotency_key = 'marketing-email:' || delivery.id and status = 'queued';
  select count(*) filter (where status = 'queued'), count(*) filter (where status in ('sent','delivered')), count(*)
  into pending_count, sent_count, total_count from public.mova_marketing_deliveries where campaign_channel_id = delivery.campaign_channel_id;
  if pending_count <> 0 then return; end if;
  final_status := case when sent_count = total_count then 'sent' when sent_count > 0 then 'partial' else 'failed' end;
  update public.mova_marketing_campaigns set status = final_status, updated_at = now(),
    sent_at = case when sent_count > 0 then now() end where id = campaign.id;
  update public.mova_marketing_campaign_channels set status = final_status, updated_at = now(),
    error_code = case when final_status = 'failed' then 'NO_EMAIL_SENT' end where id = delivery.campaign_channel_id;
end;
$$;

create function public.mova_marketing_email_dead_job()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  perform public.mova_marketing_email_finish((new.payload->>'delivery_id')::uuid, 'failed', null, 'MARKETING_DELIVERY_FAILED');
  return new;
end;
$$;
create trigger mova_marketing_email_dead_job after update of status on public.mova_background_jobs
for each row when (new.job_type = 'marketing_email' and old.status <> 'dead' and new.status = 'dead')
execute function public.mova_marketing_email_dead_job();

create or replace function public.mova_email_unsubscribe(p_token_hash text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare token public.mova_email_unsubscribe_tokens%rowtype; business_name text;
begin
  select * into token from public.mova_email_unsubscribe_tokens where token_hash = p_token_hash for update;
  if not found then return null; end if;
  select coalesce(p.display_name, b.name) into business_name from public.mova_artist_businesses b
    left join public.mova_artist_profiles p on p.artist_business_id = b.id where b.id = token.artist_business_id;
  if token.used_at is null then
    if token.purpose = 'marketing' then
      insert into public.mova_client_consents(artist_business_id, client_id, purpose, channel, granted, locale, evidence)
      select token.artist_business_id, c.id, purposes.purpose, 'email', false, token.locale,
        jsonb_build_object('source', 'email_unsubscribe', 'token_id', token.id)
      from public.mova_clients c cross join (values ('offers'), ('rebooking_reminders')) purposes(purpose)
      where c.artist_business_id = token.artist_business_id and (
        c.id = token.client_id or encode(sha256(convert_to(lower(btrim(c.email_normalized)), 'UTF8')), 'hex') = token.address_hash
      );
    elsif token.client_id is not null then
      insert into public.mova_client_consents(artist_business_id, client_id, purpose, channel, granted, locale, evidence)
      values (token.artist_business_id, token.client_id, token.purpose, 'email', false, token.locale,
        jsonb_build_object('source', 'email_unsubscribe', 'token_id', token.id));
    else
      insert into public.mova_suppressions(artist_business_id, channel, address_hash, reason)
      values (token.artist_business_id, 'email', token.address_hash, 'manual') on conflict do nothing;
    end if;
    update public.mova_email_unsubscribe_tokens set used_at = now() where id = token.id;
  end if;
  return jsonb_build_object('business_name', business_name, 'locale', token.locale, 'purpose', token.purpose);
end;
$$;

revoke all on function public.mova_marketing_email_gate(uuid,uuid,text,timestamptz),
  public.mova_marketing_email_queue(uuid,uuid,uuid,timestamptz,uuid[],timestamptz),
  public.mova_marketing_email_start(uuid), public.mova_marketing_email_finish(uuid,text,text,text),
  public.mova_marketing_email_dead_job() from public,anon,authenticated;
grant execute on function public.mova_marketing_email_gate(uuid,uuid,text,timestamptz),
  public.mova_marketing_email_queue(uuid,uuid,uuid,timestamptz,uuid[],timestamptz),
  public.mova_marketing_email_start(uuid), public.mova_marketing_email_finish(uuid,text,text,text),
  public.mova_marketing_email_dead_job() to service_role;

create function public.mova_marketing_save_draft(
  p_business uuid, p_actor uuid, p_id uuid, p_name text, p_goal text, p_audience jsonb, p_channels jsonb
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare campaign public.mova_marketing_campaigns%rowtype;
begin
  if p_id is null then
    insert into public.mova_marketing_campaigns(artist_business_id,created_by,name,goal,audience)
    values (p_business,p_actor,p_name,p_goal,p_audience) returning * into campaign;
  else
    update public.mova_marketing_campaigns set name = p_name, goal = p_goal, audience = p_audience, updated_at = now()
    where id = p_id and artist_business_id = p_business and status = 'draft' returning * into campaign;
    if not found then return null; end if;
    delete from public.mova_marketing_campaign_channels where campaign_id = campaign.id and artist_business_id = p_business;
  end if;
  insert into public.mova_marketing_campaign_channels(artist_business_id,campaign_id,channel,provider,content)
  select p_business,campaign.id,ch.channel,ch.provider,ch.content
    from jsonb_to_recordset(p_channels) ch(channel text,provider text,content jsonb);
  return jsonb_build_object('id',campaign.id,'name',campaign.name,'goal',campaign.goal,'status',campaign.status,'created_at',campaign.created_at);
end;
$$;

create function public.mova_marketing_cancel_draft(p_business uuid, p_campaign uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare campaign public.mova_marketing_campaigns%rowtype;
begin
  update public.mova_marketing_campaigns set status = 'cancelled', updated_at = now()
    where id = p_campaign and artist_business_id = p_business and status in ('draft','scheduled') returning * into campaign;
  if not found then return null; end if;
  update public.mova_marketing_campaign_channels set status = 'cancelled', updated_at = now()
    where campaign_id = p_campaign and artist_business_id = p_business;
  update public.mova_marketing_deliveries d set status = 'cancelled'
    from public.mova_marketing_campaign_channels ch
    where ch.campaign_id = p_campaign and ch.id = d.campaign_channel_id and d.artist_business_id = p_business and d.status = 'queued';
  return jsonb_build_object('id',campaign.id,'status',campaign.status);
end;
$$;
revoke all on function public.mova_marketing_save_draft(uuid,uuid,uuid,text,text,jsonb,jsonb),
  public.mova_marketing_cancel_draft(uuid,uuid) from public,anon,authenticated;
grant execute on function public.mova_marketing_save_draft(uuid,uuid,uuid,text,text,jsonb,jsonb),
  public.mova_marketing_cancel_draft(uuid,uuid) to service_role;
