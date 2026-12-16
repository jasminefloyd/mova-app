import { expect, test } from '@playwright/test';
import { openOperatorPage } from './operator-session';

test('the approved autopilot messages path redirects to the existing template editor', async ({ page }) => {
  await openOperatorPage(page, '/growth/autopilot/messages?tab=approved');
  await expect(page).toHaveURL(/\/BID-1\/growth\/templates\?tab=approved$/);
  await expect(page.getByRole('heading', { name: 'Approved messages' })).toBeVisible();
});

test('the approved autopilot activity path redirects to the existing activity view', async ({ page }) => {
  await openOperatorPage(page, '/growth/autopilot/activity?filter=all');
  await expect(page).toHaveURL(/\/BID-1\/growth\/activity\?filter=all$/);
  await expect(page.getByRole('heading', { name: 'Activity' })).toBeVisible();
});

test('the paused Autopilot page still redirects to Growth Home', async ({ page }) => {
  await openOperatorPage(page, '/growth/autopilot');
  await expect(page).toHaveURL(/\/BID-1\/growth$/);
});
