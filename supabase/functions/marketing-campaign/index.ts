import { withSystemRequestLogging, writeSystemLog } from '../_shared/system-log.ts';
import { artistClient, corsHeaders, respond, serviceClient } from '../_shared/booking.ts';
import { marketingEmailConfig } from '../_shared/marketing-email.ts';
import { planFeatureEnabled } from '../_shared/plan-feature.ts';
import { platformSwitchEnabled } from '../_shared/platform-switch.ts';
import { estimateCadence, rebookingWindow } from '../../../packages/domain/src/rebooking.ts';

const channelSpec = {
  email: { feature: 'marketing_email', platform: 'marketing_email', provider: 'resend' },
  social: { feature: 'marketing_social', platform: 'marketing_social', provider: null },
  web_push: { feature: 'marketing_web_push', platform: 'marketing_web_push', provider: 'web_push' },
  wallet: { feature: 'marketing_wallet', platform: 'marketing_wallet', provider: null },
} as const;
type Channel = keyof typeof channelSpec;
const validChannel = (value: unknown): value is Channel => typeof value === 'string' && value in channelSpec;
const validGoal = (value: unknown) => ['fill_opening','rebook','rebooking_reminder','offer','showcase'].includes(String(value));
const bounded = (value: unknown, max: number) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;

// Audience segments are fixed choices from the product decision (Nov 13). Each one narrows the consented audience.
const segments = ['consented_clients', 'lapsed_60', 'recent_90', 'recent_180', 'booked_service', 'upcoming', 'due_rebook'] as const;
type Segment = typeof segments[number];
const validSegment = (value: unknown): value is Segment => typeof value === 'string' && (segments as readonly string[]).includes(value);
const DAY_MS = 86_400_000;
const APPOINTMENT_READ_LIMIT = 5000;

/**
 * Narrows consented client ids to a segment using appointment history.
 * lapsed_60: last confirmed or completed visit more than 60 days ago, with no upcoming booking.
 * recent_90 / recent_180: a confirmed or completed visit in the last 90 / 180 days.
 * booked_service: a confirmed or completed visit for the selected service.
 * upcoming: at least one confirmed booking in the future.
 * due_rebook: an opted-in client with a computed return window starting in the next 7 days.
 * Throws AUDIENCE_TOO_LARGE rather than guessing when history exceeds the read limit.
 */
