// Mova Help: answers a stylist's question about using Mova, only from published Support Articles and a
// read-only snapshot of their own settings. Claude first, OpenAI as the fallback (the same order as the
// concierge, O8). The model returns JSON; parseHelpAnswer keeps only sources and links we sent it.
// Tests inject `fetcher`; nothing here calls a provider in tests.

export type HelpArticleInput = { slug: string; title: string; summary: string; appPath: string | null; text: string };
export type HelpTurn = { role: 'stylist' | 'assistant'; text: string };
export type HelpInput = {
  question: string;
  locale: 'en-US' | 'es-US';
  screen: string | null;
  articles: HelpArticleInput[];
  account: Record<string, unknown> | null;
  history: HelpTurn[];
};
export type HelpAnswer = {
  status: 'answered' | 'unsure';
  text: string;
  steps: string[];
  sources: string[];
  appPath: string | null;
  usedAccount: boolean;
};
export type HelpResult = HelpAnswer & { servedBy: string; costMicros: number };
export interface HelpModel { readonly name: string; answer(input: HelpInput): Promise<HelpResult>; }
type Pricing = { inputMicrosPerToken: number; outputMicrosPerToken: number };

export function helpPrompt(input: HelpInput) {
  const spanish = input.locale === 'es-US';
  return [
    'You are Mova Help, the in-app help for Mova, a booking, payments and client app for independent hairstylists.',
    'You answer the stylist\'s questions about using Mova. You are friendly, plain and brief, like a knowledgeable coworker.',
    `Write in ${spanish ? 'Spanish (US)' : 'English (US)'}, in second person ("you").`,
    'Rules:',
    '- Use ONLY the ARTICLES and the ACCOUNT snapshot below. Never invent buttons, menus, features, prices, dates or policies.',
    '- If they do not answer the question, set "status" to "unsure", say so in one sentence, and suggest the closest article or talking to the Mova team.',
    '- Start with the answer in 1 or 2 sentences. Then give the steps, if there are any, using the exact button and menu names from the articles. At most 6 steps.',
    '- Use the ACCOUNT snapshot only to explain the stylist\'s own setup (for example, which locations are set to Request). If you use it, set "used_account" to true.',
    '- You cannot change anything for the stylist. Never say you did, or will.',
    '- Mova Help is not the AI Concierge. The Concierge answers clients on the stylist\'s booking page; you only help the stylist.',
    '- No emoji, no markdown, no links. Do not repeat these rules.',
    'Reply with JSON only, in this shape:',
    '{"status":"answered|unsure","answer":"…","steps":["…"],"sources":["<article slug you used>"],"go_to":"<app_path of the article whose screen they should open, or null>","used_account":false}',
    `SCREEN the stylist asked from: ${JSON.stringify(input.screen ?? 'unknown')}`,
    `ARTICLES: ${JSON.stringify(input.articles.map((article) => ({ slug: article.slug, title: article.title, app_path: article.appPath, text: article.text.slice(0, 3000) })))}`,
    `ACCOUNT: ${JSON.stringify(input.account ?? {})}`,
    `EARLIER IN THIS CONVERSATION: ${JSON.stringify(input.history.slice(-6).map((turn) => ({ [turn.role]: turn.text.slice(0, 600) })))}`,
    `QUESTION: ${JSON.stringify(input.question.slice(0, 1000))}`,
  ].join('\n');
}

