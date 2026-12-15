import { expect, test, type Page, type Route } from '@playwright/test';
import { openOperatorPage } from './operator-session';

// Tasks 3.1 and 3.2: How you get paid (boards 16a and 16b) with mocked Edge Functions.
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-mova-artist-business-id', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (route: Route, data: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify({ data, error: status >= 400 ? data : null }) });
const settings = { cash_enabled: true, other_enabled: false, zelle_available: false, platform_fee_bps: 150, salon_locations: ['Rooted Beauty Salon'] };
const row = (status: string, charges: boolean, payouts: boolean) => ({ account_type: 'standard', status, charges_enabled: charges, payouts_enabled: payouts, details_submitted: true, last_checked_at: null });

async function mock(page: Page, connected: unknown, payouts: unknown = null) {
  const saves: unknown[] = [];
  await page.route('**/functions/v1/payment-settings', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const body = route.request().postDataJSON();
    if (body.action === 'save') { saves.push(body); return json(route, { cash_enabled: body.cash_enabled, other_enabled: body.other_enabled }); }
    return json(route, settings);
  });
  await page.route('**/functions/v1/stripe-connect-onboard', (route) => route.request().method() === 'OPTIONS'
    ? route.fulfill({ status: 204, headers: cors })
    : json(route, { connected, payouts, dashboard_url: 'https://dashboard.stripe.com/test/dashboard', test_mode: true }));
  return saves;
}

const card = (page: Page) => page.locator('.mova-payment-settings__stripe');

test('TC-PAY-16A-01 not set up shows the fee and the Connect button', async ({ page }) => {
  await openOperatorPage(page, '/');
  await mock(page, null);
  await page.goto('/BID-1/settings/payments');
  await expect(page.getByRole('heading', { name: 'How you get paid' })).toBeVisible();
  await expect(card(page).getByTestId('stripe-state')).toHaveText('Not set up');
  await expect(card(page).getByText('Mova fee 1.5% per card payment')).toBeVisible();
  await expect(card(page).getByRole('button', { name: 'Connect with Stripe' })).toBeVisible();
  await expect(page.getByText('Zelle')).toHaveCount(0);
  await expect(page.getByText('Rooted Beauty Salon collects for you.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Change in Locations & hours' })).toHaveAttribute('href', '/BID-1/settings/locations');
});

test('TC-PAY-16A-02 in review explains that card payments are not on yet', async ({ page }) => {
  await openOperatorPage(page, '/');
  await mock(page, row('pending', false, false));
  await page.goto('/BID-1/settings/payments');
  await expect(card(page).getByTestId('stripe-state')).toHaveText('In review');
  await expect(card(page).getByText('Stripe is checking your details.', { exact: false })).toBeVisible();
  await expect(card(page).getByRole('button', { name: 'Continue Stripe setup' })).toBeVisible();
});

test('TC-PAY-16A-03 action needed raises an alert', async ({ page }) => {
  await openOperatorPage(page, '/');
  await mock(page, row('restricted', true, false));
  await page.goto('/BID-1/settings/payments');
  await expect(card(page).getByTestId('stripe-state')).toHaveText('Action needed');
  await expect(card(page).getByRole('alert')).toContainText('Stripe needs one more thing.');
  await expect(card(page).getByRole('button', { name: 'Fix in Stripe' })).toBeVisible();
});

