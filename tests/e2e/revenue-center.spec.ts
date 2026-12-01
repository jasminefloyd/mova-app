import { expect, test } from '@playwright/test';
import { openOperatorPage } from './operator-session';

test('Revenue Center lays out tappable tiles and keeps the forecast readable at mobile widths', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 });
  await openOperatorPage(page, '/growth');
  await expect(page.getByText('Your usual month appears after three complete months of history.')).toBeVisible();

  await page.route('**/functions/v1/forecast-summary', route => route.fulfill({
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-mova-artist-business-id',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
    },
    json: { data: { forecast: {
      booked_minor: 22500, likely_minor: 68400, usual_minor: 54200,
      inputs: {
        bookedMinor: 22500, remainingHours: [9], fillRates: [0.5], avgTicketPerHourMinor: [10200],
        openLowMinor: 30900, openHighMinor: 55900, dueClients: 0, rebookConversion: 0,
        averageTicketMinor: 0, rebookLowMinor: 0, rebookHighMinor: 0, usualMonthsMinor: [54200, 54200, 54200],
      },
    } } },
  }));
  await page.reload();
  const forecast = page.locator('.mova-revenue-hero');
  await expect(forecast.getByText('$684', { exact: true }).filter({ visible: true })).toHaveCount(1);
  await expect(forecast.getByText('$225 booked')).toBeVisible();
  await expect(forecast.getByText('$542 your usual month')).toBeVisible();

  const method = forecast.locator('summary');
  const methodHeading = forecast.getByRole('heading', { name: 'How Mova estimates this' });
  await expect(method).toHaveText('How Mova estimates this');
  await expect(methodHeading).toBeHidden();
  await method.focus();
  await method.press('Enter');
  await expect(methodHeading).toBeVisible();
  await method.press('Enter');
  await expect(methodHeading).toBeHidden();

  const followUp = page.getByRole('region', { name: 'Client follow-up' });
  const pipeline = followUp.getByRole('link', { name: /Rebooking pipeline.*0 due/ });
  await expect(pipeline).toBeVisible();
  await expect(pipeline).toHaveCSS('text-decoration-line', 'none');
  const winback = followUp.getByRole('link', { name: /Win back.*0 clients overdue/ });
  await expect(winback).toBeVisible();
  const concierge = followUp.getByRole('link', { name: /Concierge/ });
  const tools = page.getByRole('region', { name: 'Tools & activity' }).getByRole('link');
  await expect(tools).toHaveText([/Marketing.*Drafts only/, /Approved messages/, /Activity/, /PricePilot.*Early access/]);

  for (const width of [320, 390, 430]) {
    await page.setViewportSize({ width, height: 780 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const left = (await pipeline.boundingBox())!;
    const right = (await winback.boundingBox())!;
    expect(left.y).toBeCloseTo(right.y, 0);
    expect(left.x + left.width).toBeLessThan(right.x);
    expect(left.width).toBeCloseTo(right.width, 0);
    expect(left.height).toBeGreaterThanOrEqual(44);
    if (await concierge.count()) {
      const full = (await concierge.boundingBox())!;
      expect(full.x).toBeCloseTo(left.x, 0);
      expect(full.x + full.width).toBeCloseTo(right.x + right.width, 0);
      expect(full.y + full.height).toBeLessThan(left.y);
    }
    const toolPositions = await Promise.all((await tools.all()).map(tile => tile.boundingBox()));
    expect(toolPositions.map(box => box?.x)).toEqual([left.x, right.x, left.x, right.x]);
    expect(toolPositions[2]!.y).toBeGreaterThan(toolPositions[0]!.y);
  }
  await pipeline.click();
  await expect(page).toHaveURL('/BID-1/growth/pipeline');
});

test('TC-SCR-32-01 Rebooking pipeline filters upcoming reminders and keeps overdue visible', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 });
  const now = new Date('2026-11-30T18:00:00.000Z');
  await openOperatorPage(page, '/growth', 'BID-1', now);
  const row = (name: string, days: number, status = 'due') => ({
    id: name, client: { display_name: name }, status,
    last_visit_at: '2026-11-15T18:00:00.000Z',
    next_due_at: new Date(now.getTime() + days * 86_400_000).toISOString(),
  });
  const pipeline = [
    row('Overdue client', -2), row('First reminder', 0.5), row('Second reminder', 2),
    row('Third reminder', 6), row('Fourth reminder', 13), row('Between two and four weeks', 21),
    ...Array.from({ length: 8 }, (_, index) => row(`Later reminder ${index + 1}`, 29 + index)),
    row('Contacted client', -3, 'contacted'), row('Rebooked client', -1, 'rebooked'),
  ];
  await page.route('**/functions/v1/revenue-center', (route) => route.fulfill({
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-mova-artist-business-id',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
    },
    json: { data: { pipeline, counts: { contacted: 1, rebooked: 1 } } },
  }));

  await page.goto('/BID-1/growth/pipeline');
  const banner = page.locator('.mova-pipeline-intro');
  await expect(banner.getByRole('heading', { name: 'How does the Rebooking Pipeline work?' })).toBeVisible();
  const lineCount = await banner.locator('p').evaluate(async (paragraph) => {
    await document.fonts.ready;
    return paragraph.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(paragraph).lineHeight);
  });
  expect(lineCount).toBeLessThan(3.01);

  const filter = page.getByRole('group', { name: 'Upcoming reminders' });
  await expect(filter.getByRole('button', { name: '7 days' })).toHaveAttribute('aria-pressed', 'true');
  const due = page.getByRole('region', { name: /^Due ·/ });
  await expect(due.getByRole('listitem')).toHaveCount(3);
  for (const [range, total] of [['24 hours', 1], ['3 days', 2], ['7 days', 3], ['14 days', 4]] as const) {
    await filter.getByRole('button', { name: range, exact: true }).click();
    await expect(due.getByRole('listitem')).toHaveCount(total);
    await expect(page.getByRole('region', { name: /^Overdue · 1$/ }).getByText('Overdue client')).toBeVisible();
    await expect(page.getByRole('region', { name: /^Contacted · 1$/ }).getByText('Contacted client')).toBeVisible();
    await expect(page.getByRole('region', { name: /^Rebooked · 1$/ }).getByText('Rebooked client')).toBeVisible();
    await expect(due.getByText('Between two and four weeks')).toBeHidden();
  }
  await filter.getByRole('button', { name: '28+ days', exact: true }).click();
  await expect(due.getByRole('heading')).toHaveText('Due · 13');
  await expect(due.getByRole('listitem')).toHaveCount(10);
  await expect(due.getByText('Between two and four weeks')).toBeVisible();
  await due.getByRole('button', { name: 'Show more in Due' }).click();
  await expect(due.getByText('Later reminder 8')).toBeVisible();
  await page.reload();
  await expect(filter.getByRole('button', { name: '28+ days', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
