import { expect, test } from '@playwright/test';
import { openOperatorPage } from './operator-session';

test.use({ timezoneId: 'America/New_York', viewport: { width: 320, height: 760 } });

test('Money filters paginated activity independently of the month totals', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-03-31T16:00:00Z'));
  await openOperatorPage(page, '/money');
  const requested: Array<{ start: string; end: string }> = [];
  const cursor = { id: 'e1320000-0000-4000-8000-000000000001', created_at: '2026-03-31T16:00:00+00:00' };
  await page.route('**/functions/v1/money-summary', async route => {
    const headers = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-mova-artist-business-id',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
    };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const body = route.request().postDataJSON();
    if (!body.activity_range) {
      return route.fulfill({
        headers,
        json: { data: { totals: {
          service_value_minor: body.month === '2026-03' ? 5000 : 7500, mova_processed_minor: 0,
          recorded_by_artist_minor: 0, collected_by_salon_minor: 0,
          mova_platform_fee_minor: body.month === '2026-03' ? -75 : -150,
          processor_fee_minor: 0, refunds_minor: 0, estimated_to_artist_minor: 0,
        } } },
      });
    }
    const range = body.activity_range;
    requested.push(range);
    const older = range.start === '2025-09-30';
    return route.fulfill({
      headers,
      json: { data: {
        activity: [{
          id: body.cursor ? 'second' : 'first', category: 'recorded_artist', amount_minor: 1200,
          activity_date: range.start, client_name: body.cursor ? 'Next receipt' : (older ? 'September receipt' : range.start),
          service_name: 'Silk press', payment_method: 'cash',
        }],
        next_cursor: older && !body.cursor ? cursor : null,
      } },
    });
  });
  await page.reload();

  const filter = page.getByRole('combobox', { name: 'Activity date range' });
  await expect(filter).toHaveValue('days7');
  await expect(filter.locator('option')).toHaveText(['Last 7 days', 'Last 14 days', 'Last 28 days', 'Last 3 months', 'Last 6 months', 'Custom']);
  await expect(page.getByText('Recorded payment · 2026-03-25')).toBeVisible();
  await expect(page.getByText('$50.00', { exact: true })).toBeVisible();
  await expect(page.getByText('Mova platform fee', { exact: true })).toBeVisible();
  await expect(page.getByText('-$0.75', { exact: true })).toBeVisible();
  await expect(page.getByText(/Service value counts bookings posted this month/)).toBeVisible();
  for (const [period, start] of [['days14', '2026-03-18'], ['days28', '2026-03-04'], ['months3', '2025-12-31']] as const) {
    await filter.selectOption(period);
    await expect(page.getByText('Recorded payment · ' + start)).toBeVisible();
  }

  await filter.selectOption('months6');
  await expect(page.getByText('Recorded payment · September receipt')).toBeVisible();
  await page.getByRole('button', { name: 'Load more activity' }).click();
  await expect(page.getByText('Recorded payment · Next receipt')).toBeVisible();
  await expect(page.getByText('Recorded payment · September receipt')).toBeVisible();

  await filter.selectOption('custom');
  await page.getByLabel('Start date').fill('2025-12-20');
  await page.getByLabel('End date').fill('2025-12-20');
  await page.getByRole('button', { name: 'Apply dates' }).click();
  await expect(page.getByText('Recorded payment · 2025-12-20')).toBeVisible();
  expect(requested.at(-1)).toEqual({ start: '2025-12-20', end: '2025-12-20' });
  await expect(page.getByText('$50.00', { exact: true })).toBeVisible();
  const activityRequests = requested.length;

  await page.getByLabel('Choose month').fill('2026-02');
  await expect(page.getByText('$75.00', { exact: true })).toBeVisible();
  await expect(page.getByText('-$1.50', { exact: true })).toBeVisible();
  await expect(page.getByText('Recorded payment · 2025-12-20')).toBeVisible();
  expect(requested).toHaveLength(activityRequests);
  expect(await page.locator('body').evaluate(body => body.scrollWidth)).toBeLessThanOrEqual(320);
});
