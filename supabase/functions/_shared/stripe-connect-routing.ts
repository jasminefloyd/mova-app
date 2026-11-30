import type { serviceClient } from './booking.ts';
import { retrieveStripePlatformAccountId, StripeConnectClient, type StripeConnectMode } from './providers/stripe/client.ts';

type Db = ReturnType<typeof serviceClient>;
const env = (name: string) => Deno.env.get(name)?.trim() || undefined;

export function stripeConnectConfig(mode: StripeConnectMode) {
  const prefix = mode === 'live' ? 'STRIPE_CONNECT_LIVE_' : 'STRIPE_CONNECT_TEST_';
  const legacy = (name: string) => mode === 'test' ? env(name) : undefined;
  const candidateKey = env(prefix + 'SECRET_KEY') ?? legacy('STRIPE_SECRET_KEY');
  const candidateWebhook = env(prefix + 'WEBHOOK_SECRET') ?? legacy('STRIPE_WEBHOOK_SECRET');
  const candidateClientId = env(prefix + 'CLIENT_ID') ?? legacy('STRIPE_CONNECT_CLIENT_ID');
  const candidateRedirect = env(prefix + 'REDIRECT_URI') ?? legacy('STRIPE_CONNECT_REDIRECT_URI');
  return {
    key: candidateKey?.startsWith(`sk_${mode}_`) ? candidateKey : undefined,
    webhook: candidateWebhook?.startsWith('whsec_') ? candidateWebhook : undefined,
    clientId: candidateClientId && /^ca_[A-Za-z0-9]+$/.test(candidateClientId) ? candidateClientId : undefined,
    redirectUri: candidateRedirect?.startsWith('https://') ? candidateRedirect : undefined,
  };
}

export function liveConnectAllowed(businessId: string) {
  if (env('MOVA_STRIPE_CONNECT_LIVE_ENABLED') !== 'true') return false;
  const pilot = env('MOVA_STRIPE_CONNECT_LIVE_PILOT_BUSINESS_ID');
  return !pilot || pilot === businessId;
}

export async function stripeConnectMode(db: Db, businessId: string): Promise<StripeConnectMode | null> {
  const { data, error } = await db.rpc('mova_stripe_connect_route', { p_business_id: businessId });
  if (error) throw new Error('STRIPE_CONNECT_ROUTE_UNAVAILABLE');
  if (data === 'test') return 'test';
  return data === 'live' && liveConnectAllowed(businessId) ? 'live' : null;
}

function livePlatformConfig() {
  const account = env('STRIPE_CONNECT_LIVE_PLATFORM_ACCOUNT_ID');
  const billingKey = env('STRIPE_API_KEY');
  return account && /^acct_[A-Za-z0-9]+$/.test(account) && billingKey && /^(sk|rk)_live_/.test(billingKey) ? { account, billingKey } : null;
}

export async function stripeBookingMode(db: Db, businessId: string): Promise<StripeConnectMode | null> {
  const mode = await stripeConnectMode(db, businessId);
  if (!mode) return null;
  const config = stripeConnectConfig(mode);
  if (!config.key || !config.webhook || (mode === 'live' && !livePlatformConfig())) return null;
  const { data, error } = await db.from('mova_stripe_connections').select('artist_business_id')
    .eq('artist_business_id', businessId).eq('livemode', mode === 'live').eq('status', 'active').eq('charges_enabled', true).maybeSingle();
  if (error) throw new Error('STRIPE_CONNECTION_READ_FAILED');
  if (!data) return null;
  if (mode === 'live' && !await stripeConnectClient(mode).catch(() => null)) return null;
  return mode;
}

let verifiedPlatform: { key: string; billingKey: string; account: string; expires: number } | undefined;

export async function stripeConnectClient(mode: StripeConnectMode, fetcher: typeof fetch = fetch, forNewPayments = false) {
  const config = stripeConnectConfig(mode);
  if (!config.key || (forNewPayments && !config.webhook)) throw new Error('STRIPE_CONNECT_CONFIGURATION_MISSING');
  const client = new StripeConnectClient(config.key, fetcher, mode);
  if (mode === 'live') {
    const platform = livePlatformConfig();
    if (!platform) throw new Error('STRIPE_CONNECT_PLATFORM_NOT_CONFIGURED');
    if (verifiedPlatform?.key !== config.key || verifiedPlatform.billingKey !== platform.billingKey
      || verifiedPlatform.account !== platform.account || verifiedPlatform.expires <= Date.now()) {
      const accounts = await Promise.all([
        retrieveStripePlatformAccountId(config.key, fetcher),
        retrieveStripePlatformAccountId(platform.billingKey, fetcher),
      ]);
      if (accounts.some(id => id !== platform.account)) throw new Error('STRIPE_CONNECT_PLATFORM_MISMATCH');
      verifiedPlatform = { ...platform, key: config.key, expires: Date.now() + 300_000 };
    }
  }
  return client;
}
