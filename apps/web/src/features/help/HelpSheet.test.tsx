import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { SupabaseClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import i18n, { i18nReady } from '../../i18n';
import { HelpSheet, type ChatTurn, type HelpView } from './HelpSheet';

const card = (slug: string, title: string) => ({ id: slug, slug, title, summary: `${title} summary`, topic: 'payments', app_path: null });
const responses: Record<string, unknown> = {
  mova_help_home: { suggested: [card('how-deposits-work', 'How deposits work')], topics: [{ topic: 'payments', label: 'Payments', count: 5 }], popular: [] },
  mova_help_article: {
    ...card('how-deposits-work', 'How deposits work'), topic_label: 'Payments', app_path: 'settings/services', updated_at: '2026-12-01T00:00:00Z',
    body: [{ type: 'paragraph', content: [{ type: 'text', text: 'Deposits are taken when a client books.' }] }], related: [],
  },
};
const client = { rpc: vi.fn(async (fn: string) => ({ data: responses[fn] ?? null, error: null })) } as unknown as SupabaseClient;

async function renderSheet(view: HelpView, extra: { turns?: ChatTurn[]; onTakeMeThere?: () => void } = {}) {
  const host = document.createElement('div');
  document.body.append(host);
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    createRoot(host).render(<QueryClientProvider client={queries}>
      <HelpSheet open onClose={() => undefined} client={client} businessId="b1" screen="services" chatEnabled={false}
        view={view} history={[]} go={() => undefined} back={() => undefined} reset={() => undefined}
        turns={extra.turns ?? []} setTurns={() => undefined} conversationId={null} setConversationId={() => undefined}
        onTakeMeThere={extra.onTakeMeThere ?? (() => undefined)} onShowMe={() => undefined} />
    </QueryClientProvider>);
  });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
  return document.body;
}

describe('Mova Help sheet', () => {
  beforeAll(async () => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
    await i18nReady; await i18n.changeLanguage('en-US'); });
  it('shows help for this screen, topics, search and a way to a person', async () => {
    const text = (await renderSheet({ kind: 'home' })).textContent ?? '';
    expect(text).toContain('How deposits work');
    expect(text).toContain('Payments');
    expect(text).toContain(i18n.t('help.talkToPerson'));
    document.body.innerHTML = '';
  });
  it('shows an article with Take me there', async () => {
    const take = vi.fn();
    const body = await renderSheet({ kind: 'article', slug: 'how-deposits-work' }, { onTakeMeThere: take });
    expect(body.textContent).toContain('Deposits are taken when a client books.');
    const button = [...body.querySelectorAll('button')].find((item) => item.textContent === i18n.t('help.takeMeThere'));
    expect(button).toBeTruthy();
    await act(async () => { button!.click(); });
    expect(take).toHaveBeenCalledWith('settings/services', 'how-deposits-work');
    document.body.innerHTML = '';
  });
  it('shows a grounded answer with steps, its source and the account chip', async () => {
    const turns: ChatTurn[] = [{ role: 'stylist', text: 'How do deposits work?' }, { role: 'assistant', answer: {
      conversation_id: 'c1', message_id: 'm1', status: 'answered', text: 'Deposits come off the total.', steps: ['Open Services', 'Turn on deposit'],
      sources: [{ slug: 'how-deposits-work', title: 'How deposits work', app_path: 'settings/services' }], app_path: 'settings/services', snippet: null, used_account: true,
    } }];
    const text = (await renderSheet({ kind: 'chat' }, { turns })).textContent ?? '';
    expect(text).toContain('Deposits come off the total.');
    expect(text).toContain('Turn on deposit');
    expect(text).toContain(i18n.t('help.checkedAccount'));
    expect(text).toContain('How deposits work');
    document.body.innerHTML = '';
  });
});
