-- Stylist card payments. Subscription billing keeps its existing platform credentials and events.
create table public.mova_stripe_sandbox_settings (
  artist_business_id uuid primary key references public.mova_artist_businesses(id) on delete cascade,
  enabled boolean not null default false,
  constraint mova_stripe_sandbox_demo_only check (artist_business_id = 'e2500000-0000-4000-8000-000000000001')
);
alter table public.mova_stripe_sandbox_settings enable row level security;
revoke all on public.mova_stripe_sandbox_settings from public, anon, authenticated;
grant select on public.mova_stripe_sandbox_settings to service_role;

insert into public.mova_stripe_sandbox_settings(artist_business_id,enabled)
  select id,true from public.mova_artist_businesses where id='e2500000-0000-4000-8000-000000000001';

alter table public.mova_stripe_connections add column livemode boolean not null default false;
alter table public.mova_stripe_oauth_states add column livemode boolean not null default false;
alter table public.mova_payments
  add column stripe_livemode boolean not null default false,
  add column stripe_connected_account_id text check (stripe_connected_account_id ~ '^acct_[A-Za-z0-9]+$');
alter table public.mova_appointments add column stripe_checkout_livemode boolean;

update public.mova_payments p set stripe_connected_account_id=c.stripe_account_id
from public.mova_stripe_connections c
where p.provider='stripe' and p.artist_business_id=c.artist_business_id and c.stripe_account_id ~ '^acct_[A-Za-z0-9]+$';

create function public.mova_stripe_connect_route(p_business_id uuid)
returns text language sql stable security definer set search_path=public,pg_temp as $$
  select case
    when p_business_id is null then 'disabled'
    when p_business_id <> 'e2500000-0000-4000-8000-000000000001'::uuid then 'live'
    when exists(select 1 from public.mova_stripe_sandbox_settings where artist_business_id=p_business_id and enabled) then 'test'
    else 'disabled'
  end;
$$;
revoke all on function public.mova_stripe_connect_route(uuid) from public,anon,authenticated;
grant execute on function public.mova_stripe_connect_route(uuid) to service_role;

create function public.mova_admin_stripe_sandbox(p_business_id uuid)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  perform public.mova_require_platform_admin();
  return jsonb_build_object('eligible',p_business_id='e2500000-0000-4000-8000-000000000001'::uuid,
    'enabled',public.mova_stripe_connect_route(p_business_id)='test');
end;
$$;

