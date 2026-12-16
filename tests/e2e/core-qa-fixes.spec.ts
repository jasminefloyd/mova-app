import { expect, test, type Route } from '@playwright/test';
import { openOperatorPage } from './operator-session';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, headers: cors, contentType: 'application/json', json: body });
const preflight = (route: Route) => route.fulfill({ status: 204, headers: cors });

test('S05-002 service form preserves input on failure and retries the same creation', async ({ page }) => {
  await openOperatorPage(page, '/');
  let service: Record<string, unknown> | null = null;
  const writes: Array<{ p_service_id: string; p_service: Record<string, unknown>; p_locations: unknown[] }> = [];
  await page.route('**/rest/v1/mova_services?*', (route) => json(route, service ? [service] : []));
  await page.route('**/rest/v1/rpc/mova_save_service', async (route) => {
    if (route.request().method() === 'OPTIONS') return preflight(route);
    const payload = route.request().postDataJSON();
    writes.push(payload);
    if (writes.length === 1) return json(route, { code: 'SERVICE_SAVE_FAILED' }, 500);
    service = { ...payload.p_service, id: payload.p_service_id, location_assignment_mode: 'selected' };
    return json(route, payload.p_service_id);
  });
  await page.goto('/BID-1/settings/services?new=1');
  const save = page.getByRole('button', { name: 'Save service' });
  const name = page.getByLabel('Service name', { exact: true });
  const price = page.getByLabel('Price', { exact: true });
  await save.click();
  await expect(name).toBeFocused();
  await expect(page.getByRole('alert')).toContainText('Check the highlighted fields');
  await name.fill('QA service');
  await page.getByRole('textbox', { name: /What clients see/ }).fill('Synthetic appointment service');
  await page.getByLabel('Duration', { exact: true }).fill('60');
  await page.getByLabel('Buffer', { exact: true }).fill('10');
  await price.fill('eighty five');
  await save.click();
  await expect(price).toBeFocused();
  await expect(page.getByRole('alert')).toContainText('Enter a price');
  expect(writes).toHaveLength(0);
  await price.fill('$85.00');
  await expect(page.getByRole('checkbox', { name: /Luxe Salon/ })).toBeChecked();
  await save.click();
  await expect(page.getByRole('alert')).toContainText('Your edits are still here');
  await expect(price).toHaveValue('$85.00');
  await save.click();
  await expect(page.getByRole('strong').filter({ hasText: /^QA service$/ })).toBeVisible();
  expect(writes).toHaveLength(2);
  expect(writes[0]).toEqual(writes[1]);
  expect(writes[1]?.p_service).toMatchObject({ duration_minutes: 60, buffer_minutes: 10, base_price_minor: 8500, status: 'active' });
  expect(writes[1]?.p_locations).toHaveLength(1);
  await page.goto('/BID-1/settings/services');
  await expect(page.getByRole('strong').filter({ hasText: /^QA service$/ })).toBeVisible();
});

test('S11-013 client delete handles cancel and failure, then removes the exact record', async ({ page }) => {
  await openOperatorPage(page, '/');
  const client = { id: 'e1520000-0000-4000-8000-000000000401', client_number: 138, display_name: 'Synthetic QA Client', preferred_locale: 'en-US', created_at: '2026-12-01T12:00:00Z', visit_count: 0, phone: '+12025550224' };
  let deleted = false;
  let attempts = 0;
  for (const name of ['client-consents', 'client-notes']) {
    await page.route(`**/functions/v1/${name}`, (route) =>
      route.request().method() === 'OPTIONS' ? preflight(route) : json(route, { data: [], error: null }));
  }
  await page.route('**/functions/v1/client-crud', (route) => {
    if (route.request().method() === 'OPTIONS') return preflight(route);
    const body = route.request().postDataJSON();
    if (body.action === 'get') {
      expect(body.client_number).toBe(138);
      return json(route, { data: deleted ? null : client, error: null });
    }
    if (body.action === 'delete') {
      expect(body.client_id).toBe(client.id);
      if (++attempts === 1) return json(route, { data: { deleted: false }, error: { code: 'CLIENT_DELETE_FAILED' } });
      deleted = true;
      return json(route, { data: { deleted: true }, error: null });
    }
    return json(route, { data: body.action === 'list' && !deleted ? [client] : [], error: null });
  });
  await page.goto('/BID-1/clients/CID-138');
  await expect(page.getByRole('heading', { name: client.display_name })).toBeVisible();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const remove = page.getByRole('button', { name: 'Delete client' });
  page.once('dialog', (dialog) => dialog.dismiss());
  await remove.click();
  expect(attempts).toBe(0);
  page.once('dialog', (dialog) => dialog.accept());
  await remove.click();
  await expect(page.getByRole('alert')).toContainText('delete this client');
  page.once('dialog', (dialog) => dialog.accept());
  await remove.click();
  await expect(page).toHaveURL(/\/BID-1\/clients$/);
  const search = page.getByRole('searchbox');
  for (const term of [client.display_name, client.phone]) {
    await search.fill(term);
    await expect(page.getByRole('link', { name: new RegExp(client.display_name) })).toHaveCount(0);
  }
  await page.goto('/BID-1/clients/CID-138');
  await expect(page.getByText('This client is no longer available.')).toBeVisible();
});

