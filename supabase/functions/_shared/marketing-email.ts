import type { serviceClient } from './booking.ts';
import { platformSwitchEnabled } from './platform-switch.ts';
import { planFeatureEnabled } from './plan-feature.ts';
import { ResendEmailProvider, type EmailSendInput } from './providers/email/index.ts';
import { reserveSpend, type SpendDb } from './providers/spend.ts';

type Env = (key: string) => string | undefined;
const domainPattern = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/;
export function marketingSenderAddress(handle: unknown, domain: string): string | null {
  return typeof handle === 'string' && /^[a-z0-9][a-z0-9-]{2,29}$/.test(handle) && handle !== 'hello'
    ? `${handle}@${domain}` : null;
}

export function marketingEmailConfig(env: Env, fetcher: typeof fetch = fetch) {
  if (env('MOVA_MARKETING_LIVE_EMAIL') !== 'true' || env('MOVA_EMAIL_PROVIDER') !== 'resend') return null;
  const address = env('MOVA_EMAIL_POSTAL_ADDRESS')?.trim();
  const domain = env('MOVA_MARKETING_EMAIL_FROM_DOMAIN')?.trim().toLowerCase();
  const key = env('MOVA_MARKETING_EMAIL_RESEND_API_KEY') || env('RESEND_API_KEY');
  const secret = env('MOVA_MARKETING_UNSUBSCRIBE_SECRET');
  const base = (env('MOVA_EMAIL_PUBLIC_BASE_URL') || 'https://mova-beauty.co').replace(/\/$/, '');
  const edge = env('SUPABASE_URL')?.replace(/\/$/, '');
  if (!address || !domain || !domainPattern.test(domain) || !key || !secret || secret.length < 32
    || !edge?.startsWith('https://') || !base.startsWith('https://') || !env('RESEND_WEBHOOK_SECRET')) return null;
  const cost = Number(env('MOVA_EMAIL_COST_MICROS'));
  try {
    const provider = new ResendEmailProvider({
      apiKey: key,
      fromAddress: `marketing@${domain}`,
      costMicros: Number.isSafeInteger(cost) && cost > 0 ? cost : undefined,
    }, (input, init) => fetcher(input, { ...init, signal: AbortSignal.timeout(10_000) }));
    return { address, domain, secret, base, edge, provider };
  } catch {
    return null;
  }
}

const utf8 = (value: string) => new TextEncoder().encode(value);
const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map(value => value.toString(16).padStart(2, '0')).join('');
const hash = async (value: string) => hex(await crypto.subtle.digest('SHA-256', utf8(value)));
const escapeHtml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export async function marketingUnsubscribeToken(secret: string, deliveryId: string) {
  const key = await crypto.subtle.importKey('raw', utf8(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, utf8(deliveryId)));
}

