import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { FakeConciergeModel } from '../../supabase/functions/_shared/providers/ai/fake';
import { handleTurn, type TurnContext } from '../../supabase/functions/_shared/concierge/turn';

const artists = JSON.parse(readFileSync(join(__dirname, 'support', 'public-artists.json'), 'utf8'));
const artist = { ...artists['nia-flores'], services: [{ ...artists['nia-flores'].services[0], name: 'Silk Press' }] };
const zone = 'America/New_York';
const location = 'location-studio';
const slot = (day: string, hour: string, localTime: string) => ({
  starts_at: day + 'T' + hour + ':00Z', ends_at: day + 'T21:30:00Z', local_date: day, local_time: localTime,
  utc_offset: '-05:00', time_zone: zone, booking_mode: 'instant' as const, location_id: location, location_name: 'Rooted Beauty',
});
const earliest = slot('2026-11-25', '14:00', '09:00');
const nearSaturday = slot('2026-11-28', '20:15', '15:15');
const cors = {
  'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

test('assistant keeps the requested service and opens a rechecked booking slot', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  let remembered: string | undefined;
  const threads = new Set<string>();
  const bookingCreates: string[] = [];
  let saturdayOpen = true;
  await page.route('**/functions/v1/public-artist', route => route.fulfill({ headers: cors, json: { data: artist } }));
  await page.route('**/functions/v1/concierge-web-chat', async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const body = route.request().postDataJSON();
    if (body.action) return route.fulfill({ headers: cors, json: { data: { messages: [] } } });
    threads.add(body.thread_id);
    const context: TurnContext = {
      stylistName: 'Rooted Beauty', bookUrl: '/a/rooted-chat/book', locale: 'en-US', languages: ['en-US'], permissions: {}, knowledge: [],
      services: [{ id: 'service-color', name: 'Silk Press', price_minor: 5000, offers: [{ locationId: location, locationName: 'Rooted Beauty', price: 5000, deposit: 0 }] }],
      webBooking: { now: new Date('2026-11-24T14:00:00Z'), timeZone: zone, allowCardDeposits: false, previousServiceId: remembered ?? '' },
    };
    const turn = await handleTurn(body.message, context, { model: new FakeConciergeModel(), findTimes: async () => [earliest, nearSaturday] });
    remembered = turn.serviceId ?? remembered;
    return route.fulfill({ headers: cors, json: { data: {
      reply: turn.reply, needs_you: turn.decision !== 'replied', service_id: turn.serviceId,
      service_choices: turn.serviceChoices, action: turn.action, times: turn.offeredTimes,
    } } });
  });
  await page.route('**/functions/v1/availability-search', route => {
    const slots = saturdayOpen ? [earliest, nearSaturday] : [earliest];
    return route.fulfill({ headers: cors, json: { data: { groups: [{ slots }], days: slots.map(item => ({ date: item.local_date, open_count: 1 })) } } });
  });
  await page.route('**/functions/v1/booking-create', route => { bookingCreates.push(route.request().url()); return route.abort(); });

  await page.goto('/a/rooted-chat');
  const footer = page.getByRole('button', { name: 'Book an appointment' }).locator('..');
  await expect(footer.getByRole('button', { name: /Ask Rooted Beauty/ })).toBeVisible();
  await page.getByRole('tab', { name: 'Services' }).click();
  await footer.getByRole('button', { name: /Ask Rooted Beauty/ }).click();
  const chat = page.getByRole('dialog', { name: 'Rooted Beauty’s assistant' });
  await expect(chat.getByRole('button', { name: 'How much is a Silk Press?' })).toBeVisible();
  await expect(chat.getByRole('button', { name: 'Where should I park?' })).toBeVisible();
  const input = chat.getByRole('textbox', { name: 'Write a message' });
  await input.fill('Are you free for a silk press on Saturday at 3?');
  await input.press('Enter');
  await expect(chat.getByText(/3:00 PM isn’t available/)).toBeVisible();
  await expect(chat.getByRole('link', { name: /Nov 28.*3:15 PM/ })).toBeVisible();
  await input.fill('I want to book the next available');
  await input.press('Enter');
  await expect(chat.getByText(/next available times for Silk Press/)).toBeVisible();
  await expect(chat.getByRole('link', { name: /Nov 25.*9:00 AM/ }).first()).toBeVisible();
  await input.fill('slik press??');
  await input.press('Enter');
  await expect(chat.getByText(/next available times for Silk Press/)).toHaveCount(2);
  expect(threads.size).toBe(1);
  await page.setViewportSize({ width: 1200, height: 750 });
  expect((await chat.boundingBox())?.width).toBeLessThan(500);
  await page.setViewportSize({ width: 320, height: 430 });
  const composer = (await input.boundingBox())!;
  expect(composer.y + composer.height).toBeLessThanOrEqual(430);
  expect(composer.width).toBeGreaterThan(150);
  await chat.getByRole('link', { name: /Nov 28.*3:15 PM/ }).first().click();
  await expect(page).toHaveURL(/service_id=service-color&location_id=location-studio&starts_at=/);
  await expect(page.getByRole('button', { name: '3:15 PM', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Continue' })).toBeEnabled();
  saturdayOpen = false;
  await page.reload();
  await expect(page.getByText('This time is no longer available. Please choose another time.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue' })).toHaveCount(0);
  expect(bookingCreates).toEqual([]);
});

test('suggested questions open a service and handed-off replies return to the same chat', async ({ page }) => {
  let sentToStylist = false;
  let showReply = false;
  let thread: string | undefined;
  await page.route('**/functions/v1/concierge-web-chat', async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const body = route.request().postDataJSON();
    if (body.action) {
      const messages = showReply && thread === body.thread_id ? [{ id: 'artist-reply-1', body: 'I can help with that.' }] : [];
      return route.fulfill({ headers: cors, json: { data: { messages } } });
    }
    thread = body.thread_id;
    if (body.message === 'How much is a Silk Press?') return route.fulfill({
      headers: cors, json: { data: { reply: 'Silk Press is $65.', service_id: 'service-color', action: 'service' } },
    });
    sentToStylist = true;
    return route.fulfill({ headers: cors, json: { data: { reply: 'The stylist can help.', needs_you: true } } });
  });
  await page.goto('/a/rooted-chat');
  const ask = page.getByRole('button', { name: /Ask Rooted Beauty/ });
  await ask.click();
  const chat = page.getByRole('dialog');
  await chat.getByRole('button', { name: 'How much is a Silk Press?' }).click();
  await expect(chat.getByText('Silk Press is $65.')).toBeVisible();
  await chat.getByRole('link', { name: 'View service' }).click();
  await expect(chat).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'Services' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#service-service-color')).toBeVisible();

  await ask.click();
  await chat.getByRole('textbox').fill('I need to talk to the stylist about a refund.');
  await chat.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(chat.getByText('Sent to Rooted Beauty')).toBeVisible();
  expect(sentToStylist).toBe(true);
  await chat.getByRole('button', { name: 'Close chat' }).click();
  await expect(ask).toBeFocused();
  showReply = true;
  await ask.click();
  await expect(chat.getByText('I can help with that.')).toBeVisible();
});