test('TC-PAY-16B-01 active shows card payments, bank, schedule, See payouts and Open Stripe', async ({ page }) => {
  await openOperatorPage(page, '/');
  await mock(page, row('active', true, true), { bank_last4: '4821', bank_name: 'STRIPE TEST BANK', interval: 'weekly', weekly_anchor: 'friday', monthly_anchor: null, delay_days: 2 });
  await page.goto('/BID-1/settings/payments');
  await expect(card(page).getByTestId('stripe-state')).toHaveText('Active');
  await expect(card(page).getByText('Card payments')).toBeVisible();
  await expect(card(page).getByTestId('payout-bank')).toHaveText('Stripe Test Bank •••• 4821');
  await expect(card(page).getByTestId('payout-schedule')).toHaveText('Weekly on Friday');
  await expect(card(page).getByRole('link', { name: 'See payouts' })).toHaveAttribute('href', '/BID-1/money');
  await expect(card(page).getByRole('link', { name: 'Open Stripe' })).toHaveAttribute('href', /^https:\/\/dashboard\.stripe\.com\//);
});

test('TC-PAY-16A-04 Save stays disabled until a switch changes, then writes the settings', async ({ page }) => {
  await openOperatorPage(page, '/');
  const saves = await mock(page, null);
  await page.goto('/BID-1/settings/payments');
  const save = page.getByRole('button', { name: 'Save payment settings' });
  await expect(save).toBeDisabled();
  await page.locator('label.mova-toggle', { hasText: 'Other' }).click();
  await expect(page.getByRole('switch', { name: /Other/ })).toBeChecked();
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.getByRole('button', { name: 'Saved' })).toBeDisabled();
  expect(saves).toEqual([{ action: 'save', cash_enabled: true, other_enabled: true }]);
});

test('S06-001 Other stays off across reload and another tab after a confirmed save', async ({ page, context }) => {
  await openOperatorPage(page, '/');
  let recorded = { cash_enabled: true, other_enabled: true };
  let shouldReject = true;
  const handler = async (route: Route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const body = route.request().postDataJSON();
    if (body.action === 'save' && !shouldReject) {
      recorded = { cash_enabled: body.cash_enabled, other_enabled: body.other_enabled };
    }
    return json(route, { ...settings, ...recorded });
  };
  await page.route('**/functions/v1/payment-settings', handler);
  await page.goto('/BID-1/settings/payments');
  const other = page.getByRole('switch', { name: /Other/ });
  const save = page.getByRole('button', { name: 'Save payment settings' });
  await other.uncheck();
  await save.click();
  await expect(page.getByRole('alert')).toContainText("couldn't save your payment settings");
  await expect(other).not.toBeChecked();
  shouldReject = false;
  await save.click();
  await expect(page.getByRole('button', { name: 'Saved' })).toBeDisabled();
  await page.reload();
  await expect(other).not.toBeChecked();
  await expect(page.getByRole('switch', { name: /^Cash/ })).toBeChecked();
  const second = await context.newPage();
  await openOperatorPage(second, '/');
  await second.route('**/functions/v1/payment-settings', handler);
  await second.goto('/BID-1/settings/payments');
  const secondOther = second.getByRole('switch', { name: /Other/ });
  await expect(secondOther).not.toBeChecked();
  await second.route('**/rest/v1/mova_payment_method_settings?*', (route) =>
    route.request().method() === 'OPTIONS'
      ? route.fulfill({ status: 204, headers: cors })
      : route.fulfill({ status: 200, headers: cors, json: { ...recorded, pay_links_enabled: true } }));
  await second.route('**/rest/v1/mova_appointments?*', (route) => {
    if (!new URL(route.request().url()).searchParams.has('appointment_number')) return route.fallback();
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    return route.fulfill({ status: 200, headers: cors, json: {
      id: 'e1520000-0000-4000-8000-000000000501', appointment_number: 1,
      client_name: 'Synthetic QA Client', client_locale: 'en-US', service_name_snapshot: 'QA service',
      location_id: 'e2500000-0000-4000-8000-000000000050', balance_due_minor: 8500,
    } });
  });
  await second.goto('/BID-1/appointments/AID-1/pay');
  await expect(second.getByRole('radio', { name: 'Cash', exact: true })).toBeVisible();
  await expect(second.getByRole('radio', { name: 'Other', exact: true })).toHaveCount(0);
  await second.goto('/BID-1/settings/payments');
  await secondOther.check();
  await second.getByRole('button', { name: 'Save payment settings' }).click();
  await expect(second.getByRole('button', { name: 'Saved' })).toBeDisabled();
  await page.reload();
  await expect(other).toBeChecked();
  await second.goto('/BID-1/appointments/AID-1/pay');
  await expect(second.getByRole('radio', { name: 'Other', exact: true })).toBeVisible();
});
