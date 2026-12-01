import { expect, test, type Page, type Route } from '@playwright/test';
import { openOperatorPage } from './operator-session';

// P6: an existing calendar connection carried over by migration 0072 shows up on the one Google connection
// without a reconnect. Business Profile is off until its permission is granted; calendar keeps working.
const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-mova-artist-business-id', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
const carriedOver = {
  google: {
    google_account_email: 'ari.monroe@gmail.com', status: 'active', connected_at: '2026-10-01T10:00:00Z',
    calendar_enabled: true, calendar_id: 'work-calendar', business_profile_enabled: false, business_location_id: null,
    has_business_scope: false, has_calendar_scope: true,
  },
  settings: { location_ids: [], apple_feed_enabled: true },
  locations: [{ id: 'loc-1', name: 'Studio 9 Suites' }],
  feedConfigured: true,
  providerConfigured: true,
};

async function mockConnection(page: Page, status = carriedOver) {
  const actions: Array<Record<string, unknown>> = [];
  let disconnected = false;
  await page.route('**/functions/v1/calendar-google-connect', async (route: Route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const body = route.request().postDataJSON() as Record<string, unknown>;
    actions.push(body);
    if (body.action === 'disconnect') disconnected = true;
    const data = body.action === 'calendars'
      ? { calendars: [{ id: 'work-calendar', summary: 'Work', primary: true }, { id: 'personal-calendar', summary: 'Personal', primary: false }] }
      : body.action === 'set-toggles' ? { saved: true, ...body } : disconnected ? { ...status, google: null } : status;
    return route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify({ data, error: null }) });
  });
  await page.route('**/functions/v1/google-business-sync', (route) => route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify({ data: { connected: true, business_profile_ready: false, provider_configured: true, auto_send: true, last_synced_at: null, last_sync_status: 'never', sections: { profile: 'up_to_date', hours: 'up_to_date', booking_link: 'up_to_date', services_waiting: 0 }, changes: [] }, error: null }) }));
  await page.route('**/functions/v1/review-management', (route) => route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify({ data: { summary: { google_count: 0, awaiting_reply: 0 } }, error: null }) }));
  return actions;
}

test('TC-GOOGLE-CARRY-01 a calendar-only account can connect Business Profile without reconnecting Calendar', async ({ page }) => {
  await openOperatorPage(page, '/');
  await mockConnection(page);
  await page.goto('/BID-1/settings/connections');
  await page.getByRole('link', { name: 'Google, Not connected', exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/connections\/google$/);
  await expect(page.getByRole('heading', { name: 'Connect Google', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to connections', exact: true }).click();
  await page.getByRole('link', { name: 'Google Calendar, On', exact: true }).click();
  await expect(page.getByText('ari.monroe@gmail.com')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Stop calendar sync' })).toBeVisible();
  await page.getByRole('button', { name: 'Disconnect Google' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('TC-GOOGLE-CARRY-02 legacy calendar sync shows the connected account, calendar choice and stop sync', async ({ page }) => {
  await openOperatorPage(page, '/');
  const actions = await mockConnection(page);
  await page.goto('/BID-1/settings/connections/google-calendar');

  await expect(page.getByText('ari.monroe@gmail.com')).toBeVisible();
  await expect(page.getByText('Connected to Google Calendar')).toBeVisible();
  const calendar = page.locator('select');
  await expect(calendar).toHaveCSS('background-image', /data:image\/svg\+xml/);
  await expect(calendar).toHaveCSS('padding-inline-end', '40px');
  await expect(calendar).toHaveValue('work-calendar');
  await expect(calendar.locator('option')).toHaveCount(2);
  await page.getByRole('button', { name: 'Stop calendar sync' }).click();
  await expect(page.getByText('Calendar sync stopped.')).toBeVisible();
  await expect(page.getByText('Stopping calendar sync keeps your Google listing and reviews connected.', { exact: false })).toHaveCount(0);
  expect(actions).toContainEqual({ action: 'set-toggles', calendar_enabled: false });
});

test('a calendar-only user can revoke access after downgrading to Free', async ({ page }) => {
  await openOperatorPage(page, '/');
  const actions = await mockConnection(page);
  await page.route('**/functions/v1/plan-management', route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    return route.fulfill({ status: 200, headers, json: {
      data: { current_plan: { plan_key: 'free' }, plans: [], usage: {}, features: { google_calendar_sync: false } },
      error: null,
    } });
  });
  await page.goto('/BID-1/settings/connections/google-calendar');
  await expect(page.getByRole('button', { name: 'Stop calendar sync' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Disconnect Google' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Disconnect Google' }).click();
  await expect(page.getByRole('button', { name: 'Disconnect Google' })).toHaveCount(0);
  expect(actions).toContainEqual({ action: 'disconnect' });
});

test('dedicated Google Calendar shows Mova Appointments without loading a calendar picker', async ({ page }) => {
  await openOperatorPage(page, '/');
  const google = {
    ...carriedOver.google,
    calendar_dedicated: true,
    calendar_id: 'mova-appointments',
  };
  const actions = await mockConnection(page, { ...carriedOver, google });

  await page.goto('/BID-1/settings/connections/google-calendar?google=connected');
  await expect(page.getByText('Mova Appointments', { exact: true })).toBeVisible();
  await expect(page.getByText('Calendar sync is on.')).toBeVisible();
  await expect(page.locator('select')).toHaveCount(0);
  expect(actions).not.toContainEqual({ action: 'calendars' });
  await page.getByRole('button', { name: 'Reconnect Google Calendar' }).click();
  await expect(page).toHaveURL(/\/settings\/google\/connect$/);
});
