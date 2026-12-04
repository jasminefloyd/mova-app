import { marketingEmailConfig, marketingSenderAddress, marketingUnsubscribeToken, renderMarketingEmail } from './marketing-email.ts';

Deno.test('marketing is gated and Resend receives a stylist sender and one-click unsubscribe headers', async () => {
  const settings: Record<string, string> = {
    MOVA_MARKETING_LIVE_EMAIL: 'true', MOVA_EMAIL_PROVIDER: 'resend',
    MOVA_MARKETING_EMAIL_FROM_DOMAIN: 'mova.co', MOVA_EMAIL_POSTAL_ADDRESS: '100 Sample St, Suite 2',
    MOVA_MARKETING_UNSUBSCRIBE_SECRET: 'qa-only-synthetic-secret-at-least-32-bytes',
    SUPABASE_URL: 'https://supabase.example.invalid', RESEND_WEBHOOK_SECRET: 'synthetic',
    RESEND_API_KEY: 're_CampaignTest00000001',
  };
  const env = (name: string) => settings[name];
  if (marketingSenderAddress('hello', 'mova.co') || marketingSenderAddress('-not-valid', 'mova.co')
    || marketingSenderAddress('rooted-beauty', 'mova.co') !== 'rooted-beauty@mova.co') {
    throw new Error('Marketing must use a valid profile address distinct from the system sender');
  }
  if (marketingEmailConfig(name => name === 'MOVA_EMAIL_POSTAL_ADDRESS' ? undefined : env(name))) {
    throw new Error('Marketing allowed without a mailing address');
  }
  if (marketingEmailConfig(name => name === 'MOVA_MARKETING_EMAIL_FROM_DOMAIN' ? undefined : env(name))) {
    throw new Error('Marketing allowed without its own domain');
  }
  const token = await marketingUnsubscribeToken(settings.MOVA_MARKETING_UNSUBSCRIBE_SECRET, 'delivery-test');
  if (!/^[a-f0-9]{64}$/.test(token) || token !== await marketingUnsubscribeToken(settings.MOVA_MARKETING_UNSUBSCRIBE_SECRET, 'delivery-test')) {
    throw new Error('Unsubscribe token is not stable on retry');
  }
  const oneClickUrl = `https://supabase.example.invalid/functions/v1/email-unsubscribe?token=${token}`;
  const unsubscribeUrl = `https://mova.example.invalid/unsubscribe/${token}?type=marketing`;
  const email = renderMarketingEmail({
    subject: 'An opening', body: 'Hi {first name}! <img src=x>', name: 'Jasmine Floyd', business: 'Rooted Beauty',
    postalAddress: settings.MOVA_EMAIL_POSTAL_ADDRESS, bookingUrl: 'https://mova.example.invalid/a/rooted-beauty/book',
    unsubscribeUrl, oneClickUrl, spanish: false,
  });
  if (!email.text.includes('Hi Jasmine') || email.html.includes('<img') || !email.text.includes(unsubscribeUrl) || !email.text.includes(settings.MOVA_EMAIL_POSTAL_ADDRESS)) {
    throw new Error('Unsafe or incomplete marketing email');
  }
  const provider = marketingEmailConfig(env, async (_input, init) => {
    const request = init as { body?: string; headers?: Record<string, string> } | undefined;
    const body = JSON.parse(String(request?.body));
    if (body.from !== 'Rooted Beauty <rooted-beauty@mova.co>' || body.reply_to !== 'owner@example.invalid') throw new Error('Wrong sender');
    if (body.headers['List-Unsubscribe'] !== `<${oneClickUrl}>` || body.headers['List-Unsubscribe-Post'] !== 'List-Unsubscribe=One-Click') throw new Error('Missing unsubscribe headers');
    if (new Headers(request?.headers).get('Idempotency-Key') !== 'marketing-email:delivery-test') throw new Error('Missing idempotency');
    return Response.json({ id: 'synthetic-campaign-email' });
  })?.provider;
  if (!provider) throw new Error('Valid marketing configuration was rejected');
  await provider.send({ ...email, from: 'Rooted Beauty <rooted-beauty@mova.co>', to: 'client@example.invalid', replyTo: 'owner@example.invalid',
    locale: 'en-US', templateId: 'marketing_campaign', idempotencyKey: 'marketing-email:delivery-test' });
});
