import { afterEach, describe, expect, it, vi } from 'vitest';
import { loader } from './rooted-demo-refresh';

const run = (authorization?: string) => loader({
  request: new Request('https://mova.invalid/api/rooted-demo-refresh',
    authorization ? { headers: { Authorization: authorization } } : {}),
  params: {},
  context: {},
} as Parameters<typeof loader>[0]);

describe('Rooted Beauty refresh cron', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('rejects unauthenticated calls without contacting Supabase', async () => {
    vi.stubEnv('CRON_SECRET', 'test-scheduler-secret');
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    expect((await run()).status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('runs the default service-only refresh without accepting a business ID', async () => {
    vi.stubEnv('CRON_SECRET', 'test-scheduler-secret');
    vi.stubEnv('SUPABASE_URL', 'https://project.supabase.invalid/');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-token');
    const fetch = vi.fn().mockResolvedValue(Response.json({ status: 'refreshed', appointments: 17 }));
    vi.stubGlobal('fetch', fetch);
    const response = await run('Bearer test-scheduler-secret');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ status: 'refreshed', appointments: 17 });
    expect(fetch).toHaveBeenCalledWith('https://project.supabase.invalid/rest/v1/rpc/mova_refresh_rooted_demo', expect.objectContaining({
      method: 'POST',
      body: '{}',
      headers: expect.objectContaining({ Authorization: 'Bearer test-service-token' }),
    }));
  });
});
