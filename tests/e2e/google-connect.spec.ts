import { expect, test, type Page, type Route } from '@playwright/test';
import { openOperatorPage } from './operator-session';

// P6 board 38b: Connect Google (separate consent for Business Profile and Calendar). Function calls are route-mocked.
const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-mova-artist-business-id', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };

async function mockBegin(page: Page, response: { status: number; body: unknown }, disconnected = false) {
  const actions: Array<{ action: string; purpose: string }> = [];
  await page.route('**/functions/v1/calendar-google-connect', async (route: Route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const body = route.request().postDataJSON();
    if (disconnected && body.action === 'status') {
      return route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify({ data: { google: null, providerConfigured: true }, error: null }) });
    }
    actions.push(body);
    return route.fulfill({ status: response.status, contentType: 'application/json', headers, body: JSON.stringify(response.body) });
  });
  return actions;
}

test('TC-GOOGLE-38B-01 explains the dedicated calendar and opens Calendar consent', async ({ page, context }) => {
  await openOperatorPage(page, '/');
  const actions = await mockBegin(page, { status: 200, body: { data: { authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth?state=fixture' }, error: null } });
  await context.route('https://accounts.google.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<p>Sign-in fixture</p>' }));
  await page.goto('/BID-1/settings/google/connect');

  await expect(page.getByRole('heading', { name: 'Connect Google' })).toBeVisible();
  await expect(page.getByText('Keep your listing up to date')).toHaveCount(0);
  await expect(page.getByText('Sync your Google Calendar')).toBeVisible();
  await expect(page.getByText(/Mova creates a Mova Appointments calendar/)).toBeVisible();
  await expect(page.getByText("Opens Google's sign-in in a new window")).toBeVisible();

  const popupPromise = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  const popup = await popupPromise;
  await expect.poll(() => popup.url()).toContain('accounts.google.com');
  expect(actions).toEqual([{ action: 'begin', purpose: 'calendar' }]);
});

test('TC-GOOGLE-38B-02 explains when Google is not set up yet, and never shows a connected state', async ({ page }) => {
  await openOperatorPage(page, '/');
  const actions = await mockBegin(page, { status: 503, body: { data: { code: 'GOOGLE_CALENDAR_NOT_CONFIGURED' }, error: { code: 'GOOGLE_CALENDAR_NOT_CONFIGURED' } } });
  await page.goto('/BID-1/settings/google/connect');
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await expect(page.getByRole('alert')).toContainText("Google isn't set up yet");
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeEnabled();
  expect(actions).toEqual([{ action: 'begin', purpose: 'calendar' }]);
});

test('Connections opens Business Profile setup directly and continues to Google', async ({ page, context }) => {
  await openOperatorPage(page, '/');
  const actions = await mockBegin(page, { status: 200, body: { data: { authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth?state=fixture' }, error: null } }, true);
  await context.route('https://accounts.google.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<p>Sign-in fixture</p>' }));
  await page.goto('/BID-1/settings/connections');
  const google = page.getByRole('link', { name: 'Google, Not connected', exact: true });
  await google.click();
  await expect(page.getByRole('heading', { name: 'Connect Google', level: 1 })).toBeVisible();
  await expect(page.getByText('Keep your listing up to date')).toBeVisible();
  await expect(page.getByText('See and reply to Google reviews')).toBeVisible();
  await expect(page.getByText('Sync your Google Calendar')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Allow Business Profile' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Back to connections', exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/connections$/);
  await google.click();
  const popupPromise = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await expect.poll(async () => (await popupPromise).url()).toContain('accounts.google.com');
  expect(actions).toEqual([{ action: 'begin', purpose: 'business' }]);
});

test('The public privacy policy describes the fields both calendars receive', async ({ page }) => {
  await page.goto('/privacy');
  await expect(page.getByRole('heading', { name: 'Privacy Policy' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What appears in connected calendars' })).toBeVisible();
  const disclosure = page.getByText(/^Google Calendar sync and the private Apple Calendar subscription/);
  await expect(disclosure).toContainText('first booked service, the appointment start and end times, the booked business location, the appointment status, whether the client is new or returning, the deposit status, and an Open in Mova link');
  await expect(disclosure).toContainText('You must sign in to Mova with access to that business');
  await expect(page.getByText(/reset the link in Settings/)).toBeVisible();
});