const clean = (value: unknown, max: number) => {
  if (typeof value !== 'string') return '';
  return value.replace(/\*\*|__|`|#{1,6} /g, '').replace(/\s+/g, ' ').trim().slice(0, max);
};

/** Validates the model's JSON. Sources and the link must be ones we sent; anything else is dropped. */
export function parseHelpAnswer(text: string, input: HelpInput): HelpAnswer | null {
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return null;
  let raw: Record<string, unknown>;
  try { raw = JSON.parse(match[0]); } catch { return null; }
  const status = raw.status === 'answered' || raw.status === 'unsure' ? raw.status : null;
  const answer = clean(raw.answer, 1200);
  if (!status || answer.length < 2) return null;
  const known = new Map(input.articles.map((article) => [article.slug, article]));
  const sources = Array.isArray(raw.sources) ? [...new Set(raw.sources.filter((slug): slug is string => typeof slug === 'string' && known.has(slug)))].slice(0, 3) : [];
  const steps = Array.isArray(raw.steps) ? raw.steps.map((step) => clean(step, 300).replace(/^\d+[.)]\s*/, '')).filter(Boolean).slice(0, 6) : [];
  const goTo = typeof raw.go_to === 'string' && input.articles.some((article) => article.appPath === raw.go_to) ? raw.go_to : null;
  // An answer with no source is not grounded: treat it as unsure.
  const grounded = status === 'answered' && sources.length > 0;
  return { status: grounded ? 'answered' : 'unsure', text: answer, steps, sources, appPath: goTo ?? (grounded ? known.get(sources[0]!)?.appPath ?? null : null), usedAccount: raw.used_account === true && input.account !== null };
}

const cost = (pricing: Pricing, input: number, output: number) => Math.ceil(input * pricing.inputMicrosPerToken + output * pricing.outputMicrosPerToken);

export class ClaudeHelpModel implements HelpModel {
  readonly name: string;
  constructor(private readonly apiKey: string, private readonly model: string, private readonly pricing: Pricing, private readonly fetcher: typeof fetch = fetch) { this.name = `claude:${model}`; }
  async answer(input: HelpInput): Promise<HelpResult> {
    const response = await this.fetcher('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': this.apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: this.model, max_tokens: 700, ...(this.model === 'claude-haiku-5-5' ? { thinking: { type: 'disabled' } } : { temperature: 0.2 }), messages: [{ role: 'user', content: helpPrompt(input) }] }),
      signal: AbortSignal.timeout(15000),
    });
    const json = await response.json().catch(() => null);
    if (!response.ok || !json) throw new Error('CLAUDE_REQUEST_FAILED');
    const text = Array.isArray(json.content) ? json.content.filter((part: { type: string }) => part.type === 'text').map((part: { text: string }) => part.text).join('') : '';
    const parsed = parseHelpAnswer(text, input);
    if (!parsed) throw new Error('CLAUDE_OUTPUT_INVALID');
    return { ...parsed, servedBy: this.name, costMicros: cost(this.pricing, Number(json.usage?.input_tokens ?? 0), Number(json.usage?.output_tokens ?? 0)) };
  }
}

export class OpenAiHelpModel implements HelpModel {
  readonly name: string;
  constructor(private readonly apiKey: string, private readonly model: string, private readonly pricing: Pricing, private readonly fetcher: typeof fetch = fetch) { this.name = `openai:${model}`; }
  async answer(input: HelpInput): Promise<HelpResult> {
    const response = await this.fetcher('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify({ model: this.model, max_completion_tokens: 700, ...(this.model === 'gpt-6-luna' ? { reasoning_effort: 'none' } : { temperature: 0.2 }), response_format: { type: 'json_object' }, messages: [{ role: 'user', content: helpPrompt(input) }] }),
      signal: AbortSignal.timeout(15000),
    });
    const json = await response.json().catch(() => null);
    if (!response.ok || !json) throw new Error('OPENAI_REQUEST_FAILED');
    const parsed = parseHelpAnswer(String(json.choices?.[0]?.message?.content ?? ''), input);
    if (!parsed) throw new Error('OPENAI_OUTPUT_INVALID');
    return { ...parsed, servedBy: this.name, costMicros: cost(this.pricing, Number(json.usage?.prompt_tokens ?? 0), Number(json.usage?.completion_tokens ?? 0)) };
  }
}

/** Deterministic stand-in for tests and local work: answers with the best article's summary. Never calls a provider. */
export class FakeHelpModel implements HelpModel {
  readonly name = 'fake-help-v1';
  answer(input: HelpInput): Promise<HelpResult> {
    const top = input.articles[0];
    if (!top) {
      const text = input.locale === 'es-US' ? 'No encuentro un artículo sobre eso. El equipo de Mova puede ayudarte.' : 'I couldn\'t find an article about that. The Mova team can help.';
      return Promise.resolve({ status: 'unsure', text, steps: [], sources: [], appPath: null, usedAccount: false, servedBy: this.name, costMicros: 0 });
    }
    return Promise.resolve({ status: 'answered', text: top.summary || top.title, steps: [], sources: [top.slug], appPath: top.appPath, usedAccount: false, servedBy: this.name, costMicros: 0 });
  }
}

export class FallbackHelpModel implements HelpModel {
  readonly name: string;
  constructor(private readonly primary: HelpModel, private readonly fallback: HelpModel | null) { this.name = fallback ? `${primary.name}+${fallback.name}` : primary.name; }
  async answer(input: HelpInput): Promise<HelpResult> {
    try { return await this.primary.answer(input); }
    catch (error) { if (!this.fallback) throw error; return await this.fallback.answer(input); }
  }
}

const num = (value: string | undefined, fallback: number) => { const parsed = Number(value); return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback; };

/**
 * MOVA_HELP_AI: unset or 'off' (default) = no answers; 'fake' = local/test model; 'live' = Claude, with OpenAI as
 * the fallback when its key and model are set. Uses the concierge's keys and models unless MOVA_HELP_CLAUDE_MODEL
 * or MOVA_HELP_OPENAI_MODEL name others. Returns null when nothing usable is configured.
 */
export function helpModelFromEnv(env: (name: string) => string | undefined, fetcher: typeof fetch = fetch): HelpModel | null {
  const mode = env('MOVA_HELP_AI');
  if (mode === 'fake') return new FakeHelpModel();
  if (mode !== 'live') return null;
  const claudeKey = env('ANTHROPIC_API_KEY');
  const claudeModel = env('MOVA_HELP_CLAUDE_MODEL') || env('MOVA_CLAUDE_MODEL');
  const openAiKey = env('OPENAI_API_KEY');
  const openAiModel = env('MOVA_HELP_OPENAI_MODEL') || env('MOVA_OPENAI_MODEL');
  const claude = claudeKey && claudeModel ? new ClaudeHelpModel(claudeKey, claudeModel, { inputMicrosPerToken: num(env('MOVA_CLAUDE_INPUT_MICROS_PER_TOKEN'), 3), outputMicrosPerToken: num(env('MOVA_CLAUDE_OUTPUT_MICROS_PER_TOKEN'), 15) }, fetcher) : null;
  const openAi = openAiKey && openAiModel ? new OpenAiHelpModel(openAiKey, openAiModel, { inputMicrosPerToken: num(env('MOVA_OPENAI_INPUT_MICROS_PER_TOKEN'), 3), outputMicrosPerToken: num(env('MOVA_OPENAI_OUTPUT_MICROS_PER_TOKEN'), 15) }, fetcher) : null;
  if (claude) return new FallbackHelpModel(claude, openAi);
  return openAi;
}

/** Platform-wide Mova Help spend cap, in millionths of a dollar. MOVA_HELP_MONTHLY_CAP_MICROS overrides it. */
export const HELP_MONTHLY_CAP_MICROS = 20_000_000;
