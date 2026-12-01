import { expect, test } from '@playwright/test';
import { calendarEventDetails } from '../../supabase/functions/_shared/calendar-event-details';
import { openOperatorPage } from './operator-session';

const event = calendarEventDetails({
  id: 'e2500000-0000-4000-8000-000000000061',
  appointment_number: 1,
  business_number: 1,
  service_name: 'Hydration treatment',
  location_name: 'Luxe Salon',
  starts_at: '2026-11-30T14:00:00Z',
  ends_at: '2026-11-30T15:00:00Z',
  status: 'confirmed',
  client_type: 'new',
  deposit_status: 'paid',
  updated_at: '2026-11-30T13:00:00Z',
}, 'https://mova-beauty.co');
const appointmentPath = new URL(event.appointmentUrl!).pathname;

test('Open in Mova lands on the exact appointment', async ({ page }) => {
  await openOperatorPage(page, appointmentPath.slice('/BID-1'.length));
  await expect(page).toHaveURL(/\/BID-1\/appointments\/AID-1$/);
  await expect(page.getByRole('heading', { name: 'Hydration treatment' })).toBeVisible();
});

test('Open in Mova preserves the appointment when the stylist must sign in', async ({ page }) => {
  await page.goto(appointmentPath);
  await expect(page).toHaveURL(/\/login\?/);
  expect(new URL(page.url()).searchParams.get('returnTo')).toBe(appointmentPath);
});
