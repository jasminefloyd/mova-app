import { expect, test } from '@playwright/test';

test('booking has noindex, profile tabs share a canonical URL, and unknown names return 404', async ({ request }) => {
  const booking = await request.get('/a/nia-flores/book');
  expect(booking.status()).toBe(200);
  expect(await booking.text()).toContain('name="robots" content="noindex,follow"');

  const profile = await request.get('/a/nia-flores?tab=services');
  expect(profile.status()).toBe(200);
  const profileHtml = await profile.text();
  expect(profileHtml).toContain('rel="canonical" href="https://mova-beauty.co/a/nia-flores"');

  expect(profileHtml).toContain('Brooklyn');
  expect(profileHtml).not.toMatch(/Private Avenue|11238/);

  for (const path of ['/unknown-public-path', '/unknown-public-path/calendar']) {
    expect((await request.get(path)).status()).toBe(404);
  }
});