async function segmentClientIds(db: ReturnType<typeof serviceClient>, businessId: string, segment: Segment, candidateIds: string[], now: number, serviceId?: string) {
  if (segment === 'consented_clients' || candidateIds.length === 0) return candidateIds;
  if (segment === 'booked_service' && !serviceId) throw new Error('SERVICE_REQUIRED');
  const nowIso = new Date(now).toISOString();
  const { data: upcoming, error: upcomingError } = await db.from('mova_appointments').select('client_id')
    .eq('artist_business_id', businessId).eq('status', 'confirmed').gt('starts_at', nowIso).not('client_id', 'is', null).limit(APPOINTMENT_READ_LIMIT);
  if (upcomingError) throw new Error('AUDIENCE_PREVIEW_FAILED');
  if ((upcoming ?? []).length >= APPOINTMENT_READ_LIMIT) throw new Error('AUDIENCE_TOO_LARGE');
  const { data: past, error: pastError } = await db.from('mova_appointments').select('client_id,starts_at,service_id,status')
    .eq('artist_business_id', businessId).in('status', ['confirmed', 'completed']).lte('starts_at', nowIso)
    .gte('starts_at', new Date(now - 730 * DAY_MS).toISOString()).not('client_id', 'is', null)
    .order('starts_at', { ascending: false }).limit(APPOINTMENT_READ_LIMIT);
  if (pastError) throw new Error('AUDIENCE_PREVIEW_FAILED');
  if ((past ?? []).length >= APPOINTMENT_READ_LIMIT) throw new Error('AUDIENCE_TOO_LARGE');
  const upcomingIds = new Set((upcoming ?? []).map((row) => row.client_id as string));
  const lastVisit = new Map<string, number>();
  for (const row of past ?? []) {
    const id = row.client_id as string;
    const time = Date.parse(row.starts_at as string);
    if (!lastVisit.has(id) || time > (lastVisit.get(id) ?? 0)) lastVisit.set(id, time);
  }
  const candidates = new Set(candidateIds);
  if (segment === 'upcoming') return candidateIds.filter((id) => upcomingIds.has(id));
  if (segment === 'due_rebook') {
    const history = new Map<string, string[]>();
    for (const row of past ?? []) {
      if (row.status !== 'completed' || !row.client_id || !row.service_id) continue;
      const key = `${row.client_id}:${row.service_id}`;
      history.set(key, [...(history.get(key) ?? []), row.starts_at as string]);
    }
    const dueIds = new Set<string>();
    const through = now + 7 * DAY_MS;
    for (const [key, visits] of history) {
      const lastVisit = visits.reduce((latest, visit) => Date.parse(visit) > Date.parse(latest) ? visit : latest);
      const { dueAt } = rebookingWindow(lastVisit, estimateCadence(visits));
      if (Date.parse(dueAt) >= now && Date.parse(dueAt) <= through) dueIds.add(key.split(':')[0]!);
    }
    return candidateIds.filter((id) => dueIds.has(id) && !upcomingIds.has(id));
  }
  if (segment === 'booked_service') return [...new Set((past ?? []).filter((row) => row.service_id === serviceId).map((row) => row.client_id as string))].filter((id) => candidates.has(id));
  if (segment === 'recent_90') return [...lastVisit].filter(([id, time]) => candidates.has(id) && time >= now - 90 * DAY_MS).map(([id]) => id);
  if (segment === 'recent_180') return [...lastVisit].filter(([id, time]) => candidates.has(id) && time >= now - 180 * DAY_MS).map(([id]) => id);
  return [...lastVisit].filter(([id, time]) => candidates.has(id) && time < now - 60 * DAY_MS && !upcomingIds.has(id)).map(([id]) => id);
}

async function resolveAudience(db: ReturnType<typeof serviceClient>, businessId: string, channel: Channel, requestedSegment: unknown, serviceId: unknown) {
  const { data: clients, error } = await db.from('mova_clients').select('id,email_normalized,marketing_opted_out')
    .eq('artist_business_id', businessId).eq('marketing_opted_out', false).order('id').limit(501);
  if (error) throw new Error('AUDIENCE_PREVIEW_FAILED');
  const { data: links, error: linksError } = await db.from('mova_client_customer_links').select('client_id,customer_account_id').eq('artist_business_id', businessId).is('unlinked_at', null);
  if (linksError) throw new Error('AUDIENCE_PREVIEW_FAILED');
  const linkedAccounts = [...new Set((links ?? []).map((link) => link.customer_account_id))];
  const { data: clientOverrides, error: overridesError } = linkedAccounts.length ? await db.from('mova_client_feature_overrides').select('customer_account_id')
    .eq('artist_business_id', businessId).eq('feature_key', channelSpec[channel].feature).eq('enabled', false).in('customer_account_id', linkedAccounts) : { data: [], error: null };
  if (overridesError) throw new Error('AUDIENCE_PREVIEW_FAILED');
  const disabledAccounts = new Set((clientOverrides ?? []).map((override) => override.customer_account_id));
  const disabledClientIds = new Set((links ?? []).filter((link) => disabledAccounts.has(link.customer_account_id)).map((link) => link.client_id));
  const ids = (clients ?? []).slice(0, 500).filter((c) => !disabledClientIds.has(c.id) && (channel !== 'email' || Boolean(c.email_normalized))).map((c) => c.id);
  let pushEligibleClientIds: Set<string> | null = null;
  if (channel === 'web_push') {
    const accountIds = [...new Set((links ?? []).map((link) => link.customer_account_id))];
    const { data: accounts, error: accountsError } = accountIds.length ? await db.from('mova_customer_accounts').select('id,user_id').in('id', accountIds) : { data: [], error: null };
    if (accountsError) throw new Error('AUDIENCE_PREVIEW_FAILED');
    const userIds = (accounts ?? []).map((account) => account.user_id);
    const { data: subscriptions, error: subscriptionsError } = userIds.length ? await db.from('mova_push_subscriptions').select('user_id').eq('artist_business_id', businessId).is('revoked_at', null).in('user_id', userIds) : { data: [], error: null };
    if (subscriptionsError) throw new Error('AUDIENCE_PREVIEW_FAILED');
    const activeUsers = new Set((subscriptions ?? []).map((subscription) => subscription.user_id));
    const userByAccount = new Map((accounts ?? []).map((account) => [account.id, account.user_id]));
    pushEligibleClientIds = new Set((links ?? []).filter((link) => activeUsers.has(userByAccount.get(link.customer_account_id))).map((link) => link.client_id));
  }
  const candidateIds = pushEligibleClientIds ? ids.filter((id) => pushEligibleClientIds?.has(id)) : ids;
  const segment: Segment = validSegment(requestedSegment) ? requestedSegment : 'consented_clients';
  if (segment === 'booked_service' && (typeof serviceId !== 'string' || !/^[0-9a-f-]{36}$/i.test(serviceId))) throw new Error('SERVICE_REQUIRED');
  const audienceIds = await segmentClientIds(db, businessId, segment, candidateIds, Date.now(), typeof serviceId === 'string' ? serviceId : undefined);
  return { audienceIds, segment, capped: (clients ?? []).length > 500 };
}

