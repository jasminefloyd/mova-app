import { expect, test, type Route } from '@playwright/test';
import { openOperatorPage } from './operator-session';

const appointmentId = 'e2500000-0000-4000-8000-000000000061';
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-mova-artist-business-id, idempotency-key',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
const json = (route: Route, data: unknown, status = 200) => route.fulfill({ status, headers: cors, json: data });

test('record payment stays available after completing a visit until the balance is paid', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openOperatorPage(page, '/');
  const booking = {
    id: appointmentId, appointment_number: 1, client_id: null, status: 'confirmed',
    starts_at: '2026-11-30T15:30:00Z', ends_at: '2026-11-30T16:40:00Z',
    service_id: 'e2500000-0000-4000-8000-000000000062', service_name_snapshot: 'Hydration Treatment',
    client_name: 'Jordan Lee', client_locale: 'en-US', deposit_due_minor: 0, service_price_minor: 8000, balance_due_minor: 8000,
    location_id: 'e2500000-0000-4000-8000-000000000050',
  };
  const amounts: number[] = [];
  await page.route('**/rest/v1/mova_appointments?*', (route) => {
    if (route.request().method() === 'OPTIONS') return json(route, null);
    return json(route, new URL(route.request().url()).searchParams.has('appointment_number') ? booking : null);
  });
  await page.route('**/functions/v1/booking-transition', (route) => {
    if (route.request().method() === 'OPTIONS') return json(route, null);
    expect(route.request().postDataJSON()).toEqual({ appointment_id: appointmentId, to_status: 'completed' });
    booking.status = 'completed';
    return json(route, { data: { status: booking.status }, error: null });
  });
  await page.route('**/functions/v1/manual-payment-record', (route) => {
    if (route.request().method() === 'OPTIONS') return json(route, null);
    const payment = route.request().postDataJSON();
    expect(payment).toMatchObject({ appointment_id: appointmentId, method: 'cash', collector: 'artist' });
    expect(booking.status).toBe('completed');
    amounts.push(payment.amount_minor);
    booking.balance_due_minor -= payment.amount_minor;
    return json(route, { data: { status: 'succeeded' }, error: null }, 201);
  });

  await page.goto('/BID-1/appointments/AID-1');
  await page.getByRole('button', { name: 'Mark complete' }).click();
  await expect(page.getByText('Completed', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Mark complete' })).toHaveCount(0);
  const paymentButton = page.getByRole('button', { name: 'Record payment' });

  await paymentButton.click();
  await expect(page.getByRole('heading', { name: 'Get paid' })).toBeVisible();
  await page.getByRole('radio', { name: 'Cash', exact: true }).check();
  await page.getByRole('textbox', { name: 'Amount' }).fill('30');
  await page.getByRole('button', { name: 'Save cash payment' }).click();

  await expect(page.getByText('$50.00', { exact: true })).toBeVisible();
  await paymentButton.click();
  await page.getByRole('radio', { name: 'Cash', exact: true }).check();
  await expect(page.getByRole('textbox', { name: 'Amount' })).toHaveValue('50.00');
  await page.getByRole('button', { name: 'Save cash payment' }).click();

  await expect(page.getByText('Completed', { exact: true })).toBeVisible();
  await expect(page.locator('.mova-appointment-detail__balance')).toHaveText('Balance due$0.00');
  await expect(paymentButton).toHaveCount(0);
  expect(amounts).toEqual([3000, 5000]);
});

test('the narrow appointment footer aligns its actions and cancellation requires confirmation from More', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await openOperatorPage(page, '/appointments/AID-1');
  const transitions: unknown[] = [];
  await page.route('**/functions/v1/booking-transition', (route) => {
    if (route.request().method() === 'OPTIONS') return json(route, null);
    transitions.push(route.request().postDataJSON());
    return json(route, { data: { status: 'cancelled' }, error: null });
  });

  const footer = page.locator('.mova-appointment-detail__actions');
  const complete = footer.getByRole('button', { name: 'Mark complete' });
  const payment = footer.getByRole('button', { name: 'Record payment' });
  const reschedule = footer.getByRole('button', { name: 'Reschedule' });
  await expect(payment).toBeVisible();
  await expect(reschedule).toBeVisible();
  await expect(footer.getByRole('button')).toHaveCount(3);
  const [primary, left, right] = await Promise.all([complete.boundingBox(), payment.boundingBox(), reschedule.boundingBox()]);
  expect(left?.width).toBeCloseTo(right?.width ?? 0);
  expect(left?.height).toBeCloseTo(right?.height ?? 0);
  expect(left?.x).toBeCloseTo(primary?.x ?? 0);
  expect((right?.x ?? 0) + (right?.width ?? 0)).toBeCloseTo((primary?.x ?? 0) + (primary?.width ?? 0));
  expect(right?.x ?? 0).toBeGreaterThan((left?.x ?? 0) + (left?.width ?? 0));
  await expect(payment.locator('.mova-icon')).toBeVisible();
  await expect(reschedule.locator('.mova-icon')).toBeVisible();

  async function openCancellation() {
    await page.getByRole('button', { name: 'More options', exact: true }).click();
    await page.getByRole('dialog', { name: 'More' }).getByRole('button', { name: 'Cancel appointment' }).click();
    return page.getByRole('dialog', { name: 'Cancel this appointment?' });
  }
  const confirmation = await openCancellation();
  await expect(confirmation).toBeVisible();
  expect(transitions).toHaveLength(0);
  await confirmation.getByRole('button', { name: 'Keep appointment', exact: true }).last().click();
  await expect(confirmation).toHaveCount(0);
  expect(transitions).toHaveLength(0);
  await openCancellation();
  await confirmation.getByRole('button', { name: 'Confirm cancellation' }).click();
  await expect.poll(() => transitions).toEqual([{ appointment_id: appointmentId, to_status: 'cancelled' }]);
});

