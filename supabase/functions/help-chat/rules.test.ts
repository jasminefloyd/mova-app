import { articleText, firstImage, handoffMessage, parseAsk } from './rules.ts';
import { ClaudeHelpModel, FakeHelpModel, helpModelFromEnv, parseHelpAnswer, type HelpInput } from '../_shared/providers/ai/help.ts';

// Deno test (run by scripts/fn-check.mjs).
const assertEquals = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
};
const assert = (value: unknown) => { if (!value) throw new Error('expected a true value'); };

const input: HelpInput = {
  question: 'How do I make the salon confirm bookings?', locale: 'en-US', screen: 'locations', account: { locations: [] }, history: [],
  articles: [
    { slug: 'instant-vs-request', title: 'Instant booking or requests', summary: 'Each location has its own booking mode.', appPath: 'settings/locations', text: '1. Go to Settings' },
    { slug: 'block-time', title: 'Block time', summary: '', appPath: 'calendar/block-time', text: '' },
  ],
};

Deno.test('parseAsk trims and checks the question, screen and conversation', () => {
  assertEquals(parseAsk({ question: '  How do   deposits work? ', screen: 'payments', locale: 'es-US' }), { conversationId: null, question: 'How do deposits work?', screen: 'payments', locale: 'es-US' });
  assertEquals(parseAsk({ question: 'x' }), { code: 'QUESTION_INVALID' });
  assertEquals(parseAsk({ question: 'hello there', conversation_id: 'nope' }), { code: 'CONVERSATION_INVALID' });
  assertEquals((parseAsk({ question: 'hello there', screen: 'Bad Screen' }) as { screen: string | null }).screen, null);
});

Deno.test('articleText keeps steps and callouts readable for the model', () => {
  const text = articleText([
    { type: 'heading', level: 2, text: 'Steps' },
    { type: 'list', ordered: true, items: [[{ text: 'Open ' }, { text: 'Settings', bold: true }], [{ text: 'Tap Save' }]] },
    { type: 'callout', tone: 'note', content: [{ text: 'Salon collects means no deposit.' }] },
    { type: 'image', url: 'https://example.com/a.png', alt: 'The Locations screen' },
  ]);
  assertEquals(text, '## Steps\n1. Open Settings\n2. Tap Save\nNote: Salon collects means no deposit.\n[Screenshot: The Locations screen]');
});

Deno.test('firstImage only returns https screenshots', () => {
  assertEquals(firstImage([{ type: 'image', url: 'http://x/a.png', alt: 'a' }, { type: 'image', url: 'https://x/b.png', alt: 'b', caption: 'c' }]), { kind: 'image', url: 'https://x/b.png', alt: 'b', caption: 'c' });
  assertEquals(firstImage([{ type: 'paragraph', content: [] }]), null);
});

Deno.test('handoffMessage adds the conversation only when the stylist agrees, within 4000 characters', () => {
  const turns = [{ role: 'stylist' as const, body: 'Why was the deposit charged twice?' }, { role: 'assistant' as const, body: 'I am not sure.' }];
  assertEquals(handoffMessage('Double deposit', turns, false), 'Double deposit');
  assert(handoffMessage('Double deposit', turns, true).includes('Stylist: Why was the deposit charged twice?\nMova Help: I am not sure.'));
  assert(handoffMessage('x'.repeat(1900), Array.from({ length: 40 }, () => turns[0]!), true).length <= 4000);
});

Deno.test('parseHelpAnswer keeps only the sources and links it was given', () => {
  const parsed = parseHelpAnswer('{"status":"answered","answer":"Set **Luxe Salon** to Request.","steps":["1. Open Locations","Tap Edit"],"sources":["instant-vs-request","made-up"],"go_to":"https://evil.example","used_account":true}', input);
  assertEquals(parsed, { status: 'answered', text: 'Set Luxe Salon to Request.', steps: ['Open Locations', 'Tap Edit'], sources: ['instant-vs-request'], appPath: 'settings/locations', usedAccount: true });
});

Deno.test('an answer with no known source is treated as unsure', () => {
  assertEquals(parseHelpAnswer('{"status":"answered","answer":"Probably yes.","sources":["made-up"]}', input)?.status, 'unsure');
  assertEquals(parseHelpAnswer('not json', input), null);
  assertEquals(parseHelpAnswer('{"status":"maybe","answer":"x"}', input), null);
});

Deno.test('the Claude model sends one request and reports cost', async () => {
  let sent: Record<string, unknown> = {};
  const fetcher = ((_: string, init: RequestInit) => {
    sent = JSON.parse(String(init.body));
    return Promise.resolve(Response.json({ content: [{ type: 'text', text: '{"status":"answered","answer":"Use Request.","sources":["instant-vs-request"],"go_to":null}' }], usage: { input_tokens: 1000, output_tokens: 100 } }));
  }) as typeof fetch;
  const result = await new ClaudeHelpModel('key', 'claude-haiku-5-5', { inputMicrosPerToken: 1, outputMicrosPerToken: 5 }, fetcher).answer(input);
  assertEquals(result.costMicros, 1500);
  assertEquals(result.appPath, 'settings/locations');
  assert(String((sent.messages as Array<{ content: string }>)[0]!.content).includes('Use ONLY the ARTICLES'));
});

Deno.test('Mova Help is off unless configured', async () => {
  assertEquals(helpModelFromEnv(() => undefined), null);
  assertEquals(helpModelFromEnv((name) => (name === 'MOVA_HELP_AI' ? 'live' : undefined)), null);
  const fake = helpModelFromEnv((name) => (name === 'MOVA_HELP_AI' ? 'fake' : undefined));
  assert(fake instanceof FakeHelpModel);
  assertEquals((await fake!.answer({ ...input, articles: [] })).status, 'unsure');
});