function audienceError(error: unknown) {
  const code = error instanceof Error ? error.message : '';
  return respond({ code: code === 'AUDIENCE_TOO_LARGE' || code === 'SERVICE_REQUIRED' ? code : 'AUDIENCE_PREVIEW_FAILED' },
    code === 'AUDIENCE_TOO_LARGE' ? 409 : code === 'SERVICE_REQUIRED' ? 422 : 500);
}

Deno.serve(withSystemRequestLogging('marketing-campaign', async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return respond({ code: 'METHOD_NOT_ALLOWED' }, 405);
  const actor = await artistClient(request);
  if (!actor) return respond({ code: 'UNAUTHENTICATED' }, 401);
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return respond({ code: 'INVALID_REQUEST' }, 422);
  const db = serviceClient();

  if (body.action === 'status') {
    const { data: campaigns, error } = await db.from('mova_marketing_campaigns')
      .select('id,name,goal,status,scheduled_at,created_at,updated_at,mova_marketing_campaign_channels(channel,status,error_code)')
      .eq('artist_business_id', actor.businessId).order('created_at', { ascending: false }).limit(50);
    if (error) return respond({ code: 'CAMPAIGN_READ_FAILED' }, 500);
    const config = marketingEmailConfig((name) => Deno.env.get(name));
    const [{ data: profile, error: profileError }, { data: sender, error: senderError }] = await Promise.all([
      db.from('mova_artist_profiles').select('is_published,display_name,marketing_postal_address').eq('artist_business_id', actor.businessId).maybeSingle(),
      config ? db.rpc('mova_artist_email_sender', { p_artist_business_id: actor.businessId }) : { data: null, error: null },
    ]);
    if (profileError || senderError) return respond({ code: 'CAMPAIGN_READ_FAILED' }, 500);
    const address = config && profile?.is_published ? config.fromAddress : null;
    const postalAddress = profile?.marketing_postal_address?.trim() || null;
    const emailSender = address ? { address, reply_to: sender?.reply_to ?? null } : null;
    const channels = {} as Record<Channel, { plan: boolean; platform: boolean; ready: boolean }>;
    for (const channel of Object.keys(channelSpec) as Channel[]) {
      const spec = channelSpec[channel];
      const plan = await planFeatureEnabled(actor.businessId, spec.feature);
      const platform = await platformSwitchEnabled(spec.platform);
      const ready = channel === 'email' && plan && platform && Boolean(emailSender && postalAddress);
      channels[channel] = { plan, platform, ready };
    }
    return respond({ campaigns: campaigns ?? [], channels, sms_supported: false, delivery_enabled: channels.email.ready, email_sender: emailSender, email_display_name: profile?.display_name ?? null, marketing_postal_address: postalAddress });
  }

  if (body.action === 'preview') {
    const channel: unknown = body.channel;
    if (!validChannel(channel)) return respond({ code: 'INVALID_CHANNEL' }, 422);
    if (!await planFeatureEnabled(actor.businessId, channelSpec[channel].feature)) return respond({ code: 'CHANNEL_NOT_IN_PLAN' }, 403);
    const platform = await platformSwitchEnabled(channelSpec[channel].platform);
    if (body.channel === 'social') return respond({ channel: body.channel, eligible: null, audience: 'Public followers', ready: false, reason: 'SOCIAL_CONNECTION_NOT_CONFIGURED' });
    if (body.channel === 'wallet') return respond({ channel: body.channel, eligible: null, audience: 'Clients with an eligible saved pass', ready: false, reason: 'WALLET_PROVIDER_NOT_CONFIGURED' });
    const purpose = ['rebook', 'rebooking_reminder'].includes(String(body.goal)) ? 'rebooking_reminders' : 'offers';
    const consentChannel = body.channel === 'web_push' ? 'push' : 'email';
    const audience = await resolveAudience(db, actor.businessId, channel, body.segment, body.service_id).catch(audienceError);
    if (audience instanceof Response) return audience;
    const { audienceIds, segment, capped } = audience;
    const { data: eligible, error: eligibilityError } = await db.rpc('mova_marketing_eligible_count', {
      p_artist_business_id: actor.businessId, p_client_ids: audienceIds, p_channel: consentChannel, p_purpose: purpose,
    });
    if (eligibilityError) return respond({ code: 'AUDIENCE_PREVIEW_FAILED' }, 500);
    let sampleClients: Array<{ id: string; display_name: string; last_visit_at: string | null }> = [];
    if (body.include_sample === true && eligible > 0) {
      // Only return names after the same consent, suppression, and quiet-hours gate used at send time.
      const candidates = audienceIds.slice(0, 40);
      const eligibleIds: string[] = [];
      for (let offset = 0; offset < candidates.length && eligibleIds.length < 4; offset += 10) {
        const batch = candidates.slice(offset, offset + 10);
        const decisions = await Promise.all(batch.map((clientId) => db.rpc('mova_can_send', {
          p_artist_business_id: actor.businessId, p_client_id: clientId, p_channel: consentChannel, p_purpose: purpose, p_now: new Date().toISOString(),
        })));
        batch.forEach((clientId, index) => {
          if (decisions[index]?.error == null && decisions[index]?.data?.allowed === true && eligibleIds.length < 4) eligibleIds.push(clientId);
        });
      }
      if (eligibleIds.length) {
        const { data: rows } = await db.from('mova_clients').select('id,display_name,last_visit_at')
          .eq('artist_business_id', actor.businessId).in('id', eligibleIds);
        sampleClients = (rows ?? []) as typeof sampleClients;
      }
    }
    await writeSystemLog({ level: 'info', source: 'function', eventName: 'marketing.audience.previewed', requestId: request.headers.get('x-request-id'), userId: actor.user.id, artistBusinessId: actor.businessId, message: 'Marketing audience eligibility previewed', context: { action: 'preview', result_count: eligible } });
    const ready = channel === 'email' && platform && Boolean(marketingEmailConfig((name) => Deno.env.get(name)));
    const reason = !platform ? 'CHANNEL_ROLLOUT_DISABLED' : !ready ? (channel === 'email' ? 'EMAIL_DELIVERY_NOT_CONFIGURED' : 'PUSH_DELIVERY_NOT_CONFIGURED')
      : capped ? 'AUDIENCE_TOO_LARGE' : eligible === 0 ? 'NO_CONSENTED_RECIPIENTS' : null;
    return respond({ channel: body.channel, segment, eligible, considered: audienceIds.length, capped,
      sample_clients: sampleClients, audience: body.channel === 'email' ? 'Clients with email consent' : 'Clients with push consent', ready: ready && !capped && eligible > 0, reason });
  }

  if (body.action === 'save') {
    if (!bounded(body.name, 120) || !validGoal(body.goal) || !Array.isArray(body.channels) || !body.channels.length || body.channels.some((item: unknown) => !item || typeof item !== 'object' || !validChannel((item as Record<string, unknown>).channel))) return respond({ code: 'CAMPAIGN_VALIDATION_FAILED' }, 422);
    const name = body.name.trim();
    const channels = body.channels as Array<{ channel: Channel; content: Record<string, unknown> }>;
    for (const item of channels) {
      if (!await planFeatureEnabled(actor.businessId, channelSpec[item.channel].feature)) return respond({ code: 'CHANNEL_NOT_IN_PLAN' }, 403);
      const content = item.content;
      if (!content || typeof content !== 'object' || Array.isArray(content) || Object.keys(content).some((key) => !['subject','text','cta','url','social_captions','social_destinations','image_url','scheduled_local','time_zone'].includes(key))) return respond({ code: 'CAMPAIGN_CONTENT_INVALID' }, 422);
      if (Object.values(content).some((value) => typeof value === 'string' && value.length > 5000)) return respond({ code: 'CAMPAIGN_CONTENT_INVALID' }, 422);
      if (item.channel === 'email' && (!bounded(content.subject, 160) || !bounded(content.text, 5000))) return respond({ code: 'CAMPAIGN_CONTENT_INVALID' }, 422);
      if (item.channel === 'social') {
        if (!content.social_captions || typeof content.social_captions !== 'object' || Array.isArray(content.social_captions) || !Array.isArray(content.social_destinations) || content.social_destinations.length < 1) return respond({ code: 'CAMPAIGN_CONTENT_INVALID' }, 422);
        const destinations = content.social_destinations as unknown[];
        const captions = content.social_captions as Record<string, unknown>;
        if (destinations.some((destination) => !['instagram','facebook','google_business'].includes(String(destination))) || Object.keys(captions).some((destination) => !['instagram','facebook','google_business'].includes(destination)) || destinations.some((destination) => !bounded(captions[String(destination)],2200))) return respond({ code: 'CAMPAIGN_CONTENT_INVALID' }, 422);
      }
    }
    if (body.audience !== undefined && (!body.audience || typeof body.audience !== 'object' || Array.isArray(body.audience) || Object.keys(body.audience).some((key) => !['segment','service_id','location_id'].includes(key)) || Object.values(body.audience).some((value) => typeof value !== 'string' || value.length > 100))) return respond({ code: 'CAMPAIGN_AUDIENCE_INVALID' }, 422);
    if (body.audience?.segment !== undefined && !validSegment(body.audience.segment)) return respond({ code: 'CAMPAIGN_AUDIENCE_INVALID' }, 422);
    if (body.audience?.segment === 'booked_service' && (typeof body.audience.service_id !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.audience.service_id))) return respond({ code: 'SERVICE_REQUIRED' }, 422);
    const audience = body.audience && typeof body.audience === 'object' ? body.audience : {};
    const rows = channels.map((item) => ({ channel: item.channel, provider: channelSpec[item.channel].provider, content: item.content }));
    const { data: campaign, error } = await db.rpc('mova_marketing_save_draft', {
      p_business: actor.businessId, p_actor: actor.user.id, p_id: typeof body.id === 'string' ? body.id : null,
      p_name: name, p_goal: body.goal, p_audience: audience, p_channels: rows,
    });
    if (error) return respond({ code: 'CAMPAIGN_SAVE_FAILED' }, 500);
    if (!campaign) return respond({ code: 'CAMPAIGN_NOT_EDITABLE' }, 409);
    await writeSystemLog({ level: 'info', source: 'function', eventName: 'marketing.campaign.draft_saved', requestId: request.headers.get('x-request-id'), userId: actor.user.id, artistBusinessId: actor.businessId, message: 'Marketing campaign draft saved' });
    return respond({ campaign });
  }

  if (body.action === 'get') {
    if (typeof body.id !== 'string') return respond({ code: 'CAMPAIGN_ID_REQUIRED' }, 422);
    const { data: campaign, error } = await db.from('mova_marketing_campaigns')
      .select('id,name,goal,status,audience,created_at,mova_marketing_campaign_channels(channel,content,status)')
      .eq('artist_business_id', actor.businessId).eq('id', body.id).maybeSingle();
    if (error || !campaign) return respond({ code: 'CAMPAIGN_NOT_FOUND' }, 404);
    return respond({ campaign });
  }

  if (body.action === 'schedule' || body.action === 'send') {
    if (typeof body.id !== 'string') return respond({ code: 'CAMPAIGN_ID_REQUIRED' }, 422);
    const config = marketingEmailConfig((name) => Deno.env.get(name));
    if (!config || !await platformSwitchEnabled('marketing_email')) {
      return respond({ code: 'MARKETING_DELIVERY_NOT_CONFIGURED', delivery_enabled: false }, 409);
    }
    if (!await planFeatureEnabled(actor.businessId, 'marketing_email')) return respond({ code: 'CHANNEL_NOT_IN_PLAN' }, 403);
    const scheduled = body.action === 'schedule';
    const when = scheduled && typeof body.scheduled_at === 'string' ? Date.parse(body.scheduled_at) : scheduled ? NaN : Date.now();
    if (!Number.isFinite(when) || (scheduled && (when <= Date.now() || when > Date.now() + 30 * DAY_MS))) return respond({ code: 'MARKETING_SCHEDULE_INVALID' }, 422);

    const [{ data: draft, error }, { data: profile, error: profileError }] = await Promise.all([
      db.from('mova_marketing_campaigns').select('id,status,updated_at,goal,audience,mova_marketing_campaign_channels(id,channel)')
        .eq('artist_business_id', actor.businessId).eq('id', body.id).maybeSingle(),
      db.from('mova_artist_profiles').select('is_published,marketing_postal_address').eq('artist_business_id', actor.businessId).maybeSingle(),
    ]);
    if (error || profileError) return respond({ code: 'CAMPAIGN_READ_FAILED' }, 500);
    if (!draft) return respond({ code: 'CAMPAIGN_NOT_FOUND' }, 404);
    if (['scheduled','sending','sent','partial'].includes(draft.status)) return respond({ campaign: { id: draft.id, status: draft.status } });
    if (draft.status !== 'draft') return respond({ code: 'CAMPAIGN_NOT_EDITABLE' }, 409);
    if (!profile?.is_published) {
      return respond({ code: 'MARKETING_SENDER_UNAVAILABLE' }, 409);
    }
    if (!profile.marketing_postal_address?.trim()) return respond({ code: 'MARKETING_POSTAL_ADDRESS_REQUIRED' }, 409);
    const [email] = draft.mova_marketing_campaign_channels;
    if (draft.mova_marketing_campaign_channels.length !== 1 || email?.channel !== 'email') return respond({ code: 'MARKETING_EMAIL_ONLY' }, 422);

    const audience = await resolveAudience(db, actor.businessId, 'email', draft.audience?.segment, draft.audience?.service_id).catch(audienceError);
    if (audience instanceof Response) return audience;
    if (audience.capped) return respond({ code: 'AUDIENCE_TOO_LARGE' }, 409);
    const { data: queued, error: queueError } = await db.rpc('mova_marketing_email_queue', {
      p_business: actor.businessId, p_campaign: draft.id, p_channel: email.id, p_revision: draft.updated_at,
      p_clients: audience.audienceIds, p_when: new Date(when).toISOString(),
    });
    if (queueError) return respond({ code: 'MARKETING_QUEUE_FAILED' }, 409);
    if (!queued) return respond({ code: 'NO_CONSENTED_RECIPIENTS' }, 409);
    return respond({ campaign: { id: draft.id, status: 'scheduled' }, queued }, 202);
  }
  if (body.action === 'cancel') {
    if (typeof body.id !== 'string') return respond({ code: 'CAMPAIGN_ID_REQUIRED' }, 422);
    const { data, error } = await db.rpc('mova_marketing_cancel_draft', { p_business: actor.businessId, p_campaign: body.id });
    if (error || !data) return respond({ code: 'CAMPAIGN_CANCEL_FAILED' }, 409);
    await writeSystemLog({ level: 'info', source: 'function', eventName: 'marketing.campaign.cancelled', requestId: request.headers.get('x-request-id'), userId: actor.user.id, artistBusinessId: actor.businessId, message: 'Marketing campaign draft cancelled', context: { action: 'cancel', outcome: 'cancelled' } });
    return respond({ campaign: data });
  }
  return respond({ code: 'INVALID_ACTION' }, 422);
}));
