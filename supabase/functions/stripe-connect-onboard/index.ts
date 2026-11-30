import { withSystemRequestLogging, loggedProviderFetch } from '../_shared/system-log.ts';
import { artistClient, corsHeaders, respond, serviceClient } from '../_shared/booking.ts';
import { stripeBookingMode, stripeConnectClient, stripeConnectConfig, stripeConnectMode } from '../_shared/stripe-connect-routing.ts';
import { summarizePayouts } from '../_shared/providers/stripe/payouts.ts';

const hex = (bytes: Uint8Array) => [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
const digest = async (value: string) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))));
function connectReturn(path: unknown, result: 'connected' | 'cancelled') {
  const base = (Deno.env.get('PUBLIC_BASE_URL') ?? 'https://mova-beauty.co').replace(/\/$/, '');
  const returnPath = typeof path === 'string' && path.startsWith('/') && !path.startsWith('//') ? path : '/settings/payments';
  const returnUrl = new URL(returnPath, `${base}/`);
  if (returnUrl.origin !== new URL(base).origin) return respond({ code: 'STRIPE_RETURN_PATH_INVALID' }, 400);
  returnUrl.searchParams.set('stripe', result);
  return Response.redirect(returnUrl.toString(), 303);
}

Deno.serve(withSystemRequestLogging('stripe-connect-onboard', async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const stripeFetch = loggedProviderFetch(request, 'stripe');
  const db = serviceClient();

  if (request.method === 'GET') {
    const url = new URL(request.url);
    const code = url.searchParams.get('code');
    const cancelled = url.searchParams.has('error');
    const state = url.searchParams.get('state');
    if ((!code && !cancelled) || !state || state.length < 32 || state.length > 256) return respond({ code: 'STRIPE_OAUTH_CALLBACK_INVALID' }, 422);
    const stateHash = await digest(state);
    const { data: stateRow, error: stateError } = await db.from('mova_stripe_oauth_states')
      .select('id,artist_business_id,return_path,expires_at,consumed_at,livemode').eq('state_hash', stateHash).maybeSingle();
    if (stateError || !stateRow || stateRow.consumed_at || Date.parse(stateRow.expires_at) <= Date.now()) return respond({ code: 'STRIPE_OAUTH_STATE_INVALID' }, 400);
    const mode = stateRow.livemode === true ? 'live' : 'test';
    if (mode !== await stripeConnectMode(db, stateRow.artist_business_id)) return respond({ code: 'STRIPE_CONNECT_UNAVAILABLE' }, 409);
    const { clientId } = stripeConnectConfig(mode);
    const stripe = await stripeConnectClient(mode, stripeFetch, true).catch(() => null);
    if (!clientId || !stripe) return respond({ code: 'STRIPE_CONNECT_CONFIGURATION_MISSING' }, 503);
    const { data: consumed, error: consumeError } = await db.from('mova_stripe_oauth_states')
      .update({ consumed_at: new Date().toISOString() }).eq('id', stateRow.id).is('consumed_at', null).select('id').maybeSingle();
    if (consumeError || !consumed) return respond({ code: 'STRIPE_OAUTH_STATE_INVALID' }, 400);
    if (cancelled || !code) return connectReturn(stateRow.return_path, 'cancelled');
    try {
      const connected = await stripe.exchangeConnectCode(code, clientId);
      const accountId = String(connected.stripe_user_id);
      if (connected.livemode !== stateRow.livemode) return respond({ code: 'STRIPE_ACCOUNT_MODE_MISMATCH' }, 400);
      const account = await stripe.retrieveConnectedAccount(accountId);
      const controller = account.controller as { fees?: { payer?: string } } | undefined;
      if (account.type !== 'standard' || (controller?.fees?.payer && controller.fees.payer !== 'account')) {
        return respond({ code: 'STRIPE_ACCOUNT_FEE_PAYER_INVALID' }, 422);
      }
      const { error } = await db.rpc('mova_stripe_store_connection', {
        p_business_id: stateRow.artist_business_id, p_livemode: stateRow.livemode, p_account_id: accountId,
        p_charges_enabled: account.charges_enabled === true, p_payouts_enabled: account.payouts_enabled === true,
        p_details_submitted: account.details_submitted === true,
      });
      if (error) return respond({ code: 'STRIPE_CONNECTION_SAVE_FAILED' }, 500);
      return connectReturn(stateRow.return_path, 'connected');
    } catch {
      return respond({ code: 'STRIPE_OAUTH_EXCHANGE_FAILED' }, 502);
    }
  }

  if (request.method !== 'POST') return respond({ code: 'METHOD_NOT_ALLOWED' }, 405);
  const actor = await artistClient(request);
  if (!actor) return respond({ code: 'UNAUTHENTICATED' }, 401);
  const body = await request.json().catch(() => ({}));
  const mode = await stripeConnectMode(db, actor.businessId);
  const config = mode ? stripeConnectConfig(mode) : null;
  const available = !!(config?.key && config.webhook && config.clientId && config.redirectUri);
  if (body.action === 'start') {
    if (!mode || !available || !config.clientId || !config.redirectUri) return respond({ code: 'STRIPE_CONNECT_CONFIGURATION_MISSING' }, 503);
    const stripe = await stripeConnectClient(mode, stripeFetch, true).catch(() => null);
    if (!stripe) return respond({ code: 'STRIPE_CONNECT_CONFIGURATION_MISSING' }, 503);
    const returnPath = typeof body.return_path === 'string' && body.return_path.startsWith('/') && !body.return_path.startsWith('//') ? body.return_path : '/settings/payments';
    const state = hex(crypto.getRandomValues(new Uint8Array(32)));
    const { error } = await db.from('mova_stripe_oauth_states').insert({
      artist_business_id: actor.businessId, state_hash: await digest(state), return_path: returnPath, livemode: mode === 'live',
      expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
    });
    if (error) return respond({ code: 'STRIPE_CONNECT_START_FAILED' }, 500);
    return respond({ authorization_url: stripe.createConnectAuthorizationUrl(config.clientId, config.redirectUri, state) });
  }
  if (body.action === 'status') {
    const empty = { connected: null, payouts: null, next_payout: null, dashboard_url: null, test_mode: mode === 'test', available, card_payments_available: false };
    if (!mode) return respond(empty);
    const { data, error } = await db.from('mova_stripe_connections').select('stripe_account_id,account_type,status,charges_enabled,payouts_enabled,details_submitted,last_checked_at,created_at')
      .eq('artist_business_id', actor.businessId).eq('livemode', mode === 'live').maybeSingle();
    if (error) return respond({ code: 'STRIPE_CONNECTION_READ_FAILED' }, 500);
    if (!data || data.status === 'disconnected') return respond(empty);
    const { stripe_account_id: accountId, created_at: connectedAt, ...rest } = data;
    const connected = { ...rest, connected_at: connectedAt };
    const stripe = await stripeConnectClient(mode, stripeFetch).catch(() => null);
    let payouts = null;
    let nextPayout = null;
    if (!stripe) return respond({ ...empty, connected: { ...connected, status: 'pending', charges_enabled: false }, status_unavailable: true });
    let dashboardUrl: string | null = mode === 'test' ? 'https://dashboard.stripe.com/test/dashboard' : 'https://dashboard.stripe.com/';
    if (accountId) {
      try {
        const account = await stripe.retrieveConnectedAccount(accountId);
        connected.charges_enabled = account.charges_enabled === true;
        connected.payouts_enabled = account.payouts_enabled === true;
        connected.details_submitted = account.details_submitted === true;
        connected.status = connected.charges_enabled ? 'active' : 'pending';
        payouts = summarizePayouts(account);
        await db.from('mova_stripe_connections').update({
          charges_enabled: connected.charges_enabled, payouts_enabled: connected.payouts_enabled,
          details_submitted: connected.details_submitted, status: connected.status, last_checked_at: new Date().toISOString(),
        }).eq('artist_business_id', actor.businessId).eq('stripe_account_id', accountId).eq('livemode', mode === 'live').neq('status', 'disconnected');
      } catch {
        return respond({ ...empty, connected: { ...connected, status: 'pending', charges_enabled: false }, status_unavailable: true });
      }
      // Task 3.2: payout bank and schedule are read from Stripe, never stored or edited in Mova.
      // Connections › Stripe (CN3): the next payout, read live from Stripe and never stored.
      try { nextPayout = await stripe.retrieveNextPayout(accountId); } catch { nextPayout = null; }
      if (data.account_type === 'express') {
        try { dashboardUrl = await stripe.createExpressLoginLink(accountId); } catch { dashboardUrl = null; }
      }
    }
    return respond({ ...empty, connected, payouts, next_payout: nextPayout, dashboard_url: dashboardUrl, card_payments_available: !!await stripeBookingMode(db, actor.businessId) });
  }
  // Connections › Stripe (CN3): disconnect. Card payments, pay links and deposits stop; recorded payments
  // and past payouts are untouched.
  if (body.action === 'disconnect') {
    const { data, error } = await db.from('mova_stripe_connections').select('stripe_account_id,status,livemode').eq('artist_business_id', actor.businessId).maybeSingle();
    if (error) return respond({ code: 'STRIPE_CONNECTION_READ_FAILED' }, 500);
    if (!data?.stripe_account_id || data.status === 'disconnected') return respond({ disconnected: true });
    // Keep authorization in Stripe for existing refunds and reconciliation. A stylist can revoke it at Stripe.
    const { error: saveError } = await db.from('mova_stripe_connections').update({
      status: 'disconnected', charges_enabled: false, payouts_enabled: false, updated_at: new Date().toISOString(),
    }).eq('artist_business_id', actor.businessId).eq('stripe_account_id', data.stripe_account_id).eq('livemode', data.livemode);
    if (saveError) return respond({ code: 'STRIPE_CONNECTION_SAVE_FAILED' }, 500);
    return respond({ disconnected: true });
  }
  return respond({ code: 'INVALID_ACTION' }, 422);
}));