export function renderMarketingEmail(input: {
  subject: string; body: string; name: string; business: string; postalAddress: string; bookingUrl: string;
  unsubscribeUrl: string; oneClickUrl: string; spanish: boolean;
}) {
  const first = input.name.trim().split(/\s+/)[0] ?? '';
  const copy = input.body.replace(/\{first name\}/gi, () => first);
  const book = input.spanish ? 'Reserva tu cita' : 'Book an appointment';
  const unsubscribe = input.spanish ? 'Dejar de recibir correos promocionales' : 'Unsubscribe from marketing emails';
  const footer = `${input.business}\n${input.postalAddress}`;
  return {
    subject: input.subject.replace(/[\r\n]+/g, ' ').trim(),
    text: `${copy}\n\n${book}: ${input.bookingUrl}\n\n${footer}\n${unsubscribe}: ${input.unsubscribeUrl}`,
    html: `<div style="font-family:system-ui,sans-serif;max-width:560px;margin:auto"><p>${escapeHtml(copy).replace(/\n/g, '<br>')}</p><p><a href="${escapeHtml(input.bookingUrl)}">${book}</a></p><hr><p>${escapeHtml(footer).replace(/\n/g, '<br>')}</p><p><a href="${escapeHtml(input.unsubscribeUrl)}">${unsubscribe}</a></p></div>`,
    headers: { 'List-Unsubscribe': `<${input.oneClickUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  };
}

type WorkerDb = ReturnType<typeof serviceClient>;

export async function deliverMarketingEmail(db: WorkerDb, env: Env, deliveryId: string) {
  const { data: started, error: startError } = await db.rpc('mova_marketing_email_start', { p_delivery: deliveryId });
  if (startError) throw new Error('MARKETING_DELIVERY_FAILED');
  if (!started) return;
  const finish = async (status: 'sent' | 'suppressed' | 'failed', reason: string | null, reference: string | null = null) => {
    const { error } = await db.rpc('mova_marketing_email_finish', { p_delivery: deliveryId, p_status: status, p_reason: reason, p_reference: reference });
    if (error) throw new Error('MARKETING_DELIVERY_FAILED');
  };

  const { data: delivery, error } = await db.from('mova_marketing_deliveries')
    .select('artist_business_id,client_id,scheduled_at,email_address_hash,mova_marketing_campaign_channels!inner(content,mova_marketing_campaigns!inner(goal))')
    .eq('id', deliveryId).single();
  if (error || !delivery) throw new Error('MARKETING_DELIVERY_FAILED');
  const businessId = delivery.artist_business_id as string;
  const campaign = delivery.mova_marketing_campaign_channels as unknown as { content: { subject: string; text: string }; mova_marketing_campaigns: { goal: string } };
  const config = marketingEmailConfig(env);
  if (!config || !await platformSwitchEnabled('marketing_email') || !await planFeatureEnabled(businessId, 'marketing_email')) {
    return finish('suppressed', 'EMAIL_DELIVERY_NOT_CONFIGURED');
  }
  // The provider's deduplication window is 24 hours. Never attempt a send after that window.
  if (Date.now() - Date.parse(delivery.scheduled_at) >= 23 * 3_600_000) return finish('failed', 'CAMPAIGN_EXPIRED');

  const [{ data: available, error: accountError }, { data: profile, error: profileError }, { data: client, error: clientError }, { data: sender, error: senderError }] = await Promise.all([
    db.rpc('mova_account_available', { p_business: businessId }),
    db.from('mova_artist_profiles').select('handle,display_name,is_published').eq('artist_business_id', businessId).maybeSingle(),
    db.from('mova_clients').select('display_name,preferred_locale,email_normalized').eq('artist_business_id', businessId).eq('id', delivery.client_id).maybeSingle(),
    db.rpc('mova_artist_email_sender', { p_artist_business_id: businessId }),
  ]);
  if (accountError || profileError || clientError || senderError) throw new Error('MARKETING_DELIVERY_FAILED');
  const fromAddress = marketingSenderAddress(profile?.handle, config.domain);
  if (!available || !profile?.is_published || !fromAddress) {
    return finish('suppressed', 'MARKETING_SENDER_UNAVAILABLE');
  }
  const to = client?.email_normalized?.trim().toLowerCase();
  if (!client || !to || await hash(to) !== delivery.email_address_hash) return finish('suppressed', 'CONTACT_CHANGED');
  const token = await marketingUnsubscribeToken(config.secret, deliveryId);
  const bookingUrl = `${config.base}/a/${encodeURIComponent(profile.handle)}/book`;
  const locale = client.preferred_locale === 'es-US' ? 'es-US' : 'en-US';
  const rendered = renderMarketingEmail({
    subject: campaign.content.subject, body: campaign.content.text, name: client.display_name, business: profile.display_name,
    postalAddress: config.address, bookingUrl, unsubscribeUrl: `${config.base}/unsubscribe/${token}?type=marketing`,
    oneClickUrl: `${config.edge}/functions/v1/email-unsubscribe?token=${token}`, spanish: locale === 'es-US',
  });
  const idempotencyKey = `marketing-email:${deliveryId}`;
  const senderName = String(profile.display_name).replace(/[<>\r\n]/g, '').trim();
  const email: EmailSendInput = {
    ...rendered, to, from: `${senderName} <${fromAddress}>`,
    ...(typeof sender?.reply_to === 'string' ? { replyTo: sender.reply_to } : {}),
    templateId: 'marketing_campaign', locale, idempotencyKey,
  };
  const { error: tokenError } = await db.from('mova_email_unsubscribe_tokens').upsert({
    token_hash: await hash(token), artist_business_id: businessId, client_id: delivery.client_id,
    address_hash: delivery.email_address_hash, purpose: 'marketing', locale,
  }, { onConflict: 'token_hash', ignoreDuplicates: true });
  if (tokenError) throw new Error('MARKETING_DELIVERY_FAILED');

  const { error: messageError } = await db.from('mova_messages').upsert({
    artist_business_id: businessId, client_id: delivery.client_id, direction: 'outbound', channel: 'email',
    purpose: 'marketing_campaign', origin: 'artist', provider: 'resend', status: 'queued', idempotency_key: idempotencyKey,
  }, { onConflict: 'artist_business_id,idempotency_key', ignoreDuplicates: true });
  if (messageError) throw new Error('MARKETING_DELIVERY_FAILED');
  const { data: message, error: readError } = await db.from('mova_messages').select('id,cost_micros')
    .eq('artist_business_id', businessId).eq('idempotency_key', idempotencyKey).single();
  if (readError || !message) throw new Error('MARKETING_DELIVERY_FAILED');
  if (message.cost_micros == null) {
    const spend = await reserveSpend(db as unknown as SpendDb, message.id, config.provider.estimateCostMicros());
    if (spend.reason === 'SPEND_CHECK_UNAVAILABLE') throw new Error('MARKETING_DELIVERY_FAILED');
    if (!spend.allowed) return finish('suppressed', 'spend_cap_reached');
  }

  const { data: allowed, error: gateError } = await db.rpc('mova_marketing_email_gate', {
    p_business: businessId, p_client: delivery.client_id, p_goal: campaign.mova_marketing_campaigns.goal, p_when: new Date().toISOString(),
  });
  if (gateError) throw new Error('MARKETING_DELIVERY_FAILED');
  if (!allowed) return finish('suppressed', 'CONSENT_OR_DELIVERY_WINDOW');
  const result = await config.provider.send(email);
  return finish('sent', null, result.providerMessageId);
}