test('S11-015 quick-add validates before saving, then retries without duplicating', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openOperatorPage(page, '/');
  const created = new Map<string, Record<string, unknown>>();
  let posts = 0;
  for (const name of ['client-consents', 'client-notes']) {
    await page.route(`**/functions/v1/${name}`, (route) =>
      route.request().method() === 'OPTIONS' ? preflight(route) : json(route, { data: [], error: null }));
  }
  await page.route('**/functions/v1/client-crud', (route) => {
    if (route.request().method() === 'OPTIONS') return preflight(route);
    const body = route.request().postDataJSON();
    if (body.action === 'create') {
      posts++;
      if (!created.has(body.creation_id)) created.set(body.creation_id, {
        id: body.creation_id, client_number: created.size + 1, display_name: body.display_name,
        email: body.email || null, phone: body.phone || null, preferred_locale: 'en-US',
        created_at: '2026-12-01T12:00:00Z', visit_count: 0,
      });
      if (posts === 1) return json(route, { error: { code: 'REQUEST_FAILED' } }, 503);
      return json(route, { data: created.get(body.creation_id), error: null });
    }
    const rows = [...created.values()].sort((a, b) => String(a.display_name).localeCompare(String(b.display_name)));
    return json(route, { data: body.action === 'get' ? rows.find((row) => row.client_number === body.client_number) : body.action === 'list' ? rows : [], error: null });
  });

  await page.goto('/BID-1/clients');
  const showForm = page.getByRole('button', { name: 'Add client' });
  const save = page.getByRole('button', { name: 'Save client' });
  const name = page.getByRole('textbox', { name: /^Name\b/ });
  const email = page.getByRole('textbox', { name: /^Email\b/ });
  const phone = page.getByRole('textbox', { name: /^Phone\b/ });
  await showForm.click();
  await save.click();
  await expect(name).toBeFocused();
  await expect(page.getByText('Enter a name, up to 160 characters.')).toBeVisible();
  await name.fill('  QA Phone Client  ');
  await save.click();
  await expect(phone).toBeFocused();
  await expect(page.getByText('Add a mobile number or an email.')).toBeVisible();
  await email.fill('invalid-email');
  await save.click();
  await expect(email).toBeFocused();
  await expect(page.getByText('Enter a valid email address.')).toBeVisible();
  await email.clear();
  await phone.fill('123');
  await save.click();
  await expect(page.getByText('Enter a 10-digit number or include the country code.')).toBeVisible();
  expect(posts).toBe(0);
  await expect(page).toHaveURL(/\/clients$/);

  await phone.fill('(202) 555-0224');
  await save.click();
  await expect(page.getByRole('alert')).toContainText('save this client');
  await expect(phone).toHaveValue('(202) 555-0224');
  await save.click();
  await expect(page.getByRole('heading', { name: 'QA Phone Client' })).toBeVisible();
  expect(posts).toBe(2);
  expect(created.size).toBe(1);

  await page.goto('/BID-1/clients');
  await showForm.click();
  await name.fill('Zzz QA Email Client');
  await email.fill('qa-client@example.invalid');
  await save.click();
  await expect(page.getByRole('heading', { name: 'Zzz QA Email Client' })).toBeVisible();
  expect(created.size).toBe(2);
  await page.goBack();
  const recentlyAdded = page.locator('.mova-client-row').first();
  await expect(recentlyAdded).toContainText('Zzz QA Email Client');
  await expect(recentlyAdded).toContainText('Just added');
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await expect(recentlyAdded).toContainText('Zzz QA Email Client');
  await page.reload();
  await expect(recentlyAdded).toContainText('Zzz QA Email Client');

  const search = page.getByRole('searchbox');
  for (const [text, clientName] of [['555-0224', 'QA Phone Client'], ['qa-client@example.invalid', 'QA Email Client']]) {
    await search.fill(text!);
    await expect(page.getByRole('link', { name: new RegExp(clientName!) })).toHaveCount(1);
  }
  await search.fill('There is no matching client');
  await expect(page.getByText('No clients match this view.')).toBeVisible();
});
