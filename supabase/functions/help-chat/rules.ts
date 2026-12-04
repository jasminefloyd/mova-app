// Pure rules for the help-chat function (Mova Help, phases 2 and 3). No I/O here. Deno tests: rules.test.ts.

export const QUESTION_MIN = 2;
export const QUESTION_MAX = 1000;
export const HOURLY_QUESTIONS = 30;
export const DAILY_QUESTIONS = 120;
export const MAX_ARTICLES = 5;
export const HISTORY_TURNS = 6;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SCREEN = /^[a-z0-9_]{1,40}$/;

export type AskInput = { conversationId: string | null; question: string; screen: string | null; locale: 'en-US' | 'es-US' };

export function parseAsk(body: Record<string, unknown> | null): AskInput | { code: string } {
  if (!body) return { code: 'INVALID_REQUEST' };
  const question = typeof body.question === 'string' ? body.question.replace(/\s+/g, ' ').trim() : '';
  if (question.length < QUESTION_MIN || question.length > QUESTION_MAX) return { code: 'QUESTION_INVALID' };
  const conversationId = body.conversation_id == null ? null : String(body.conversation_id);
  if (conversationId !== null && !UUID.test(conversationId)) return { code: 'CONVERSATION_INVALID' };
  const screen = typeof body.screen === 'string' && SCREEN.test(body.screen) ? body.screen : null;
  return { conversationId, question, screen, locale: body.locale === 'es-US' ? 'es-US' : 'en-US' };
}

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

type Inline = { text?: unknown };
type Block = { type?: unknown; text?: unknown; content?: unknown; items?: unknown; url?: unknown; alt?: unknown; caption?: unknown; rows?: unknown; question?: unknown; answer?: unknown };

const inlineText = (runs: unknown) => (Array.isArray(runs) ? runs.map((run: Inline) => (typeof run?.text === 'string' ? run.text : '')).join('') : '');

/** An article body as plain text for the model, keeping numbered steps and callouts readable. */
export function articleText(body: unknown): string {
  if (!Array.isArray(body)) return '';
  const lines: string[] = [];
  for (const block of body as Block[]) {
    switch (block?.type) {
      case 'heading': lines.push(`## ${String(block.text ?? '')}`); break;
      case 'paragraph': case 'quote': lines.push(inlineText(block.content)); break;
      case 'callout': lines.push(`Note: ${inlineText(block.content)}`); break;
      case 'list': {
        const items = Array.isArray(block.items) ? block.items : [];
        const ordered = (block as { ordered?: unknown }).ordered === true;
        items.forEach((item, index) => lines.push(`${ordered ? `${index + 1}.` : '-'} ${inlineText(item)}`));
        break;
      }
      case 'takeaways': (Array.isArray(block.items) ? block.items : []).forEach((item) => lines.push(`- ${inlineText(item)}`)); break;
      case 'table': (Array.isArray(block.rows) ? block.rows : []).forEach((row) => lines.push(Array.isArray(row) ? row.join(' | ') : '')); break;
      case 'faq': (Array.isArray(block.items) ? block.items : []).forEach((item: Block) => lines.push(`Q: ${String(item?.question ?? '')} A: ${inlineText(item?.answer)}`)); break;
      case 'image': if (typeof block.alt === 'string') lines.push(`[Screenshot: ${block.alt}]`); break;
      default: break;
    }
  }
  return lines.filter((line) => line.trim()).join('\n');
}

/** The first screenshot in an article, to show beside the answer. Only https images. */
export function firstImage(body: unknown): { kind: 'image'; url: string; alt: string; caption?: string } | null {
  if (!Array.isArray(body)) return null;
  for (const block of body as Block[]) {
    if (block?.type === 'image' && typeof block.url === 'string' && block.url.startsWith('https://') && typeof block.alt === 'string') {
      return { kind: 'image', url: block.url, alt: block.alt, ...(typeof block.caption === 'string' && block.caption ? { caption: block.caption } : {}) };
    }
  }
  return null;
}

export type TranscriptTurn = { role: 'stylist' | 'assistant'; body: string };

/** What the Mova team receives on a hand-off: the stylist's summary, then (if they agreed) the conversation. */
export function handoffMessage(summary: string, turns: TranscriptTurn[], includeConversation: boolean, max = 4000): string {
  const head = summary.trim().slice(0, 2000);
  if (!includeConversation || turns.length === 0) return head;
  const lines = turns.map((turn) => `${turn.role === 'stylist' ? 'Stylist' : 'Mova Help'}: ${turn.body.replace(/\s+/g, ' ').trim()}`);
  let transcript = `\n\n--- Conversation with Mova Help ---\n${lines.join('\n')}`;
  if (head.length + transcript.length > max) transcript = transcript.slice(0, Math.max(0, max - head.length - 1)) + '…';
  return head + transcript;
}

export const UNAVAILABLE_TEXT = {
  'en-US': 'I can\'t answer right now, but these articles may help. You can also send this to the Mova team.',
  'es-US': 'No puedo responder ahora, pero estos artículos pueden ayudarte. También puedes enviarlo al equipo de Mova.',
} as const;
