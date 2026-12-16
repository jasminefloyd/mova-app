import { expect, test } from '@playwright/test';

const trialEnabled = process.env.VITE_TRIAL_ENABLED === 'true';
const signupPath = trialEnabled ? '/signup?from=calculator&offer=growth-trial' : '/signup?from=calculator';
const signupSelector = `a[href="${signupPath}"]`;
const signupLabel = trialEnabled ? 'Start your free trial' : 'Start free';

test('calculator offers signup above the inputs and at the bottom, even with invalid inputs', async ({ page }) => {
  await page.goto('/calculator');
  await expect(page.getByText('Free calculator · no signup · full results')).toHaveCount(0);
  await expect(page.locator('.mova-calc__hero').locator(signupSelector)).toHaveText(signupLabel);
  await expect(page.locator('.mova-calc__bottom').locator(signupSelector)).toHaveText(signupLabel);

  await page.getByLabel('Service revenue per week').fill('');
  await expect(page.getByRole('button', { name: 'See the full breakdown' })).toHaveCount(0);
  await expect(page.locator('.mova-calc__bottom').locator(signupSelector)).toBeVisible();
});

test('on mobile, closing the offer restores focus and continuing reveals the breakdown without signup', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/calculator');
  const trigger = page.getByRole('button', { name: 'See the full breakdown' });
  const heading = page.getByRole('heading', { name: 'Where every dollar goes' });
  const dialog = page.getByRole('dialog');
  await expect(heading).toHaveCount(0);

  await trigger.click();
  await expect(dialog.locator(signupSelector)).toHaveText(signupLabel);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(heading).toHaveCount(0);

  await trigger.press('Enter');
  await dialog.getByRole('button', { name: 'See the full breakdown' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport();
  await expect(page.getByRole('img', { name: 'Weekly take-home by weekly service revenue for each setup' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'See the full breakdown' })).toHaveAttribute('href', '#breakdown');
  await expect(page).toHaveURL(/\/calculator$/);

  await page.getByRole('link', { name: 'See the full breakdown' }).click();
  await expect(page).toHaveURL(/#breakdown$/);
  await page.reload();
  await expect(heading).toBeVisible();
});

test('starting signup from the breakdown offer preserves calculator attribution', async ({ page }) => {
  await page.route('**/api/calculator-event', (route) => route.fulfill({ status: 204 }));
  await page.goto('/calculator');
  await page.getByRole('button', { name: 'See the full breakdown' }).click();
  const signupEvent = page.waitForRequest((request) => request.url().endsWith('/api/calculator-event') && request.postData() === 'start_free_clicked');
  await page.getByRole('dialog').getByRole('link', { name: signupLabel, exact: true }).click();
  await signupEvent;
  await expect(page).toHaveURL(signupPath);
});