for (const scenario of [
  { kind: 'partial', amountMinor: 350, amount: '3.50', paymentStatus: 'partially_refunded' },
  { kind: 'full', amountMinor: 1000, amount: '10.00', paymentStatus: 'refunded' },
]) {
test(`${scenario.kind} refund confirmation reads the Edge Function response and updates the appointment`, async ({ page }) => {
  await openOperatorPage(page, '/');
  const payment = { id: 'e2500000-0000-4000-8000-000000000081', provider: 'stripe', collector: 'mova_processed', provider_payment_id: 'pi_test', method: 'card', status: 'succeeded', amount_minor: 1000 };
  const refunds: Record<string, unknown>[] = [];
  await page.route('**/rest/v1/mova_payments?*', (route) => json(route, [payment]));
  await page.route('**/rest/v1/mova_payment_refunds?*', (route) => json(route, refunds));
  await page.route('**/functions/v1/refund-request', (route) => {
    if (route.request().method() === 'OPTIONS') return json(route, null);
    expect(route.request().postDataJSON()).toEqual({ payment_id: payment.id, amount_minor: scenario.amountMinor });
    refunds.push({ id: 'e2500000-0000-4000-8000-000000000082', payment_id: payment.id, status: 'succeeded', amount_minor: scenario.amountMinor });
    payment.status = scenario.paymentStatus;
    return json(route, { data: { refund_id: refunds[0]?.id, status: 'succeeded' }, error: null, request_id: 'qa-refund' });
  });
  await page.goto('/BID-1/appointments/AID-1');
  await page.getByRole('button', { name: 'Refund', exact: true }).click();
  if (scenario.kind === 'partial') {
    await page.getByRole('button', { name: 'Partial refund' }).click();
    await page.getByRole('textbox', { name: 'Refund amount' }).fill(scenario.amount);
  }
  await page.getByRole('button', { name: 'Review confirmation' }).click();
  await page.getByRole('button', { name: 'Submit refund' }).click();
  await expect(page.getByRole('dialog', { name: 'Confirm this refund' })).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: `Refund confirmed by Stripe · $${scenario.amount}` })).toBeVisible();
  await expect(page.getByText('Stripe could not confirm the refund', { exact: false })).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.mova-appointment-detail__refund-row').getByText(`Refund confirmed by Stripe · $${scenario.amount}`)).toBeVisible();
});
}
