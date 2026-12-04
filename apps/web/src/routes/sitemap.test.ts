import { afterEach, expect, it, vi } from 'vitest';
import { loader } from './sitemap';

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it('lists only published, indexable guides at their own canonical URLs', async () => {
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-key');
  vi.stubEnv('SUPABASE_URL', 'http://127.0.0.1');
  vi.stubEnv('PUBLIC_BASE_URL', 'https://mova-beauty.co');
  const published_at = '2026-11-25T12:00:00Z';
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const url = new URL(input);
    if (url.pathname.endsWith('mova_public_sitemap')) return Response.json([]);
    expect(url.searchParams.get('noindex')).toBe('eq.false');
    expect(url.searchParams.get('status')).toBe('eq.published');
    return Response.json([
      { slug: 'indexable', published_at, canonical_url: null },
      { slug: 'self-canonical', published_at, canonical_url: 'https://mova-beauty.co/guides/self-canonical' },
      { slug: 'duplicate', published_at, canonical_url: 'https://mova-beauty.co/guides/indexable' },
      { slug: 'external', published_at, canonical_url: 'https://other.example/article' },
    ]);
  }));
  const url = new URL('https://mova-beauty.co/sitemap.xml');
  const result = await loader({ request: new Request(url), url, pattern: '/sitemap.xml', params: {}, context: {} });
  expect(result.status).toBe(200);
  const xml = await result.text();
  expect(xml).toContain('<loc>https://mova-beauty.co/guides/indexable</loc>');
  expect(xml).toContain('<loc>https://mova-beauty.co/guides/self-canonical</loc>');
  expect(xml).not.toMatch(/duplicate|external|other\.example/);
});
