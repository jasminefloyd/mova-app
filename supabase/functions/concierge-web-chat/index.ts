import { stripeBookingMode } from '../_shared/stripe-connect-routing.ts';
import { withSystemRequestLogging } from '../_shared/system-log.ts';
import { corsHeaders, respond, serviceClient } from '../_shared/booking.ts';
import { conciergeModelFromEnv } from '../_shared/providers/ai/live.ts';
import { availabilityLookup, runConcierge } from '../_shared/concierge/pipeline.ts';
import { platformSwitchEnabled } from '../_shared/platform-switch.ts';
import { planFeatureEnabled } from '../_shared/plan-feature.ts';
import { accountAvailable } from '../_shared/account-closure.ts';
import { isWebChatActive } from '../_shared/concierge/web-chat-gate.ts';

// Task 5.4: public web chat on the stylist's page. Off unless MOVA_CONCIERGE_WEB_CHAT_ENABLED=true and
// the stylist has the concierge and the web chat channel on. The model comes from conciergeModelFromEnv:
// MOVA_CONCIERGE_MODEL=live (Claude, with OpenAI as fallback, under the O8 monthly spend cap) or fake for tests.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

Deno.serve(withSystemRequestLogging('concierge-web-chat', async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return respond({ code: 'METHOD_NOT_ALLOWED' }, 405);
  if (Deno.env.get('MOVA_CONCIERGE_WEB_CHAT_ENABLED') !== 'true') return respond({ code: 'CHAT_NOT_AVAILABLE' }, 503);
  if (Number(request.headers.get('content-length') ?? '0') > 8192) return respond({ code: 'REQUEST_TOO_LARGE' }, 413);
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const handle = typeof body?.artist_handle === 'string' ? body.artist_handle.toLowerCase() : '';
  const threadId = typeof body?.thread_id === 'string' ? body.thread_id.toLowerCase() : '';
  const message = typeof body?.message === 'string' ? body.message.trim() : '';
  const locale = body?.locale === 'es-US' ? 'es-US' : 'en-US';
  const read = body?.action === 'stylist-replies';
  if (!/^[a-z0-9-]{3,30}$/.test(handle) || !UUID.test(threadId) || (!read && (message.length < 1 || message.length > 1000))) return respond({ code: 'INVALID_REQUEST' }, 422);

  const db = serviceClient();
  const { data: profile } = await db.from('mova_artist_profiles').select('artist_business_id').eq('handle', handle).eq('is_published', true).maybeSingle();
  if (!profile || !await accountAvailable(db, profile.artist_business_id)) return respond({ code: 'ARTIST_NOT_AVAILABLE' }, 404);
  if (read) {
    const { data: thread, error: threadError } = await db.from('mova_conversations').select('id')
      .eq('artist_business_id', profile.artist_business_id).eq('channel', 'web_chat').eq('external_thread_id', threadId).maybeSingle();
    if (threadError) return respond({ code: 'CHAT_READ_FAILED' }, 500);
    if (!thread) return respond({ messages: [] });
    const { data, error } = await db.from('mova_messages').select('id,body,created_at')
      .eq('artist_business_id', profile.artist_business_id).eq('conversation_id', thread.id)
      .eq('channel', 'web_chat').eq('direction', 'outbound').eq('origin', 'artist').eq('status', 'sent')
      .order('created_at', { ascending: false }).limit(50);
    return error ? respond({ code: 'CHAT_READ_FAILED' }, 500) : respond({ messages: (data ?? []).reverse() });
  }
  if (!await platformSwitchEnabled('concierge')) return respond({ code: 'CHAT_NOT_AVAILABLE' }, 503);
  const model = conciergeModelFromEnv((name) => Deno.env.get(name));
  if (!model) return respond({ code: 'CONCIERGE_PROVIDER_NOT_CONFIGURED' }, 503);
  const { data: settings, error: settingsError } = await db.from('mova_concierge_settings')
    .select('enabled,globally_paused,web_chat_opted_in,daily_ai_turn_cap,channels')
    .eq('artist_business_id', profile.artist_business_id).maybeSingle();
  if (settingsError || !isWebChatActive(settings)) return respond({ code: 'CHAT_NOT_AVAILABLE' }, 503);
  if (!await planFeatureEnabled(profile.artist_business_id, 'concierge')) return respond({ code: 'CHAT_NOT_AVAILABLE' }, 503);
  const now = new Date();
  const selectedServiceId = typeof body?.service_id === 'string' && UUID.test(body.service_id) ? body.service_id : undefined;
  const outcome = await runConcierge(db, model, availabilityLookup(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', new Date(now.getTime() - 86_400_000), 31), {
    businessId: profile.artist_business_id, threadId, message, locale, site: Deno.env.get('PUBLIC_SITE_URL') ?? 'https://mova-beauty.co',
    now, webBooking: { allowCardDeposits: !!await stripeBookingMode(db, profile.artist_business_id).catch(() => null), selectedServiceId },
    // The client reads the reply from this response, so delivery is immediate.
    channel: { name: 'web_chat', deliver: () => Promise.resolve({ persisted: false, status: 'delivered' }) },
  });
  if (outcome.status === 'not_enabled') return respond({ code: 'CHAT_NOT_AVAILABLE' }, 503);
  if (outcome.status === 'rate_limited') return respond({ code: 'CHAT_RATE_LIMITED' }, 429);
  if (outcome.status === 'failed') return respond({ code: 'CHAT_SAVE_FAILED' }, 500);
  if (!('reply' in outcome)) return respond({ code: 'CHAT_SAVE_FAILED' }, 500);
  const handoff = outcome.status === 'needs_you';
  return respond({
    reply: outcome.reply, needs_you: handoff,
    ...(!handoff && outcome.turn ? {
      service_id: outcome.turn.serviceId, service_choices: outcome.turn.serviceChoices, action: outcome.turn.action,
      times: outcome.turn.offeredTimes,
    } : {}),
  });
}));
