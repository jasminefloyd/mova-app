import { stripeConnectConfig } from '../_shared/stripe-connect-routing.ts';
import { withSystemRequestLogging } from '../_shared/system-log.ts';
import { corsHeaders, respond, serviceClient } from '../_shared/booking.ts';
import { handleStripeWebhook, type StripeWebhookDb } from '../_shared/stripe-webhook.ts';

Deno.serve(withSystemRequestLogging('stripe-webhook', async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return respond({ code: 'METHOD_NOT_ALLOWED' }, 405);
  const mode = new URL(request.url).searchParams.get('mode') ?? 'test';
  if (mode !== 'test' && mode !== 'live') return respond({ code: 'INVALID_STRIPE_WEBHOOK_MODE' }, 400);
  const { webhook: secret } = stripeConnectConfig(mode);
  if (!secret?.startsWith('whsec_')) return respond({ code: 'STRIPE_WEBHOOK_NOT_CONFIGURED' }, 503);
  const raw = await request.text();
  const result = await handleStripeWebhook(raw, request.headers.get('stripe-signature') ?? '', secret, serviceClient() as unknown as StripeWebhookDb, undefined, mode === 'live');
  return respond(result.body, result.status);
}));