create function public.mova_admin_set_stripe_sandbox(p_business_id uuid,p_enabled boolean,p_reason text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare previous boolean;
begin
  perform public.mova_require_platform_admin();
  if p_business_id is distinct from 'e2500000-0000-4000-8000-000000000001'::uuid then
    raise exception using errcode='42501',message='STRIPE_SANDBOX_DEMO_ONLY';
  end if;
  if p_enabled is null or length(btrim(coalesce(p_reason,''))) not between 5 and 500 then
    raise exception using errcode='22023',message='REASON_REQUIRED';
  end if;
  perform 1 from public.mova_artist_businesses where id=p_business_id and status <> 'deleted' for update;
  if not found then raise exception using errcode='P0002',message='BUSINESS_NOT_FOUND'; end if;
  previous:=public.mova_stripe_connect_route(p_business_id)='test';
  if previous is distinct from p_enabled then
    insert into public.mova_stripe_sandbox_settings values(p_business_id,p_enabled)
      on conflict(artist_business_id) do update set enabled=excluded.enabled;
    perform public.mova_admin_log('stylist.stripe_sandbox.updated','artist_business','stripe_sandbox',p_business_id,btrim(p_reason),
      jsonb_build_object('from',previous,'to',p_enabled));
  end if;
  return public.mova_admin_stripe_sandbox(p_business_id);
end;
$$;
revoke all on function public.mova_admin_stripe_sandbox(uuid),public.mova_admin_set_stripe_sandbox(uuid,boolean,text) from public,anon,authenticated;
grant execute on function public.mova_admin_stripe_sandbox(uuid),public.mova_admin_set_stripe_sandbox(uuid,boolean,text) to authenticated,service_role;

-- Lock mode selection against admin changes and put the mode on new bookings.
create function public.mova_stripe_assert_route(p_business_id uuid,p_livemode boolean)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
  perform 1 from public.mova_artist_businesses where id=p_business_id and status='active' for update;
  if not found or p_livemode is null or not public.mova_account_available(p_business_id)
    or public.mova_stripe_connect_route(p_business_id) <> (case when p_livemode then 'live' else 'test' end) then
    raise exception using errcode='42501',message='STRIPE_MODE_UNAVAILABLE';
  end if;
end;
$$;
revoke all on function public.mova_stripe_assert_route(uuid,boolean) from public,anon,authenticated;
grant execute on function public.mova_stripe_assert_route(uuid,boolean) to service_role;

create function public.mova_stripe_store_connection(p_business_id uuid,p_livemode boolean,p_account_id text,
  p_charges_enabled boolean,p_payouts_enabled boolean,p_details_submitted boolean)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
  perform public.mova_stripe_assert_route(p_business_id,p_livemode);
  insert into public.mova_stripe_connections(artist_business_id,livemode,stripe_account_id,account_type,status,
    charges_enabled,payouts_enabled,details_submitted,last_checked_at)
  values(p_business_id,p_livemode,p_account_id,'standard',case when p_charges_enabled then 'active' else 'pending' end,
    p_charges_enabled,p_payouts_enabled,p_details_submitted,now())
  on conflict(artist_business_id) do update set livemode=excluded.livemode,stripe_account_id=excluded.stripe_account_id,
    account_type=excluded.account_type,status=excluded.status,charges_enabled=excluded.charges_enabled,
    payouts_enabled=excluded.payouts_enabled,details_submitted=excluded.details_submitted,last_checked_at=now(),updated_at=now();
end;
$$;
revoke all on function public.mova_stripe_store_connection(uuid,boolean,text,boolean,boolean,boolean) from public,anon,authenticated;
grant execute on function public.mova_stripe_store_connection(uuid,boolean,text,boolean,boolean,boolean) to service_role;

create function public.mova_stripe_booking_create(
 p_location_id uuid,p_service_ids uuid[],p_starts_at timestamptz,p_client_name text,p_client_email text,p_client_phone text,
 p_client_locale text,p_idempotency_key text,p_manage_token_hash bytea,p_alternate_starts_at timestamptz,
 p_client_note text,p_portfolio_item_id uuid,p_consent_choices jsonb,p_livemode boolean
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare target uuid; result jsonb; appointment public.mova_appointments%rowtype;
begin
  select artist_business_id into target from public.mova_locations where id=p_location_id;
  if p_livemode is null then
    perform set_config('mova.allow_deposit_bookings','off',true);
    return public.mova_booking_create_multi_with_consent(p_location_id,p_service_ids,p_starts_at,
      p_client_name,p_client_email,p_client_phone,p_client_locale,p_idempotency_key,p_manage_token_hash,
      p_alternate_starts_at,p_client_note,p_portfolio_item_id,p_consent_choices);
  end if;
  perform public.mova_stripe_assert_route(target,p_livemode);
  result:=public.mova_booking_create_multi_with_consent_checkout(p_location_id,p_service_ids,p_starts_at,
    p_client_name,p_client_email,p_client_phone,p_client_locale,p_idempotency_key,p_manage_token_hash,
    p_alternate_starts_at,p_client_note,p_portfolio_item_id,p_consent_choices);
  if coalesce((result->>'deposit_due_minor')::bigint,0)>0 then
    select * into appointment from public.mova_appointments where id=(result->>'id')::uuid for update;
    if (appointment.stripe_checkout_livemode is not null and appointment.stripe_checkout_livemode<>p_livemode)
      or not exists(select from public.mova_stripe_connections where artist_business_id=target and livemode=p_livemode and status='active' and charges_enabled) then
      raise exception using errcode='22023',message='STRIPE_ACCOUNT_NOT_READY';
    end if;
    update public.mova_appointments set stripe_checkout_livemode=p_livemode where id=appointment.id;
  end if;
  return result;
end;
$$;
revoke all on function public.mova_stripe_booking_create(uuid,uuid[],timestamptz,text,text,text,text,text,bytea,timestamptz,text,uuid,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.mova_stripe_booking_create(uuid,uuid[],timestamptz,text,text,text,text,text,bytea,timestamptz,text,uuid,jsonb,boolean) to service_role;

create function public.mova_stripe_checkout_routed_prepare(p_appointment_id uuid,p_manage_token_hash bytea,p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare appointment public.mova_appointments%rowtype;
begin
  select * into appointment from public.mova_appointments where id=p_appointment_id and manage_token_hash=p_manage_token_hash;
  if not found then raise exception using errcode='P0002',message='BOOKING_NOT_FOUND'; end if;
  perform public.mova_stripe_assert_route(appointment.artist_business_id,coalesce(appointment.stripe_checkout_livemode,false));
  if not exists(select from public.mova_stripe_connections where artist_business_id=appointment.artist_business_id
    and livemode=coalesce(appointment.stripe_checkout_livemode,false) and status='active' and charges_enabled) then
    raise exception using errcode='22023',message='STRIPE_ACCOUNT_NOT_READY';
  end if;
  return public.mova_stripe_checkout_prepare(p_appointment_id,p_manage_token_hash,p_idempotency_key);
end;
$$;

create function public.mova_stripe_paylink_routed_prepare(p_artist_business_id uuid,p_appointment_id uuid,p_channel text,
  p_short_code text,p_idempotency_key text,p_livemode boolean)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
begin
  perform public.mova_stripe_assert_route(p_artist_business_id,p_livemode);
  if not exists(select from public.mova_stripe_connections where artist_business_id=p_artist_business_id
    and livemode=p_livemode and status='active' and charges_enabled) then
    raise exception using errcode='22023',message='STRIPE_ACCOUNT_NOT_READY';
  end if;
  return public.mova_stripe_paylink_prepare(p_artist_business_id,p_appointment_id,p_channel,p_short_code,p_idempotency_key);
end;
$$;
revoke all on function public.mova_stripe_checkout_routed_prepare(uuid,bytea,text),
 public.mova_stripe_paylink_routed_prepare(uuid,uuid,text,text,text,boolean) from public,anon,authenticated;
grant execute on function public.mova_stripe_checkout_routed_prepare(uuid,bytea,text),
 public.mova_stripe_paylink_routed_prepare(uuid,uuid,text,text,text,boolean) to service_role;

-- Preserve payment routing at creation so historical operations survive reconnects and switch changes.
create or replace function public.mova_stripe_checkout_prepare(p_appointment_id uuid,p_manage_token_hash bytea,p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path=public,auth,pg_temp as $$
declare appointment public.mova_appointments%rowtype; location public.mova_locations%rowtype; connection public.mova_stripe_connections%rowtype; v_payment_id uuid;
begin
  select * into appointment from public.mova_appointments where id=p_appointment_id and manage_token_hash=p_manage_token_hash for update;
  if not found then raise exception using errcode='P0002',message='BOOKING_NOT_FOUND'; end if;
  if appointment.status<>'pending_payment' or appointment.deposit_due_minor<=0 then raise exception using errcode='22023',message='CHECKOUT_NOT_REQUIRED'; end if;
  select * into location from public.mova_locations where id=appointment.location_id and artist_business_id=appointment.artist_business_id;
  if not found or location.payment_collector<>'artist' then raise exception using errcode='42501',message='ONLINE_PAYMENT_UNAVAILABLE'; end if;
  if not exists(select 1 from public.mova_booking_holds where appointment_id=appointment.id and status='active' and expires_at>now()) then raise exception using errcode='22023',message='PAYMENT_HOLD_EXPIRED'; end if;
  select * into connection from public.mova_stripe_connections where artist_business_id=appointment.artist_business_id and status='active' and charges_enabled;
  if not found or connection.stripe_account_id is null then raise exception using errcode='22023',message='STRIPE_ACCOUNT_NOT_READY'; end if;
  select id into v_payment_id from public.mova_payments where artist_business_id=appointment.artist_business_id
    and appointment_id=appointment.id and checkout_kind='deposit' and status='pending' for update;
  if v_payment_id is null then
    insert into public.mova_payments(artist_business_id,appointment_id,method,collector,status,amount_minor,idempotency_key,provider,checkout_kind,stripe_livemode,stripe_connected_account_id)
    values(appointment.artist_business_id,appointment.id,'card_checkout','mova_processed','pending',appointment.deposit_due_minor,p_idempotency_key,'stripe','deposit',connection.livemode,connection.stripe_account_id)
    on conflict(artist_business_id,idempotency_key) do nothing returning id into v_payment_id;
    if v_payment_id is null then
      select id into v_payment_id from public.mova_payments where artist_business_id=appointment.artist_business_id and idempotency_key=p_idempotency_key;
    end if;
  end if;
  if not exists(select 1 from public.mova_payments where id=v_payment_id and artist_business_id=appointment.artist_business_id
      and appointment_id=appointment.id and checkout_kind='deposit' and amount_minor=appointment.deposit_due_minor
      and stripe_livemode=connection.livemode and stripe_connected_account_id=connection.stripe_account_id) then
    raise exception using errcode='22023',message='CHECKOUT_IDEMPOTENCY_MISMATCH';
  end if;
  return jsonb_build_object('payment_id',v_payment_id,'appointment_id',appointment.id,'artist_business_id',appointment.artist_business_id,
    'stripe_account_id',connection.stripe_account_id,'livemode',connection.livemode,'amount_minor',appointment.deposit_due_minor,'fee_minor',
    (select platform_fee_minor from public.mova_payments where id=v_payment_id),'client_email',appointment.client_email,
    'client_locale',appointment.client_locale,'service_name',appointment.service_name_snapshot,
    'hold_expires_at',(select expires_at from public.mova_booking_holds where appointment_id=appointment.id));
end $$;

create or replace function public.mova_stripe_paylink_prepare(p_artist_business_id uuid,p_appointment_id uuid,p_channel text,p_short_code text,p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare appointment public.mova_appointments%rowtype; location public.mova_locations%rowtype; connection public.mova_stripe_connections%rowtype;
  link public.mova_paylinks%rowtype; payment public.mova_payments%rowtype; expiry timestamptz;
begin
  if p_channel not in ('sms','qr') or p_short_code !~ '^[A-Za-z0-9_-]{40,96}$' or p_idempotency_key is null or length(p_idempotency_key) not between 8 and 200 then
    raise exception using errcode='22023',message='PAYLINK_REQUEST_INVALID';
  end if;
  select * into appointment from public.mova_appointments where id=p_appointment_id and artist_business_id=p_artist_business_id for update;
  if not found or appointment.status not in ('confirmed','completed') or appointment.balance_due_minor<=0 then
    raise exception using errcode='22023',message='PAYLINK_NOT_AVAILABLE';
  end if;
  select * into location from public.mova_locations where id=appointment.location_id and artist_business_id=appointment.artist_business_id;
  if not found or location.payment_collector<>'artist' then raise exception using errcode='22023',message='ONLINE_PAYMENT_UNAVAILABLE'; end if;
  select * into connection from public.mova_stripe_connections where artist_business_id=appointment.artist_business_id and status='active' and charges_enabled;
  if not found or connection.stripe_account_id is null then raise exception using errcode='22023',message='STRIPE_ACCOUNT_NOT_READY'; end if;
  select * into link from public.mova_paylinks where artist_business_id=appointment.artist_business_id and appointment_id=appointment.id and channel=p_channel and status='open' for update;
  if found then
    select * into payment from public.mova_payments where id=link.payment_id;
    if not found or payment.amount_minor<>link.amount_minor or payment.status<>'pending' or payment.stripe_livemode<>connection.livemode
      or payment.stripe_connected_account_id is distinct from connection.stripe_account_id then raise exception using errcode='22023',message='PAYLINK_PAYMENT_STATE_INVALID'; end if;
  else
    expiry:=now()+interval '23 hours';
    insert into public.mova_paylinks(artist_business_id,appointment_id,amount_minor,channel,short_code,status,expires_at,idempotency_key)
      values(appointment.artist_business_id,appointment.id,appointment.balance_due_minor,p_channel,p_short_code,'open',expiry,p_idempotency_key)
      returning * into link;
    insert into public.mova_payments(artist_business_id,appointment_id,method,collector,status,amount_minor,idempotency_key,provider,checkout_kind,stripe_livemode,stripe_connected_account_id)
      values(appointment.artist_business_id,appointment.id,case p_channel when 'sms' then 'card_paylink_sms' else 'card_paylink_qr' end,
        'mova_processed','pending',appointment.balance_due_minor,'paylink:'||link.id::text,'stripe','paylink',connection.livemode,connection.stripe_account_id) returning * into payment;
    update public.mova_paylinks set payment_id=payment.id where id=link.id returning * into link;
  end if;
  return jsonb_build_object('link_id',link.id,'payment_id',payment.id,'short_code',link.short_code,'amount_minor',payment.amount_minor,
    'fee_minor',payment.platform_fee_minor,'stripe_account_id',connection.stripe_account_id,'livemode',connection.livemode,'client_email',appointment.client_email,
    'client_locale',appointment.client_locale,'service_name',appointment.service_name_snapshot,'expires_at',link.expires_at,
    'checkout_session_id',link.provider_session_id,'checkout_url',link.checkout_session_url);
end $$;

create or replace function public.mova_stripe_checkout_attach(p_payment_id uuid,p_session_id text,p_session_url text)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if p_session_id !~ '^cs_(live|test)_[A-Za-z0-9_]+$' or p_session_url !~ '^https://checkout\.stripe\.com/' then return false; end if;
  update public.mova_payments set checkout_session_id=p_session_id,checkout_session_url=p_session_url,updated_at=now()
  where id=p_payment_id and stripe_livemode=(p_session_id like 'cs_live_%') and status='pending' and (checkout_session_id is null or checkout_session_id=p_session_id);
  return found;
end $$;

create or replace function public.mova_stripe_paylink_attach(p_link_id uuid,p_session_id text,p_session_url text)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare link public.mova_paylinks%rowtype;
begin
  if p_session_id !~ '^cs_(live|test)_[A-Za-z0-9_]+$' or p_session_url !~ '^https://checkout\.stripe\.com/' then return false; end if;
  if not exists(select from public.mova_paylinks l join public.mova_payments p on p.id=l.payment_id
    where l.id=p_link_id and p.stripe_livemode=(p_session_id like 'cs_live_%') and p.status='pending') then return false; end if;
  update public.mova_paylinks set provider_session_id=p_session_id,checkout_session_url=p_session_url,updated_at=now()
    where id=p_link_id and status='open' and expires_at>now() and (provider_session_id is null or provider_session_id=p_session_id);
  if not found then return false; end if;
  select * into link from public.mova_paylinks where id=p_link_id;
  update public.mova_payments set checkout_session_id=p_session_id,checkout_session_url=p_session_url,updated_at=now()
    where id=link.payment_id and status='pending' and (checkout_session_id is null or checkout_session_id=p_session_id);
  return found;
end $$;

create or replace function public.mova_stripe_webhook_apply(
  p_event_id text,p_event_type text,p_account_id text,p_session_id text,p_payment_intent_id text,
  p_payment_status text,p_amount_total bigint,p_livemode boolean
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare event_row_id uuid; payment public.mova_payments%rowtype; appointment public.mova_appointments%rowtype; location public.mova_locations%rowtype; target_status text;
begin
  if p_livemode is null then raise exception using errcode='22023',message='STRIPE_EVENT_MODE_REQUIRED'; end if;
  if p_event_id is null or p_event_id !~ '^evt_[A-Za-z0-9_]+$' then raise exception using errcode='22023',message='STRIPE_EVENT_INVALID'; end if;
  insert into public.mova_webhook_events(provider,provider_event_id,event_type,payload,status)
  values('stripe',p_event_id,p_event_type,jsonb_build_object('session_id',p_session_id,'payment_intent_id',p_payment_intent_id), 'received')
  on conflict(provider,provider_event_id) do nothing returning id into event_row_id;
  if event_row_id is null then
    select id into event_row_id from public.mova_webhook_events
      where provider='stripe' and provider_event_id=p_event_id and status='failed' for update;
    if event_row_id is null then
      select * into payment from public.mova_payments where provider='stripe' and checkout_session_id=p_session_id
        and stripe_livemode=p_livemode and stripe_connected_account_id=p_account_id
        and provider_payment_id=p_payment_intent_id and provider_event_id=p_event_id;
      return jsonb_strip_nulls(jsonb_build_object('duplicate',true,'payment_id',payment.id));
    end if;
    update public.mova_webhook_events set status='received',processed_at=null where id=event_row_id;
  end if;
  if p_event_type not in ('checkout.session.completed','checkout.session.expired') then
    update public.mova_webhook_events set status='ignored',processed_at=now() where id=event_row_id;
    return jsonb_build_object('ignored',true);
  end if;
  select * into payment from public.mova_payments where checkout_session_id=p_session_id and provider='stripe' for update;
  if not found then update public.mova_webhook_events set status='failed' where id=event_row_id; raise exception using errcode='P0002',message='STRIPE_CHECKOUT_NOT_FOUND'; end if;
  if p_livemode is distinct from payment.stripe_livemode
    or p_account_id is null or p_account_id is distinct from payment.stripe_connected_account_id then
    update public.mova_webhook_events set status='failed' where id=event_row_id;
    raise exception using errcode='42501',message='STRIPE_ACCOUNT_MISMATCH';
  end if;
  select * into appointment from public.mova_appointments where id=payment.appointment_id for update;
  if p_event_type='checkout.session.expired' or p_payment_status<>'paid' then
    update public.mova_payments set status='failed',updated_at=now() where id=payment.id and status='pending';
    update public.mova_appointments set status='expired',updated_at=now() where id=appointment.id and status='pending_payment';
    update public.mova_booking_holds set status='expired' where appointment_id=appointment.id and status='active';
    update public.mova_paylinks set status='expired',updated_at=now() where provider_session_id=p_session_id and status='open';
    update public.mova_webhook_events set status='processed',processed_at=now() where id=event_row_id;
    return jsonb_build_object('expired',true);
  end if;
  if p_payment_intent_id is null or p_amount_total is null or p_payment_intent_id !~ '^pi_[A-Za-z0-9_]+$' or p_amount_total<>payment.amount_minor then
    update public.mova_webhook_events set status='failed' where id=event_row_id;
    raise exception using errcode='22023',message='STRIPE_PAYMENT_MISMATCH';
  end if;
  if payment.status in ('succeeded','partially_refunded','refunded') then
    update public.mova_webhook_events set status='ignored',processed_at=now() where id=event_row_id;
    return jsonb_build_object('ignored',true,'already_paid',true,'payment_id',payment.id);
  end if;
  if payment.checkout_kind='paylink' then
    if appointment.status not in ('confirmed','completed') then
      update public.mova_webhook_events set status='failed' where id=event_row_id;
      raise exception using errcode='22023',message='PAYLINK_APPOINTMENT_UNAVAILABLE';
    end if;
    update public.mova_payments set status='succeeded',provider_payment_id=p_payment_intent_id,provider_event_id=p_event_id,updated_at=now()
      where id=payment.id and status='pending';
    update public.mova_paylinks set status='paid',paid_payment_id=payment.id,updated_at=now()
      where provider_session_id=p_session_id and status='open';
    insert into public.mova_outbox_events(artist_business_id,aggregate_type,aggregate_id,event_type,payload,idempotency_key)
      values(payment.artist_business_id,'payment',payment.id,'payment.succeeded',jsonb_build_object('appointment_id',appointment.id,'checkout_kind','paylink'),'stripe:'||p_event_id||':payment')
      on conflict(idempotency_key) do nothing;
    update public.mova_webhook_events set status='processed',processed_at=now() where id=event_row_id;
    return jsonb_build_object('processed',true,'payment_id',payment.id,'checkout_kind','paylink');
  end if;
  if appointment.status<>'pending_payment' or not exists(select 1 from public.mova_booking_holds h where h.appointment_id=appointment.id and h.status='active' and h.expires_at>now()) then
    update public.mova_payments set status='succeeded',provider_payment_id=p_payment_intent_id,provider_event_id=p_event_id,updated_at=now()
      where id=payment.id and status='pending';
    update public.mova_paylinks set status='paid',paid_payment_id=payment.id,updated_at=now()
      where provider_session_id=p_session_id and status='open';
    insert into public.mova_payment_refunds(artist_business_id,payment_id,amount_minor,status,reason,idempotency_key)
      values(payment.artist_business_id,payment.id,payment.amount_minor,'pending','late_checkout_after_hold','stripe-late-refund:'||payment.id::text)
      on conflict(artist_business_id,idempotency_key) do nothing;
    insert into public.mova_background_jobs(job_type,artist_business_id,payload,idempotency_key)
      select 'stripe_refund',payment.artist_business_id,jsonb_build_object('refund_id',r.id,'payment_intent_id',p_payment_intent_id,
        'account_id',p_account_id,'livemode',payment.stripe_livemode,'amount_minor',r.amount_minor),'stripe-refund:'||r.id::text
      from public.mova_payment_refunds r where r.artist_business_id=payment.artist_business_id and r.idempotency_key='stripe-late-refund:'||payment.id::text
      on conflict(idempotency_key) do nothing;
    update public.mova_webhook_events set status='processed',processed_at=now() where id=event_row_id;
    return jsonb_build_object('late_payment_refund_queued',true,'payment_id',payment.id);
  end if;
  select * into location from public.mova_locations where id=appointment.location_id and artist_business_id=appointment.artist_business_id;
  target_status:=case when location.booking_mode='request' then 'pending_artist' else 'confirmed' end;
  update public.mova_payments set status='succeeded',provider_payment_id=p_payment_intent_id,provider_event_id=p_event_id,updated_at=now() where id=payment.id;
  update public.mova_paylinks set status='paid',paid_payment_id=payment.id,updated_at=now()
    where provider_session_id=p_session_id and status='open';
  update public.mova_appointments set status=target_status,deposit_due_minor=0,balance_due_minor=greatest(0,service_price_minor-payment.amount_minor),confirmed_at=case when target_status='confirmed' then now() else null end,updated_at=now() where id=appointment.id;
  update public.mova_booking_holds set status='consumed' where appointment_id=appointment.id and status='active';
  insert into public.mova_appointment_events(artist_business_id,appointment_id,from_status,to_status,actor_type,reason,idempotency_key)
  values(appointment.artist_business_id,appointment.id,'pending_payment',target_status,'provider','stripe_checkout_succeeded','stripe:'||p_event_id||':booking') on conflict(appointment_id,idempotency_key) do nothing;
  insert into public.mova_outbox_events(artist_business_id,aggregate_type,aggregate_id,event_type,payload,idempotency_key)
  values(appointment.artist_business_id,'appointment',appointment.id,'appointment.'||target_status,jsonb_build_object('client_locale',appointment.client_locale,'payment_id',payment.id),'stripe:'||p_event_id||':booking') on conflict(idempotency_key) do nothing;
  insert into public.mova_outbox_events(artist_business_id,aggregate_type,aggregate_id,event_type,payload,idempotency_key)
  values(appointment.artist_business_id,'payment',payment.id,'payment.succeeded',jsonb_build_object('appointment_id',appointment.id),'stripe:'||p_event_id||':payment') on conflict(idempotency_key) do nothing;
  update public.mova_webhook_events set status='processed',processed_at=now() where id=event_row_id;
  return jsonb_build_object('processed',true,'appointment_id',appointment.id,'payment_id',payment.id,'status',target_status);
end $$;

create or replace function public.mova_stripe_refund_webhook_apply(p_event_id text,p_refund_id text,p_status text,p_account_id text,p_livemode boolean)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare event_row_id uuid; refund public.mova_payment_refunds%rowtype; payment public.mova_payments%rowtype;
begin
  if p_livemode is null then raise exception using errcode='22023',message='STRIPE_EVENT_MODE_REQUIRED'; end if;
  if p_event_id is null or p_event_id !~ '^evt_[A-Za-z0-9_]+$' or p_refund_id is null or p_refund_id !~ '^re_[A-Za-z0-9_]+$'
    or p_status not in ('succeeded','pending','failed') then raise exception using errcode='22023',message='STRIPE_REFUND_EVENT_INVALID'; end if;
  insert into public.mova_webhook_events(provider,provider_event_id,event_type,payload,status)
    values('stripe',p_event_id,'refund.updated',jsonb_build_object('refund_id',p_refund_id,'status',p_status),'received')
    on conflict(provider,provider_event_id) do nothing returning id into event_row_id;
  if event_row_id is null then return jsonb_build_object('duplicate',true); end if;
  select * into refund from public.mova_payment_refunds where provider_refund_id=p_refund_id for update;
  if not found then update public.mova_webhook_events set status='ignored',processed_at=now() where id=event_row_id; return jsonb_build_object('ignored',true); end if;
  select * into payment from public.mova_payments where id=refund.payment_id and artist_business_id=refund.artist_business_id;
  if p_livemode is distinct from payment.stripe_livemode
    or p_account_id is null or p_account_id is distinct from payment.stripe_connected_account_id then
    update public.mova_webhook_events set status='failed' where id=event_row_id;
    raise exception using errcode='42501',message='STRIPE_ACCOUNT_MISMATCH';
  end if;
  update public.mova_payment_refunds set status=p_status where id=refund.id and status<>'succeeded';
  update public.mova_webhook_events set status='processed',processed_at=now() where id=event_row_id;
  return jsonb_build_object('processed',true,'refund_id',refund.id,'status',p_status);
end $$;

create or replace function public.mova_stripe_refund_prepare(p_artist_business_id uuid,p_payment_id uuid,p_amount_minor bigint,p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare payment public.mova_payments%rowtype; saved public.mova_payment_refunds%rowtype; reserved bigint;
begin
  if p_amount_minor is null or p_amount_minor<=0 or p_idempotency_key is null or length(p_idempotency_key) not between 8 and 200 then
    raise exception using errcode='22023',message='REFUND_REQUEST_INVALID';
  end if;
  select * into payment from public.mova_payments where id=p_payment_id and artist_business_id=p_artist_business_id for update;
  if not found or payment.provider<>'stripe' or payment.collector<>'mova_processed' or payment.provider_payment_id is null
    or payment.status not in ('succeeded','partially_refunded') then raise exception using errcode='22023',message='REFUND_PAYMENT_UNAVAILABLE'; end if;
  if payment.stripe_connected_account_id is null then raise exception using errcode='22023',message='STRIPE_ACCOUNT_NOT_READY'; end if;
  select * into saved from public.mova_payment_refunds where artist_business_id=payment.artist_business_id and idempotency_key=p_idempotency_key;
  if found then
    if saved.payment_id<>payment.id or saved.amount_minor<>p_amount_minor then raise exception using errcode='22023',message='REFUND_IDEMPOTENCY_MISMATCH'; end if;
    return jsonb_build_object('refund_id',saved.id,'payment_id',payment.id,'payment_intent_id',payment.provider_payment_id,
      'account_id',payment.stripe_connected_account_id,'livemode',payment.stripe_livemode,'amount_minor',saved.amount_minor,'status',saved.status,'idempotency_key',saved.idempotency_key);
  end if;
  select coalesce(sum(amount_minor),0) into reserved from public.mova_payment_refunds
    where artist_business_id=payment.artist_business_id and payment_id=payment.id and status in ('pending','succeeded');
  if reserved+p_amount_minor>payment.amount_minor then raise exception using errcode='22023',message='REFUND_AMOUNT_EXCEEDS_REMAINING'; end if;
  insert into public.mova_payment_refunds(artist_business_id,payment_id,amount_minor,status,reason,idempotency_key)
    values(payment.artist_business_id,payment.id,p_amount_minor,'pending','requested_by_artist',p_idempotency_key) returning * into saved;
  return jsonb_build_object('refund_id',saved.id,'payment_id',payment.id,'payment_intent_id',payment.provider_payment_id,
    'account_id',payment.stripe_connected_account_id,'livemode',payment.stripe_livemode,'amount_minor',saved.amount_minor,'status',saved.status,'idempotency_key',saved.idempotency_key);
end $$;

create or replace function public.mova_stripe_enqueue_processor_fee(p_payment_id uuid, p_payment_intent_id text, p_account_id text)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare payment public.mova_payments%rowtype;
begin
  if p_payment_intent_id !~ '^pi_[A-Za-z0-9_]+$' or p_account_id !~ '^acct_[A-Za-z0-9]+$' then raise exception using errcode = '22023', message = 'STRIPE_FEE_REQUEST_INVALID'; end if;
  select * into payment from public.mova_payments where id = p_payment_id;
  if not found or payment.provider <> 'stripe' or payment.collector <> 'mova_processed' then return false; end if;
  if p_account_id is distinct from payment.stripe_connected_account_id or p_payment_intent_id is distinct from payment.provider_payment_id then
    raise exception using errcode = '42501', message = 'STRIPE_ACCOUNT_MISMATCH';
  end if;
  insert into public.mova_background_jobs(job_type, artist_business_id, payload, idempotency_key)
  values ('stripe_processor_fee', payment.artist_business_id,
    jsonb_build_object('payment_id', payment.id, 'payment_intent_id', p_payment_intent_id, 'account_id', p_account_id, 'livemode', payment.stripe_livemode), 'stripe-fee:' || payment.id::text)
  on conflict (idempotency_key) do nothing;
  return true;
end $$;

-- The additive demo refresh also runs with a sandbox connection. Full resets keep their existing safeguards.
create or replace function public.mova_refresh_rooted_demo(p_force boolean default false)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  target constant uuid := 'e2500000-0000-4000-8000-000000000001';
  fixture_prefix constant text := 'rooted-demo-refresh:';
  now_at constant timestamptz := now();
  today constant date := (now_at at time zone 'America/New_York')::date;
  date_index constant date := date '2026-01-01';
  owner_id uuid;
  day date;
  fixture record;
  booking record;
  client public.mova_clients%rowtype;
  start_at timestamptz;
  end_at timestamptz;
  reserved_from timestamptz;
  reserved_until timestamptz;
  new_id uuid;
  request_id uuid;
  payment_id uuid;
  month_start constant date := date_trunc('month', today)::date;
  month_end constant date := (month_start + interval '1 month')::date;
  fixture_key text;
  fixture_status text;
  pending_count integer;
  appointment_count integer := 0;
  request_count integer := 0;
  completed_count integer := 0;
  review_count integer := 0;
  conversation_count integer := 0;
  result jsonb;
begin
  -- Manual and scheduled runs and the existing reset share the same lock.
  perform pg_advisory_xact_lock(hashtextextended('mova:rooted-beauty-demo-reset', 0));
  if not p_force and exists (
    select 1 from public.mova_rooted_demo_refresh_state
    where artist_business_id = target and (refreshed_at at time zone 'America/New_York')::date = today
  ) then
    return jsonb_build_object('status', 'already_refreshed');
  end if;

  select m.user_id into owner_id
  from public.mova_artist_businesses b
  join public.mova_artist_profiles p on p.artist_business_id = b.id
  join public.mova_artist_memberships m on m.artist_business_id = b.id and m.role = 'owner' and m.status = 'active'
  join auth.users u on u.id = m.user_id and u.email_confirmed_at is not null and u.deleted_at is null
  where b.id = target and b.name = 'Rooted Beauty' and b.business_number = 1
    and b.status = 'active' and p.handle = 'rooted-beauty'
    and (select count(*) from public.mova_artist_memberships
      where artist_business_id = target and role = 'owner' and status = 'active') = 1;
  if owner_id is null then return jsonb_build_object('status', 'demo_unavailable'); end if;

  if exists (select 1 from public.mova_billing_subscriptions where artist_business_id = target)
    or exists (select 1 from public.mova_stripe_connections where artist_business_id = target and livemode and stripe_account_id is not null)
    or exists (select 1 from public.mova_plan_trials where artist_business_id = target
      and started_at is not null and ended_at is null and released_at is null)
  then
    raise exception using errcode = '55000', message = 'DEMO_REFRESH_BILLING_CONNECTED';
  end if;

  insert into public.mova_business_plan_assignments as a (artist_business_id, plan_key, assignment_status, assignment_source)
  values (target, 'ai_growth', 'current', 'admin')
  on conflict (artist_business_id) do update
    set plan_key = excluded.plan_key, assignment_status = excluded.assignment_status,
        assignment_source = excluded.assignment_source, updated_at = now_at
    where (a.plan_key, a.assignment_status, a.assignment_source)
      is distinct from (excluded.plan_key, excluded.assignment_status, excluded.assignment_source);

  -- Synthetic clients have no contact endpoints, consents, or linked sign-ins.
  insert into public.mova_clients (id, artist_business_id, display_name, preferred_locale, marketing_opted_out, created_by)
  select md5(fixture_prefix || 'client:' || n)::uuid, target, name, locale, true, owner_id
  from (values
    (0, 'Camille Rivers', 'en-US'), (1, 'Brielle James', 'en-US'), (2, 'Lucía Santos', 'es-US'),
    (3, 'Sanaa Cole', 'en-US'), (4, 'Naomi Fields', 'en-US'), (5, 'Elena Rivera', 'es-US')
  ) as clients(n, name, locale)
  on conflict (id) do nothing;

  -- Lock the same location rows as booking creation. The refresh also checks
  -- the stylist's time across locations so it never fills a live commitment.
  perform 1 from public.mova_locations l
    where l.artist_business_id = target and l.is_active order by l.id for update;

  select count(*) into pending_count from public.mova_appointments a
    where a.artist_business_id = target and a.status = 'pending_artist'
      and a.idempotency_key like fixture_prefix || '%' and a.request_expires_at > now_at;

  for fixture in
    select today + delta as local_day, false as is_request from generate_series(-14, 7) delta
    union all select today + delta, true from generate_series(1, 7) delta
    order by is_request, local_day
  loop
    day := fixture.local_day;
    if fixture.is_request and pending_count >= 2 then continue; end if;
    fixture_key := fixture_prefix || case when fixture.is_request then 'request:' else 'visit:' end || day::text;
    if exists (select 1 from public.mova_appointments a where a.artist_business_id = target and a.idempotency_key = fixture_key)
      then continue; end if;

    select c.* into client from public.mova_clients c
    where c.id = md5(fixture_prefix || 'client:' || mod(abs(day - date_index) + case when fixture.is_request then 3 else 0 end, 6))::uuid
      and c.artist_business_id = target and c.email is null and c.phone is null;
    if not found then continue; end if;

    -- Try a few times during working hours. Leave the day alone when there is
    -- no room, the location is closed, or no active service is offered.
    for booking in
      select l.id as location_id, l.payment_collector, l.time_zone, s.id as service_id, s.name,
        coalesce(sl.duration_minutes_override, s.duration_minutes) + s.buffer_minutes as duration,
        coalesce(sl.price_minor_override, s.base_price_minor) as price,
        coalesce(p.buffer_before_minutes, 0) as before_minutes, coalesce(p.buffer_after_minutes, 0) as after_minutes,
        coalesce(p.lead_time_minutes, 60) as lead_minutes, coalesce(p.booking_horizon_days, 60) as horizon_days,
        times.local_time
      from public.mova_locations l
      left join public.mova_location_policies p on p.location_id = l.id
      join public.mova_services s on s.artist_business_id = l.artist_business_id and s.status = 'active'
      left join public.mova_service_locations sl on sl.location_id = l.id and sl.service_id = s.id
      cross join (values (time '10:30'), (time '12:30'), (time '14:30'), (time '15:30')) as times(local_time)
      where l.artist_business_id = target and l.is_active
        and (s.location_assignment_mode = 'all' or sl.service_id is not null)
        and s.id in ('e2500000-0000-4000-8000-000000000201', 'e2500000-0000-4000-8000-000000000202',
                     'e2500000-0000-4000-8000-000000000203', 'e2500000-0000-4000-8000-000000000204')
        and (not fixture.is_request or l.booking_mode = 'request')
        and (l.calendar_ownership = 'mova' or fixture.is_request)
      order by (l.booking_mode <> case when fixture.is_request or mod(day - date_index, 3) = 0 then 'request' else 'instant' end),
        md5(s.id::text || day::text), times.local_time, l.id
    loop
      start_at := (day + booking.local_time) at time zone booking.time_zone;
      end_at := start_at + make_interval(mins => booking.duration);
      reserved_from := start_at - make_interval(mins => booking.before_minutes);
      reserved_until := end_at + make_interval(mins => booking.after_minutes);

      if (day >= today and (start_at <= now_at + make_interval(mins => booking.lead_minutes)
          or day > today + booking.horizon_days))
        or (fixture.is_request and start_at <= now_at + interval '4 hours')
        or not public.mova_location_window_is_open(booking.location_id, start_at, end_at)
        or exists (select 1 from public.mova_appointments a where a.artist_business_id = target
          and a.status in ('pending_payment', 'pending_artist', 'confirmed', 'completed')
          and a.starts_at - make_interval(mins => a.buffer_before_minutes) < reserved_until
          and a.ends_at + make_interval(mins => a.buffer_after_minutes) > reserved_from)
        or exists (select 1 from public.mova_availability_blocks b where b.artist_business_id = target
          and b.starts_at < reserved_until and b.ends_at > reserved_from)
        or exists (select 1 from public.mova_booking_holds h where h.artist_business_id = target
          and h.status = 'active' and h.expires_at > now_at and h.starts_at < reserved_until and h.ends_at > reserved_from)
      then continue; end if;

      fixture_status := case when fixture.is_request then 'pending_artist' when day >= today then 'confirmed'
        when mod(day - date_index, 11) = 0 then 'no_show' else 'completed' end;
      insert into public.mova_appointments (
        artist_business_id, location_id, service_id, client_id, source, status, starts_at, ends_at,
        buffer_before_minutes, buffer_after_minutes, service_name_snapshot, service_price_minor, balance_due_minor,
        client_name, client_locale, request_expires_at, manage_token_hash, idempotency_key, confirmed_at, created_at, updated_at
      ) values (
        target, booking.location_id, booking.service_id, client.id, case when fixture.is_request then 'showcase' else 'artist' end,
        fixture_status, start_at, end_at, booking.before_minutes, booking.after_minutes, booking.name, booking.price, booking.price,
        client.display_name, client.preferred_locale,
        case when fixture.is_request then least(now_at + interval '48 hours', start_at - interval '2 hours') end,
        sha256(convert_to(gen_random_uuid()::text, 'UTF8')), fixture_key,
        case when not fixture.is_request then least(now_at, start_at - interval '1 day') end,
        least(now_at, start_at - interval '1 day'), least(now_at, start_at - interval '1 day')
      ) returning id into new_id;

      insert into public.mova_appointment_services (
        artist_business_id, appointment_id, service_id, position, service_name_snapshot,
        duration_minutes_snapshot, price_minor_snapshot, deposit_type_snapshot, deposit_value_snapshot, deposit_due_minor_snapshot
      ) values (target, new_id, booking.service_id, 1, booking.name, booking.duration, booking.price, 'none', 0, 0);

      insert into public.mova_appointment_events (artist_business_id, appointment_id, to_status, actor_type, reason, idempotency_key, occurred_at)
      values (target, new_id, fixture_status, 'worker', 'demo_seed_initial_state', fixture_key,
        case when fixture_status in ('completed', 'no_show') then end_at else now_at end);
      appointment_count := appointment_count + 1;
      if fixture.is_request then
        pending_count := pending_count + 1;
        request_count := request_count + 1;
      end if;
      exit;
    end loop;
  end loop;

  -- Settle untouched generated visits after they end. A stylist's edits,
  -- status changes, or payments win over automation.
  for booking in
    with settled as (
      update public.mova_appointments a set status = 'completed'
      where a.artist_business_id = target and a.idempotency_key like fixture_prefix || 'visit:%'
        and a.status = 'confirmed' and a.ends_at < now_at and a.created_at = a.updated_at
        and not exists (select 1 from public.mova_appointment_events e where e.appointment_id = a.id
          and e.idempotency_key <> a.idempotency_key)
      returning a.id, a.ends_at, a.idempotency_key
    )
    select * from settled
  loop
    insert into public.mova_appointment_events (artist_business_id, appointment_id, from_status, to_status, actor_type, reason, idempotency_key, occurred_at)
    values (target, booking.id, 'confirmed', 'completed', 'worker', 'demo_visit_completed', booking.idempotency_key || ':completed', booking.ends_at);
    completed_count := completed_count + 1;
  end loop;

  for booking in
    select a.*, l.payment_collector, (a.starts_at at time zone 'America/New_York')::date as local_day
    from public.mova_appointments a join public.mova_locations l on l.id = a.location_id
    where a.artist_business_id = target and a.idempotency_key like fixture_prefix || 'visit:%'
      and a.status = 'completed' and a.ends_at >= (today - 14)::timestamp at time zone 'America/New_York'
      and not exists (select 1 from public.mova_appointment_events e where e.appointment_id = a.id
        and e.idempotency_key not in (a.idempotency_key, a.idempotency_key || ':completed'))
    order by a.starts_at
    for update of a
  loop
    if booking.service_price_minor > 0 and not exists (
      select 1 from public.mova_payments p where p.appointment_id = booking.id
    ) then
      -- Record fictional cash or salon activity directly. No provider call,
      -- processor identifiers, customer payment method, or platform fees.
      insert into public.mova_payments (artist_business_id, appointment_id, method, collector, status, amount_minor,
        idempotency_key, created_by, created_at)
      values (target, booking.id, case when booking.payment_collector = 'salon' then 'salon_collected' else 'cash' end,
        booking.payment_collector, 'succeeded', booking.service_price_minor,
        'rooted-demo-payment-refresh-' || booking.id, owner_id, booking.ends_at)
      returning id into payment_id;
      insert into public.mova_payment_ledger (artist_business_id, appointment_id, payment_id, category, amount_minor, currency, idempotency_key, created_at)
      values (target, booking.id, payment_id, case when booking.payment_collector = 'salon' then 'collected_salon' else 'recorded_artist' end,
        booking.service_price_minor, 'USD', 'payment:' || payment_id, booking.ends_at);
    end if;

    if mod(booking.local_day - date_index, 5) = 0 then
      insert into public.mova_visit_notes (
        artist_business_id, client_id, appointment_id, what_was_done, for_next_time, created_by, created_at
      ) values (target, booking.client_id, booking.id, booking.service_name_snapshot || ' completed.',
        'Check how the style held up and review the at-home care routine.', owner_id, booking.ends_at)
      on conflict (appointment_id) do nothing;
    end if;

    if mod(booking.local_day - date_index, 3) = 0 then
      request_id := null;
      insert into public.mova_review_requests (artist_business_id, appointment_id, token_hash, status, expires_at, created_at, used_at)
      values (target, booking.id, sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'used',
        booking.ends_at + interval '30 days', booking.ends_at, booking.ends_at)
      on conflict (appointment_id) do nothing returning id into request_id;
      if request_id is not null then
        insert into public.mova_reviews (artist_business_id, appointment_id, request_id, rating, tags, body,
          display_name, locale, moderation_status, public_display_enabled, created_at, updated_at)
        values (target, booking.id, request_id, case when mod(booking.local_day - date_index, 2) = 0 then 5 else 4 end,
          array['listened_to_me', 'great_results'],
          case when booking.client_locale = 'es-US' then 'Me explicó cómo cuidar mi cabello entre visitas. Salí feliz con el resultado.'
            when mod(booking.local_day - date_index, 2) = 0 then 'My hair feels wonderful. I appreciated the tips for keeping the style fresh.'
            else 'A relaxed visit with a finish I loved. It was easy to find a time that worked.' end,
          left(booking.client_name, 80), booking.client_locale, 'approved', false, booking.ends_at, booking.ends_at);
        review_count := review_count + 1;
      end if;
    end if;
  end loop;

  -- Recent traffic belongs only to the stylist's own Reports, with stable event keys.
  insert into public.mova_profile_traffic_events (artist_business_id, event_type, source, event_key, occurred_at)
  select target, event.event_type, event.source, md5(fixture_prefix || 'traffic:' || d::date || ':' || event.seed)::uuid,
    (d::date + time '13:00') at time zone 'America/New_York'
  from generate_series((today - 14)::timestamp, (today - 1)::timestamp, interval '1 day') d
  cross join (values (1, 'page_view', 'instagram'), (2, 'page_view', 'direct'), (3, 'page_view', 'google'),
    (4, 'qr_scan', 'qr'), (5, 'booking_started', 'instagram'), (6, 'booking_completed', 'instagram')) event(seed, event_type, source)
  where event.seed <= 3 + mod(abs(d::date - date_index), 4)
  on conflict (artist_business_id, event_key) do nothing;

  -- Two inbox examples per week, with no external channel, model call or outbound message.
  for fixture in select * from (values
    (0, 'handled', 'How long should I plan to be there for a silk press?'),
    (1, 'needs_you', 'Could you quote a protective style for shoulder-length natural hair?')
  ) as threads(seed, status, message)
  loop
    fixture_key := fixture_prefix || 'chat:' || to_char(today, 'IYYY-IW') || ':' || fixture.seed;
    select c.* into client from public.mova_clients c
    where c.id = md5(fixture_prefix || 'client:' || fixture.seed)::uuid and c.artist_business_id = target;
    if not found then continue; end if;
    new_id := null;
    insert into public.mova_conversations (artist_business_id, channel, external_thread_id, client_id, locale, status, ai_enabled, last_message_at)
    values (target, 'web_chat', fixture_key, client.id, 'en-US', fixture.status, false, now_at)
    on conflict (artist_business_id, channel, external_thread_id) do nothing returning id into new_id;
    if new_id is null then continue; end if;
    insert into public.mova_messages (artist_business_id, client_id, conversation_id, direction, channel, purpose, origin, body, status, idempotency_key)
    values (target, client.id, new_id, 'inbound', 'web_chat', 'transactional', 'system', fixture.message, 'received', fixture_key);
    if fixture.status = 'needs_you' then
      insert into public.mova_handoffs (artist_business_id, conversation_id, type, status, summary)
      values (target, new_id, 'quote', 'open', 'Client asks about pricing for a shoulder-length protective style.');
      insert into public.mova_quote_requests (artist_business_id, conversation_id, client_id, service_category, details)
      values (target, new_id, client.id, 'Protective style', '{"goal":"Shoulder-length protective style","availability":"Weekends","demo_fixture":true}');
    end if;
    conversation_count := conversation_count + 1;
  end loop;

  perform public.mova_reports_refresh_daily(target, d::date)
    from generate_series((today - 14)::timestamp, today::timestamp, interval '1 day') d;

  -- Keep the Revenue Center tied to this month's demo appointments. Capacity
  -- and conversion are illustrative assumptions, as in the original seed.
  with activity as (
    select coalesce(sum(a.service_price_minor) filter (where a.status in ('confirmed', 'completed')
      and (a.starts_at at time zone 'America/New_York')::date >= month_start
      and (a.starts_at at time zone 'America/New_York')::date < month_end), 0)::bigint as booked,
      coalesce(round(avg(a.service_price_minor) filter (where a.status = 'completed'
        and (a.starts_at at time zone 'America/New_York')::date >= today - 28)), 9000)::bigint as ticket
    from public.mova_appointments a where a.artist_business_id = target
      and a.idempotency_key like fixture_prefix || '%'
  ), history as (
    select coalesce(array_agg(amount order by month), '{}'::bigint[]) as amounts
    from (
      select date_trunc('month', a.starts_at at time zone 'America/New_York') as month,
        sum(a.service_price_minor)::bigint as amount
      from public.mova_appointments a where a.artist_business_id = target and a.status = 'completed'
        and (a.starts_at at time zone 'America/New_York')::date >= (month_start - interval '3 months')::date
        and (a.starts_at at time zone 'America/New_York')::date < month_start
      group by 1
    ) months
  ), forecast as (
    select activity.*, history.amounts, (month_end - today - 1) * 2 as hours,
      (select count(*) from public.mova_growth_opportunities g
        where g.artist_business_id = target and g.status = 'due' and g.next_due_at < month_end::timestamp at time zone 'America/New_York') as due
    from activity cross join history
  )
  insert into public.mova_forecasts (
    artist_business_id, period_start, period_end, booked_minor, likely_minor, likely_low_minor,
    likely_high_minor, usual_minor, inputs, method_version, computed_at
  )
  select target, month_start, month_end, booked,
    booked + round((hours * 0.45 + due * 0.25) * ticket)::bigint,
    booked + round(hours * 0.30 * ticket)::bigint + round(due * 0.15 * ticket)::bigint,
    booked + round(hours * 0.60 * ticket)::bigint + round(due * 0.35 * ticket)::bigint,
    case when cardinality(amounts) = 3 then (select round(avg(amount)) from unnest(amounts) amount)::bigint end,
    jsonb_build_object('bookedMinor', booked, 'remainingHours', array[hours], 'fillRates', array[0.45],
      'avgTicketPerHourMinor', array[ticket], 'openLowMinor', round(hours * 0.30 * ticket),
      'openHighMinor', round(hours * 0.60 * ticket), 'dueClients', due, 'rebookConversion', 0.25, 'averageTicketMinor', ticket,
      'rebookLowMinor', round(due * 0.15 * ticket), 'rebookHighMinor', round(due * 0.35 * ticket), 'usualMonthsMinor', amounts),
    'rooted-demo-refresh-v1', now_at
  from forecast
  on conflict (artist_business_id, period_start, method_version) do update
    set booked_minor = excluded.booked_minor, likely_minor = excluded.likely_minor,
        likely_low_minor = excluded.likely_low_minor, likely_high_minor = excluded.likely_high_minor,
        usual_minor = excluded.usual_minor, inputs = excluded.inputs, computed_at = excluded.computed_at;

  result := jsonb_build_object('status', 'refreshed', 'refreshed_at', now_at,
    'appointments', appointment_count, 'requests', request_count, 'completed', completed_count,
    'reviews', review_count, 'conversations', conversation_count);
  insert into public.mova_rooted_demo_refresh_state (artist_business_id, refreshed_at, result)
  values (target, now_at, result)
  on conflict (artist_business_id) do update set refreshed_at = excluded.refreshed_at, result = excluded.result;
  return result;
end
$$;
