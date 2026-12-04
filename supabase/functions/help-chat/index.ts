import { withSystemRequestLogging } from '../_shared/system-log.ts';
import { artistClient, corsHeaders, respond, serviceClient } from '../_shared/booking.ts';
import { platformSwitchEnabled } from '../_shared/platform-switch.ts';
import { HELP_MONTHLY_CAP_MICROS, helpModelFromEnv, type HelpResult } from '../_shared/providers/ai/help.ts';
import { deviceFromUserAgent, HOURLY_LIMIT as FEEDBACK_HOURLY_LIMIT, parseFeedback } from '../support-feedback/rules.ts';
import {
  articleText, DAILY_QUESTIONS, firstImage, handoffMessage, HISTORY_TURNS, HOURLY_QUESTIONS, isUuid, MAX_ARTICLES, parseAsk, UNAVAILABLE_TEXT,
} from './rules.ts';

// Mova Help (phases 2 and 3): answers a stylist's question about using Mova from published Support Articles
// and a read-only snapshot of their own settings, records it for the admin Help usage page, and hands a
// conversation to the Mova team (Support inbox) when the stylist asks. Off until the `mova_help` switch is on
// and MOVA_HELP_AI is configured. Never reads client records.

type ArticleRow = { id: string; slug: string; title: string; summary: string; app_path: string | null; body: unknown };

async function enabled() {
  return (await platformSwitchEnabled('mova_help')) && helpModelFromEnv((name) => Deno.env.get(name)) !== null;
}

