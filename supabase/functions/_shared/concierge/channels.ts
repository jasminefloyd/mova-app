// Which Concierge channels a stylist can switch on (owner, Nov 29: portfolio chat only at launch).
// A channel is available only when its provider is switched on for Mova; anything else is saved as off,
// so a stale or hand-made request can't turn on texts, missed calls or Meta before they are ready.

type Env = (name: string) => string | undefined;
export const CONCIERGE_CHANNELS = ['web_chat', 'sms', 'missed_call', 'instagram', 'messenger'] as const;
export type ConciergeChannel = typeof CONCIERGE_CHANNELS[number];

export function conciergeChannelAvailable(channel: ConciergeChannel, env: Env): boolean {
  if (channel === 'web_chat') return env('MOVA_CONCIERGE_WEB_CHAT_ENABLED') === 'true';
  const sms = env('MOVA_SMS_PROVIDER') === 'fake' || (env('MOVA_SMS_PROVIDER') === 'twilio' && env('MOVA_MESSAGING_LIVE_SMS') === 'true');
  if (channel === 'sms') return sms;
  if (channel === 'missed_call') return sms && env('MOVA_MISSED_CALL_TEXTBACK_ENABLED') === 'true';
  return env('MOVA_META_CONNECT_ENABLED') === 'true';
}

/** Every known channel as a boolean; unavailable channels are always false. */
export function sanitizeConciergeChannels(input: unknown, env: Env): Record<ConciergeChannel, boolean> {
  const wish = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  return Object.fromEntries(CONCIERGE_CHANNELS.map((channel) => [channel, wish[channel] === true && conciergeChannelAvailable(channel, env)])) as Record<ConciergeChannel, boolean>;
}
