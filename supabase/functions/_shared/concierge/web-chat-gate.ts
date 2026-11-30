import { serviceClient } from '../booking.ts';
import { planFeatureEnabled } from '../plan-feature.ts';
import { platformSwitchEnabled } from '../platform-switch.ts';
import { conciergeModelFromEnv } from '../providers/ai/live.ts';

export const WEB_CHAT_DAILY_TURN_CAP = 30;
const env = (name: string) => Deno.env.get(name);

type WebChatSettings = {
  enabled?: boolean;
  globally_paused?: boolean;
  web_chat_opted_in?: boolean;
  daily_ai_turn_cap?: number;
  channels?: unknown;
} | null;

export function isWebChatActive(settings: WebChatSettings): boolean {
  const channels = settings?.channels as Record<string, unknown> | null | undefined;
  return settings?.web_chat_opted_in === true && settings.enabled === true &&
    settings.globally_paused === false && Number(settings.daily_ai_turn_cap) > 0 &&
    channels?.web_chat === true;
}

export function webChatRuntimeAvailable(): boolean {
  return env('MOVA_CONCIERGE_WEB_CHAT_ENABLED') === 'true' && conciergeModelFromEnv(env) !== null;
}

/** Verify credentials when a stylist opts in without generating or charging for a reply. */
export async function webChatProviderReady(readEnv = env, fetcher: typeof fetch = fetch): Promise<boolean> {
  if (readEnv('MOVA_CONCIERGE_WEB_CHAT_ENABLED') !== 'true' || !conciergeModelFromEnv(readEnv, fetcher)) return false;
  if (readEnv('MOVA_CONCIERGE_MODEL') === 'fake') return true;
  const fallbackModel = readEnv('MOVA_OPENAI_MODEL');
  const fallbackKey = readEnv('OPENAI_API_KEY');
  const request = (url: string, headers: HeadersInit) =>
    fetcher(url, { headers, signal: AbortSignal.timeout(5000) }).then(response => response.ok).catch(() => false);
  if (await request(`https://api.anthropic.com/v1/models/${encodeURIComponent(readEnv('MOVA_CLAUDE_MODEL') ?? '')}`, {
    'x-api-key': readEnv('ANTHROPIC_API_KEY') ?? '', 'anthropic-version': '2023-06-01',
  })) return true;
  return Boolean(fallbackModel && fallbackKey &&
    await request(`https://api.openai.com/v1/models/${encodeURIComponent(fallbackModel)}`, { Authorization: `Bearer ${fallbackKey}` }));
}

export async function publicWebChatAvailable(businessId: string): Promise<boolean> {
  if (!webChatRuntimeAvailable() || !await platformSwitchEnabled('concierge')) return false;
  const { data, error } = await serviceClient().from('mova_concierge_settings')
    .select('enabled,globally_paused,web_chat_opted_in,daily_ai_turn_cap,channels')
    .eq('artist_business_id', businessId).maybeSingle();
  return !error && isWebChatActive(data) && await planFeatureEnabled(businessId, 'concierge');
}
