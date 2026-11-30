import { expect, test } from '@playwright/test';
import { mockAdminApi } from './admin-session';

const demo = 'e2500000-0000-4000-8000-000000000001';
const other = 'e2500000-0000-4000-8000-000000000009';

test('admin can refresh Rooted Beauty and sees no refresh control on another stylist', async ({ page }) => {
  const writes: Record<string, unknown>[] = [];
  await mockAdminApi(page, { signedIn: true, isAdmin: true, rpc: {
    mova_admin_stylist_detail: ({ p_business_id }) => ({
      business: { id: p_business_id, bid: p_business_id === demo ? 1 : 2, name: p_business_id === demo ? 'Rooted Beauty' : 'Other Studio', status: 'active' },
      profile: null,
      plan: { name: 'AI + Growth' }, metrics: {}, fee: {}, overrides: [], feedback: [],
    }),
    mova_admin_rooted_demo_refresh: body => {
      if (!body.p_refresh) return { status: 'never_refreshed' };
      writes.push(body);
      return { status: 'refreshed', refreshed_at: '2026-11-29T10:37:00Z', appointments: 16, requests: 2, reviews: 4, conversations: 2 };
    },
  } });
  await page.goto(`/admin/stylists/${demo}`);
  await expect(page.getByText('No refresh recorded yet.')).toBeVisible();
  await page.getByRole('button', { name: 'Refresh demo now' }).click();
  await expect(page.getByText('Refresh complete. Added 14 visits, 2 requests, 4 reviews and 2 conversations.')).toBeVisible();
  await expect(page.getByText(/Last refreshed/)).toBeVisible();
  expect(writes).toEqual([{ p_artist_business_id: demo, p_refresh: true }]);

  await page.goto(`/admin/stylists/${other}`);
  await expect(page.getByRole('heading', { name: /Other Studio/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Refresh demo now' })).toHaveCount(0);
});
