import { describe, expect, it, vi } from 'vitest';
import { isWebChatActive, webChatProviderReady } from './web-chat-gate';

vi.mock('../booking.ts', () => ({ serviceClient: vi.fn() }));

const optedIn = { enabled: true, globally_paused: false, web_chat_opted_in: true, daily_ai_turn_cap: 30, channels: { web_chat: true } };

describe('portfolio chat launch', () => {
  it('requires a fresh opt-in and immediately respects pause', () => {
    expect(isWebChatActive(optedIn)).toBe(true);
    expect(isWebChatActive({ ...optedIn, web_chat_opted_in: false })).toBe(false);
    expect(isWebChatActive({ ...optedIn, globally_paused: true })).toBe(false);
    expect(isWebChatActive({ ...optedIn, daily_ai_turn_cap: 0 })).toBe(false);
  });

  it('rejects opt-in if both configured providers reject their credentials', async () => {
    const values: Record<string, string> = {
      MOVA_CONCIERGE_WEB_CHAT_ENABLED: 'true', MOVA_CONCIERGE_MODEL: 'live',
      ANTHROPIC_API_KEY: 'test', MOVA_CLAUDE_MODEL: 'haiku',
      OPENAI_API_KEY: 'test', MOVA_OPENAI_MODEL: 'luna',
    };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 401 }));
    expect(await webChatProviderReady(name => values[name], fetcher)).toBe(false);
    expect(fetcher).toHaveBeenCalledTimes(2);
    fetcher.mockResolvedValueOnce(new Response(null, { status: 401 })).mockResolvedValueOnce(new Response(null, { status: 200 }));
    expect(await webChatProviderReady(name => values[name], fetcher)).toBe(true);
  });
});
