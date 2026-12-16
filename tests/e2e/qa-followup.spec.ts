import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { openOperatorPage } from './operator-session';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
const artists = JSON.parse(readFileSync(join(__dirname, 'support', 'public-artists.json'), 'utf8'));

for (const mode of ['instant', 'request'] as const) {
  test(`C02-004 guest contact validation in ${mode} booking`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const reference = artists['nia-flores'];
    const location = { ...reference.locations[0], booking_mode: mode };
    const artist = { ...reference, locations: [location] };
    const starts = new Date(Date.now() + 172_800_000).toISOString().slice(0, 10);
    const slot = { starts_at: `${starts}T15:00:00Z`, ends_at: `${starts}T16:00:00Z`, local_date: starts, local_time: '10:00', utc_offset: '-05:00', time_zone: location.time_zone, booking_mode: mode };
    const attempts: Array<{ client_email?: string; client_phone?: string }> = [];
    await page.route('**/functions/v1/public-artist', route => route.fulfill({ headers: cors, json: { data: artist } }));
    await page.route('**/functions/v1/availability-search', route => route.fulfill({ headers: cors, json: { data: { days: [{ date: starts, open_count: 1 }], groups: [{ slots: [slot] }] } } }));
    await page.route('**/functions/v1/booking-create', route => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ headers: cors, status: 204 });
      attempts.push(route.request().postDataJSON());
      return route.fulfill({ headers: cors, status: 201, json: { data: { deposit_due_minor: 0, manage_url: new URL('/privacy', page.url()).href } } });
    });
    const submit = page.getByRole('button', { name: /Book appointment|Request booking/i });
    const openDetails = async () => {
      await page.goto('/a/nia-flores/book');
      await page.locator('.mova-time-options button').first().click();
      await page.getByRole('button', { name: 'Continue' }).click();
      await page.getByLabel('Name', { exact: true }).fill('QA Guest');
    };

    await openDetails();
    await expect(submit).toBeDisabled();
    await page.getByLabel('Email', { exact: true }).fill('invalid-email');
    await expect(submit).toBeDisabled();
    await expect(page.getByLabel('Email', { exact: true })).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByText(location.name, { exact: false }).first()).toBeVisible();
    expect(attempts).toHaveLength(0);
    await page.getByLabel('Email', { exact: true }).fill('bookings@example.com');
    await submit.click();
    await expect(page).toHaveURL(/\/privacy$/);

    await openDetails();
    await page.getByLabel('Phone', { exact: true }).fill('202');
    await expect(submit).toBeDisabled();
    await page.getByLabel('Phone', { exact: true }).fill('+1 202 555 0101');
    await submit.click();
    await expect(page).toHaveURL(/\/privacy$/);
    expect(attempts.map(({ client_email, client_phone }) => [client_email, client_phone])).toEqual([
      ['bookings@example.com', undefined],
      [undefined, '+1 202 555 0101'],
    ]);
  });
}

test('S03-021 Settings links stay scoped while the page resolves identity', async ({ page }) => {
  await openOperatorPage(page, '/');
  const rows = ['profile', 'services', 'locations', 'connections', 'payments', 'plan', 'notifications', 'privacy'];
  for (const bid of ['BID-1', 'BID-2']) {
    await page.route('**/rest/v1/mova_artist_businesses?*', async route => {
      await new Promise(resolve => setTimeout(resolve, 250));
      const business = { id: bid === 'BID-1' ? 'e2500000-0000-4000-8000-000000000001' : 'e2500000-0000-4000-8000-000000000002', business_number: Number(bid.at(-1)) };
      return route.fulfill({ headers: cors, json: business });
    });
    await page.goto(`/${bid}/settings`);
    const menu = page.locator('.mova-settings-menu');
    await expect(menu).toBeVisible();
    const hrefs = await menu.getByRole('link').evaluateAll(links => links.map(link => link.getAttribute('href')));
    expect(hrefs).toEqual(rows.map(row => `/${bid}/settings/${row}`));
    for (const row of rows) {
      const target = `/${bid}/settings/${row}`;
      await menu.locator(`a[href="${target}"]`).click();
      await expect(page).toHaveURL(target);
      await page.goBack();
      await expect(menu.locator(`a[href="${target}"]`)).toBeVisible();
    }
    await page.unroute('**/rest/v1/mova_artist_businesses?*');
  }
});

test('S03-019 published profile opens with the keyboard even when popup scripts are blocked', async ({ page }) => {
  await openOperatorPage(page, '/');
  let published = true;
  await page.addInitScript(() => { window.open = () => null; });
  await page.route('**/rest/v1/mova_artist_profiles?*', route => route.fulfill({
    headers: cors, json: { display_name: 'Nia Flores', handle: 'nia-flores', is_published: published },
  }));
  await page.goto('/BID-1/settings');
  const view = page.getByRole('link', { name: 'View my page' });
  await expect(view).toHaveAttribute('href', /\/a\/nia-flores$/);
  await view.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/a\/nia-flores$/);
  await expect(page.getByRole('heading', { name: 'Nia Flores' })).toBeVisible();
  published = false;
  await page.goto('/BID-1/settings');
  await expect(page.getByRole('button', { name: /Publish my showcase/i })).toBeEnabled();
  await expect(view).toHaveCount(0);
});

test('W01-004 calculator reset restores the starting example and comparison on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await page.goto('/calculator');
  await page.getByRole('checkbox', { name: /Suite rental/i }).uncheck();
  await page.getByRole('button', { name: 'Estimate it' }).click();
  await page.getByLabel('Average ticket').fill('80');
  await page.getByLabel('Clients a week').fill('20');
  await expect(page.getByLabel('Service revenue per week')).toHaveValue('1600');
  await page.getByRole('radio', { name: 'Week', exact: true }).click();
  await page.getByRole('button', { name: /See the full breakdown/i }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'See the full breakdown' }).click();
  const breakdown = page.getByRole('heading', { name: 'Where every dollar goes' });
  await expect(breakdown).toBeVisible();
  await expect(page.getByText(/Above .* a week in services, booth pays more than commission/)).toBeVisible();

  const reset = page.getByRole('button', { name: 'Reset calculator' });
  await reset.focus();
  await page.keyboard.press('Enter');
  await expect(reset).toBeFocused();
  await expect(page.getByRole('checkbox', { name: /Suite rental/i })).toBeChecked();
  await expect(page.getByLabel('Service revenue per week')).toHaveValue('1500');
  await expect(page.getByLabel('Average ticket')).toHaveCount(0);
  await expect(page.getByRole('radio', { name: 'Year', exact: true })).toHaveAttribute('aria-checked', 'true');
  await expect(breakdown).toBeHidden();
});
