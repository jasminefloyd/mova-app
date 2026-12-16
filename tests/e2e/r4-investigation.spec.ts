import { expect, test, type Route } from '@playwright/test';
import { openOperatorPage } from './operator-session';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
const reply = (route: Route, data: unknown) => route.fulfill({ headers: cors, json: data });

for (const input of ['mouse', 'touch', 'keyboard'] as const) {
  test.describe(input, () => {
    test.use(input === 'touch' ? { hasTouch: true, viewport: { width: 390, height: 844 } } : { viewport: { width: 1280, height: 800 } });

    test('W01-010 Terms Privacy link can be activated', async ({ page }) => {
      await page.goto('/terms');
      const article = page.getByRole('article');
      const link = article.getByRole('link', { name: 'Privacy Policy' });
      await expect(article.getByRole('link', { name: 'hello@mova-beauty.co' })).toHaveAttribute('href', 'mailto:hello@mova-beauty.co');
      const fragment = await link.evaluate((node) => {
        const { x, y, width, height } = node.getClientRects()[0]!;
        return { x: x + width / 2, y: y + height / 2 };
      });
      expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('a')?.getAttribute('href'), fragment)).toBe('/privacy');
      if (input === 'mouse') await page.mouse.click(fragment.x, fragment.y);
      else if (input === 'touch') await page.touchscreen.tap(fragment.x, fragment.y);
      else await link.press('Enter');
      await expect(page).toHaveURL(/\/privacy$/);
      await expect(page).toHaveTitle('Privacy Policy | Mova Beauty');
      for (const mail of await article.getByRole('link', { name: 'hello@mova-beauty.co' }).all()) {
        await expect(mail).toHaveAttribute('href', 'mailto:hello@mova-beauty.co');
      }
      await expect(article.getByRole('link', { name: 'Google API Services User Data Policy' })).toHaveAttribute(
        'href', 'https://developers.google.com/terms/api-services-user-data-policy',
      );
    });

    test('S05-002 inactive service validates the location and saves once', async ({ page }) => {
      await openOperatorPage(page, '/');
      let service: Record<string, unknown> | null = null;
      let writes = 0;
      await page.route('**/rest/v1/mova_services?*', route => reply(route, service ? [service] : []));
      await page.route('**/rest/v1/rpc/mova_save_service', route => {
        if (route.request().method() === 'OPTIONS') return reply(route, null);
        writes++;
        const payload = route.request().postDataJSON();
        expect(payload.p_service).toMatchObject({ duration_minutes: 60, buffer_minutes: 10, base_price_minor: 8500, status: 'inactive' });
        expect(payload.p_locations).toHaveLength(1);
        service = { ...payload.p_service, id: payload.p_service_id, location_assignment_mode: 'selected' };
        return reply(route, payload.p_service_id);
      });
      await page.goto('/BID-1/settings/services?new=1');
      await page.getByLabel('Service name', { exact: true }).fill('QA inactive ' + input);
      await page.getByRole('textbox', { name: /What clients see/ }).fill('QA service description');
      await page.getByLabel('Buffer', { exact: true }).fill('10');
      await page.getByLabel('Price', { exact: true }).fill('85');
      await page.getByRole('switch', { name: 'Bookable' }).click();
      const location = page.getByRole('checkbox', { name: /Luxe Salon/ });
      await location.uncheck();
      const save = page.getByRole('button', { name: 'Save service' });
      const submit = () => input === 'touch' ? save.tap() : input === 'mouse' ? save.click() : save.press('Enter');
      await submit();
      await expect(page.getByRole('alert')).toContainText(/location/i);
      expect(writes).toBe(0);
      await location.check();
      await submit();
      await expect(page.getByText('QA inactive ' + input, { exact: true })).toBeVisible();
      await page.goto('/BID-1/settings/services');
      await expect(page.getByText('QA inactive ' + input, { exact: true })).toBeVisible();
      expect(writes).toBe(1);
    });
  });
}