Deno.serve(withSystemRequestLogging('help-chat', async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return respond({ code: 'METHOD_NOT_ALLOWED' }, 405);
  if (Number(request.headers.get('content-length') ?? '0') > 32768) return respond({ code: 'REQUEST_TOO_LARGE' }, 413);
  const actor = await artistClient(request);
  if (!actor) return respond({ code: 'UNAUTHENTICATED' }, 401);
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const db = serviceClient();
  const record = (kind: string, extra: Record<string, unknown> = {}) =>
    db.from('mova_help_events').insert({ artist_business_id: actor.businessId, user_id: actor.user.id, kind, ...extra });

  if (body?.action === 'status') return respond({ enabled: await enabled() });

  if (body?.action === 'ask') {
    const input = parseAsk(body);
    if ('code' in input) return respond(input, 422);
    if (!(await enabled())) return respond({ code: 'HELP_OFF' }, 503);
    const model = helpModelFromEnv((name) => Deno.env.get(name))!;

    // Limits: per person, and a platform-wide monthly spend cap.
    const hourAgo = new Date(Date.now() - 3600_000).toISOString();
    const dayAgo = new Date(Date.now() - 86400_000).toISOString();
    const [{ count: hourly }, { count: daily }, spend] = await Promise.all([
      db.from('mova_help_events').select('id', { count: 'exact', head: true }).eq('user_id', actor.user.id).eq('kind', 'question').gte('created_at', hourAgo),
      db.from('mova_help_events').select('id', { count: 'exact', head: true }).eq('user_id', actor.user.id).eq('kind', 'question').gte('created_at', dayAgo),
      db.rpc('mova_help_month_spend_micros'),
    ]);
    if ((hourly ?? 0) >= HOURLY_QUESTIONS || (daily ?? 0) >= DAILY_QUESTIONS) return respond({ code: 'HELP_RATE_LIMITED' }, 429);
    const cap = Number(Deno.env.get('MOVA_HELP_MONTHLY_CAP_MICROS') ?? HELP_MONTHLY_CAP_MICROS);
    const overCap = spend.error || Number(spend.data ?? 0) >= cap;

    // The conversation: the stylist's own, in this business, or a new one.
    let conversationId = input.conversationId;
    if (conversationId) {
      const { data } = await db.from('mova_help_conversations').select('id').eq('id', conversationId).eq('artist_business_id', actor.businessId).eq('user_id', actor.user.id).maybeSingle();
      if (!data) return respond({ code: 'CONVERSATION_NOT_FOUND' }, 404);
    } else {
      const { data, error } = await db.from('mova_help_conversations').insert({ artist_business_id: actor.businessId, user_id: actor.user.id, screen: input.screen, locale: input.locale }).select('id').single();
      if (error || !data) return respond({ code: 'HELP_SAVE_FAILED' }, 500);
      conversationId = data.id as string;
    }
    const { data: history } = await db.from('mova_help_messages').select('role,body').eq('conversation_id', conversationId).order('created_at', { ascending: false }).limit(HISTORY_TURNS);
    await db.from('mova_help_messages').insert({ conversation_id: conversationId, role: 'stylist', body: input.question });
    await record('question', { conversation_id: conversationId, screen: input.screen, query: input.question.slice(0, 300) });

    // Retrieval: full-text search over published articles, widened by the previous question for follow-ups,
    // then the articles tied to the screen they asked from.
    const turns = (history ?? []).reverse() as Array<{ role: 'stylist' | 'assistant'; body: string }>;
    const previous = [...turns].reverse().find((turn) => turn.role === 'stylist')?.body ?? '';
    const found = new Map<string, ArticleRow>();
    const { data: hits } = await db.rpc('mova_support_search', { p_query: input.question, p_limit: MAX_ARTICLES });
    for (const row of (hits ?? []) as ArticleRow[]) found.set(row.slug, row);
    if (found.size < 2 && previous) {
      const { data: more } = await db.rpc('mova_support_search', { p_query: `${previous} ${input.question}`, p_limit: MAX_ARTICLES });
      for (const row of (more ?? []) as ArticleRow[]) if (found.size < MAX_ARTICLES) found.set(row.slug, row);
    }
    if (found.size < 2 && input.screen) {
      const { data: screenRows } = await db.from('mova_support_articles').select('id,slug,title,summary,app_path,body').eq('status', 'published').contains('screens', [input.screen]).order('sort_order').limit(3);
      for (const row of (screenRows ?? []) as ArticleRow[]) if (found.size < MAX_ARTICLES) found.set(row.slug, row);
    }
    const articles = [...found.values()];
    const { data: account } = await db.rpc('mova_help_account_context', { p_business_id: actor.businessId });

    const started = Date.now();
    let result: HelpResult | null = null;
    if (!overCap) {
      try {
        result = await model.answer({
          question: input.question, locale: input.locale, screen: input.screen,
          articles: articles.map((article) => ({ slug: article.slug, title: article.title, summary: article.summary, appPath: article.app_path, text: articleText(article.body) })),
          account: (account as Record<string, unknown> | null) ?? null,
          history: turns.map((turn) => ({ role: turn.role, text: turn.body })),
        });
      } catch { result = null; }
    }
    const latency = Date.now() - started;
    const status = result ? (result.status === 'answered' ? 'answered' : 'unsure') : 'failed';
    const text = result?.text ?? UNAVAILABLE_TEXT[input.locale];
    const sourceSlugs = result ? result.sources : articles.slice(0, 3).map((article) => article.slug);
    const { data: saved, error: saveError } = await db.from('mova_help_messages').insert({
      conversation_id: conversationId, role: 'assistant', body: [text, ...(result?.steps ?? []).map((step, index) => `${index + 1}. ${step}`)].join('\n').slice(0, 4000),
      status, source_slugs: sourceSlugs, app_path: result?.appPath ?? null, used_account: result?.usedAccount ?? false,
      model: result?.servedBy ?? null, cost_micros: result?.costMicros ?? 0, latency_ms: latency,
    }).select('id').single();
    await db.from('mova_help_conversations').update({ updated_at: new Date().toISOString() }).eq('id', conversationId);
    if (saveError || !saved) return respond({ code: 'HELP_SAVE_FAILED' }, 500);

    const bySlug = new Map(articles.map((article) => [article.slug, article]));
    const primary = sourceSlugs[0] ? bySlug.get(sourceSlugs[0]) : undefined;
    return respond({
      conversation_id: conversationId,
      message_id: saved.id,
      status: status === 'answered' ? 'answered' : 'unsure',
      text,
      steps: result?.steps ?? [],
      sources: sourceSlugs.map((slug) => bySlug.get(slug)).filter(Boolean).map((article) => ({ slug: article!.slug, title: article!.title, app_path: article!.app_path })),
      app_path: result?.appPath ?? null,
      snippet: status === 'answered' && primary ? firstImage(primary.body) : null,
      used_account: result?.usedAccount ?? false,
    });
  }

  if (body?.action === 'rate') {
    if (!isUuid(body.message_id) || typeof body.helpful !== 'boolean') return respond({ code: 'INVALID_REQUEST' }, 422);
    const { data: message } = await db.from('mova_help_messages').select('id,conversation_id,mova_help_conversations!inner(artist_business_id,user_id)')
      .eq('id', body.message_id).eq('role', 'assistant').eq('mova_help_conversations.artist_business_id', actor.businessId).eq('mova_help_conversations.user_id', actor.user.id).maybeSingle();
    if (!message) return respond({ code: 'MESSAGE_NOT_FOUND' }, 404);
    await db.from('mova_help_messages').update({ helpful: body.helpful }).eq('id', body.message_id);
    await record('answer_feedback', { conversation_id: message.conversation_id, helpful: body.helpful });
    return respond({ ok: true });
  }

  if (body?.action === 'handoff') {
    if (!isUuid(body.conversation_id)) return respond({ code: 'INVALID_REQUEST' }, 422);
    const { data: conversation } = await db.from('mova_help_conversations').select('id,status').eq('id', body.conversation_id).eq('artist_business_id', actor.businessId).eq('user_id', actor.user.id).maybeSingle();
    if (!conversation) return respond({ code: 'CONVERSATION_NOT_FOUND' }, 404);
    const since = new Date(Date.now() - 3600_000).toISOString();
    const { count } = await actor.client.from('mova_support_messages').select('id', { count: 'exact', head: true }).gte('created_at', since);
    if ((count ?? 0) >= FEEDBACK_HOURLY_LIMIT) return respond({ code: 'FEEDBACK_RATE_LIMITED' }, 429);
    const summary = typeof body.summary === 'string' ? body.summary.trim() : '';
    if (summary.length < 2) return respond({ code: 'SUMMARY_REQUIRED' }, 422);
    const { data: turns } = await db.from('mova_help_messages').select('role,body').eq('conversation_id', body.conversation_id).order('created_at').limit(30);
    const message = handoffMessage(summary, (turns ?? []) as Array<{ role: 'stylist' | 'assistant'; body: string }>, body.include_conversation === true);
    const parsed = parseFeedback({ type: 'question', message, screenshot_path: body.screenshot_path ?? null, screen: body.screen, app_version: body.app_version, locale: body.locale }, actor.businessId, actor.user.id);
    if ('code' in parsed) return respond(parsed, 422);
    // The stylist's own client inserts, so RLS decides, as for Send feedback.
    const { data: saved, error } = await actor.client.from('mova_support_messages').insert({
      artist_business_id: actor.businessId, user_id: actor.user.id, ...parsed, device: deviceFromUserAgent(request.headers.get('user-agent')),
    }).select('id').single();
    if (error || !saved) return respond({ code: 'FEEDBACK_SAVE_FAILED' }, 500);
    await db.from('mova_help_conversations').update({ status: 'handed_off', support_message_id: saved.id, updated_at: new Date().toISOString() }).eq('id', body.conversation_id);
    await record('handoff', { conversation_id: body.conversation_id });
    return respond({ support_message_id: saved.id, reply_to: actor.user.email ?? null });
  }

  return respond({ code: 'INVALID_ACTION' }, 422);
}));
