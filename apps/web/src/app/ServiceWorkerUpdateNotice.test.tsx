import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { ServiceWorkerUpdateNotice } from './ServiceWorkerUpdateNotice';

const registerSW = vi.hoisted(() => vi.fn());
vi.mock('virtual:pwa-register', () => ({ registerSW }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

it('offsets the waiting update above tabs and keeps the same reload action when navigating', async () => {
  const update = vi.fn(async () => {});
  let showUpdate = () => {};
  registerSW.mockImplementation(({ onNeedRefresh }) => {
    showUpdate = onNeedRefresh;
    return update;
  });

  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => { root.render(<ServiceWorkerUpdateNotice hasTabBar />); });
    expect(host.querySelector('[role="status"]')).toBeNull();

    act(() => showUpdate());
    expect(host.querySelector('[role="status"]')?.classList.contains('is-above-tabs')).toBe(true);

    act(() => root.render(<ServiceWorkerUpdateNotice />));
    expect(host.querySelector('[role="status"]')?.classList.contains('is-above-tabs')).toBe(false);
    expect(registerSW).toHaveBeenCalledTimes(1);

    act(() => host.querySelector('button')?.click());
    expect(update).toHaveBeenCalledWith(true);
  } finally {
    act(() => root.unmount());
    host.remove();
  }
});
