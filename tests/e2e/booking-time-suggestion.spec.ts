import { expect, test, type Page, type Route } from '@playwright/test';
import { openOperatorPage } from './operator-session';

const appointmentId = 'e2500000-0000-4000-8000-000000000065';
const locationId = 'e2500000-0000-4000-8000-000000000050';
const serviceId = 'e2500000-0000-4000-8000-000000000062';
const first = '2026-12-01T15:00:00Z';
const second = '2026-12-03T19:00:00Z';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-mova-artist-business-id, idempotency-key',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
const json = (route: Route, data: unknown, status = 200) => route.fulfill({ status, headers: cors, json: data });

async function prepare(page: Page, status: 'pending_artist' | 'confirmed', failFirstSearch = false) {
  await openOperatorPage(page, '/', 'BID-1', new Date('2026-11-30T16:00:00Z'));
  const booking = {
    id: appointmentId, appointment_number: 16, location_id: locationId, service_id: serviceId,
    client_name: 'Jordan Lee', service_name_snapshot: 'Hydration Treatment', client_locale: 'en-US', status,
    starts_at: '2026-12-02T17:30:00Z', ends_at: '2026-12-02T18:40:00Z',
    request_expires_at: '2026-12-02T14:00:00Z', artist_suggested_starts_at: null as string | null,
    deposit_due_minor: 0, balance_due_minor: 8000, service_price_minor: 8000,
  };
  const submitted: unknown[] = [];
  await page.route('**/rest/v1/mova_appointments?*', (route) => {
    if (route.request().method() === 'OPTIONS') return json(route, null);
    return json(route, new URL(route.request().url()).searchParams.has('appointment_number') ? booking : null);
  });
  let searches = 0;
  await page.route('**/functions/v1/availability-search', (route) => {
    if (route.request().method() === 'OPTIONS') return json(route, null);
    expect(route.request().postDataJSON()).toMatchObject({ location_id: locationId, service_ids: [serviceId] });
    searches += 1;
    if (failFirstSearch && searches === 1) return json(route, { data: null, error: { code: 'AVAILABILITY_UNAVAILABLE' } }, 503);
    return json(route, {
      data: {
        days: [{ date: '2026-11-30', open_count: 0 }, { date: '2026-12-01', open_count: 1 }, { date: '2026-12-03', open_count: 1 }],
        groups: [{ location_id: locationId, slots: [{ starts_at: first, local_date: '2026-12-01' }, { starts_at: second, local_date: '2026-12-03' }] }],
      },
      error: null,
    });
  });
  await page.route('**/functions/v1/booking-transition', (route) => {
    if (route.request().method() === 'OPTIONS') return json(route, null);
    const payload = route.request().postDataJSON();
    submitted.push(payload);
    if (payload.suggested_starts_at) booking.artist_suggested_starts_at = payload.suggested_starts_at;
    if (payload.artist_reschedule_starts_at) booking.starts_at = payload.artist_reschedule_starts_at;
    return json(route, { data: booking, error: null });
  });
  await page.goto('/BID-1/appointments/AID-16');
  return submitted;
}

test('a pending request opens the picker and records an offered time without confirming the request', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const submitted = await prepare(page, 'pending_artist');
  await page.getByRole('button', { name: 'Suggest a time' }).click();
  const sheet = page.getByRole('dialog', { name: 'Suggest a time' });
  await expect(sheet.getByRole('button', { name: /10:00 AM/ })).toBeVisible();
  await sheet.getByLabel('Choose a date').selectOption('2026-12-03');
  await sheet.getByRole('button', { name: /2:00 PM/ }).click();
  await sheet.getByRole('button', { name: 'Send time suggestion' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByText('Your suggested time')).toBeVisible();
  await expect(page.getByText('Thu, Dec 3 · 2:00 PM')).toBeVisible();
  await expect(page.getByText('Waiting for client', { exact: false })).toBeVisible();
  expect(submitted).toEqual([{ appointment_id: appointmentId, suggested_starts_at: second }]);
});

test('the picker can retry availability after an error', async ({ page }) => {
  await prepare(page, 'pending_artist', true);
  await page.getByRole('button', { name: 'Suggest a time' }).click();
  const sheet = page.getByRole('dialog', { name: 'Suggest a time' });
  await expect(sheet.getByRole('alert')).toBeVisible();
  await sheet.getByRole('button', { name: 'Try again' }).click();
  await expect(sheet.getByRole('button', { name: /10:00 AM/ })).toBeVisible();
});

test('the same picker reschedules confirmed appointments directly', async ({ page }) => {
  const submitted = await prepare(page, 'confirmed');
  await page.getByRole('button', { name: 'Reschedule', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Reschedule', exact: true });
  await sheet.getByRole('button', { name: /10:00 AM/ }).click();
  await sheet.getByRole('button', { name: 'Save new time' }).click();
  await expect(sheet).toHaveCount(0);
  expect(submitted).toEqual([{ appointment_id: appointmentId, artist_reschedule_starts_at: first }]);
});
