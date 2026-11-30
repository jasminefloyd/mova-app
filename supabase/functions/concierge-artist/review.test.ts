import { handleConciergeArtist } from './handler.ts';

Deno.test('Concierge review is tenant-scoped and permits reads only', async () => {
  const reviewBusiness = 'e2500000-0000-4000-8000-000000000001';
  const otherBusiness = 'e2500000-0000-4000-8000-000000000002';
  const localEnv = {
    SUPABASE_URL: 'http://supabase.local',
    SUPABASE_ANON_KEY: 'local-anon',
    SUPABASE_SERVICE_ROLE_KEY: 'local-service',
    MOVA_CONCIERGE_REVIEW_BUSINESS_ID: reviewBusiness,
    MOVA_CONCIERGE_WEB_CHAT_ENABLED: 'true',
    MOVA_CONCIERGE_MODEL: 'fake',
  };
  const originalEnv = Object.keys(localEnv).map((key) => [key, Deno.env.get(key)] as const);
  const savedFetch = globalThis.fetch;
  let entitled = true;
  let writeAttempted = false;
  let platformEnabled = false;
  let lastWrite: Record<string, unknown> = {};

  try {
    for (const [key, value] of Object.entries(localEnv)) Deno.env.set(key, value);
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      const authorization = request.headers.get('authorization');
      if (url.pathname === '/auth/v1/user') {
        return Promise.resolve(Response.json({ id: 'e2500000-0000-4000-8000-000000000099', role: 'authenticated' }));
      }
      if (url.pathname === '/rest/v1/mova_artist_memberships') {
        const permitted = authorization === 'Bearer demo-token' ? reviewBusiness : otherBusiness;
        return Promise.resolve(Response.json(url.searchParams.get('artist_business_id') === `eq.${permitted}`
          ? [{ artist_business_id: permitted }] : []));
      }
      if (url.pathname.endsWith('/mova_feature_gate')) return Promise.resolve(Response.json({ enabled: entitled }));
      if (url.pathname.endsWith('/mova_platform_switches')) return Promise.resolve(Response.json([{ enabled: platformEnabled }]));
      if (url.pathname.endsWith('/mova_system_log_append')) return Promise.resolve(Response.json(null));
      if (platformEnabled && url.pathname.endsWith('/mova_concierge_settings') && request.method === 'POST') {
        return request.json().then((body) => {
          lastWrite = body;
          return Response.json({ ...body });
        });
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        writeAttempted = true;
        return Promise.resolve(Response.json({ error: 'Unexpected write' }, { status: 500 }));
      }
      return Promise.resolve(Response.json([]));
    }) as typeof fetch;
    async function call(action: string, business: string, token: string, extra: Record<string, unknown> = {}) {
      const response = await handleConciergeArtist(new Request('http://local/functions/v1/concierge-artist', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'x-mova-artist-business-id': business },
        body: JSON.stringify({ action, conversation_id: 'fixture-conversation', ...extra }),
      }));
      return { status: response.status, payload: await response.json() };
    }
    const preview = await call('status', reviewBusiness, 'demo-token');
    if (preview.status !== 200 || preview.payload.data?.aiEnabled !== false) throw new Error('Paused business could not read its review inbox');
    const thread = await call('conversation', reviewBusiness, 'demo-token');
    if (thread.status !== 200) throw new Error('Paused business could not read its review thread');
    for (const action of ['save-settings', 'set-web-chat', 'human-reply', 'unpause', 'save-knowledge', 'save-quote-estimate']) {
      const reply = await call(action, reviewBusiness, 'demo-token');
      if (reply.status !== 403 || reply.payload.error?.code !== 'CONCIERGE_REVIEW_ONLY') throw new Error(`Review allowed ${action}`);
    }
    const outsider = await call('status', otherBusiness, 'other-token');
    if (outsider.status !== 403 || outsider.payload.error?.code !== 'CONCIERGE_FEATURE_DISABLED') throw new Error('Review was visible to an unrelated business');
    if ((await call('status', reviewBusiness, 'other-token')).status !== 401) throw new Error('Business header bypassed membership validation');
    entitled = false;
    if ((await call('status', reviewBusiness, 'demo-token')).payload.error?.code !== 'PLAN_FEATURE_NOT_INCLUDED') throw new Error('Review bypassed plan entitlement');
    if (writeAttempted) throw new Error('A review action tried to write application data');

    entitled = true;
    platformEnabled = true;
    const activated = await call('set-web-chat', reviewBusiness, 'demo-token', { enabled: true, channels: { sms: true } });
    if (activated.status !== 200 || lastWrite.artist_business_id !== reviewBusiness ||
      lastWrite.web_chat_opted_in !== true || lastWrite.enabled !== true ||
      lastWrite.globally_paused !== false || Number(lastWrite.daily_ai_turn_cap) <= 0 ||
      JSON.stringify(lastWrite.channels) !== JSON.stringify({ web_chat: true, sms: false, missed_call: false, instagram: false, messenger: false })) {
      throw new Error('Live opt-in did not enable only portfolio chat');
    }
    const preferences = await call('save-settings', reviewBusiness, 'demo-token', { permissions: { answer: true }, channels: { sms: true } });
    if (preferences.status !== 200 || ['channels', 'enabled', 'web_chat_opted_in', 'globally_paused', 'daily_ai_turn_cap'].some(key => key in lastWrite)) {
      throw new Error('Ordinary preference saves changed live chat settings');
    }
    const paused = await call('pause', reviewBusiness, 'demo-token');
    const pausePatch: Record<string, unknown> = { ...lastWrite };
    if (paused.status !== 200 || pausePatch.enabled !== false || pausePatch.web_chat_opted_in !== false || pausePatch.globally_paused !== true) {
      throw new Error('Pause did not revoke live chat opt-in');
    }
  } finally {
    globalThis.fetch = savedFetch;
    for (const [key, value] of originalEnv) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  }
});
