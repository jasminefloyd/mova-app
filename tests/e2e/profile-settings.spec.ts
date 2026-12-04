import { expect, test, type Page } from '@playwright/test';
import { openOperatorPage } from './operator-session';

// Task 3.3: Edit your profile (board 16c) with mocked tables and RPC.
const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, accept-profile, content-profile, prefer', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Content-Range': '0-0/1' };
const profile = { display_name: 'Rooted Beauty', bio: 'Healthy-hair specialist.', specialties: ['Silk press', 'Braids'], handle: 'rooted-beauty', preferred_locale: 'en-US', profile_photo_path: null, cover_photo_path: null, contact_phone: '2125550100', contact_email: 'studio@example.invalid' };

async function mock(page: Page, rpcError: string | null = null) {
  const calls: Record<string, unknown>[] = [];
  let savedSearch = { search_index_enabled: false, search_title: '', search_description: '' };
  let replyToEmail = '';
  let mailingAddress = '';
  let savedName = { first_name: 'Nia', last_name: 'Flores' };
  await page.route('**/rest/v1/mova_artist_profiles?*', (route) => route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify({ ...profile, ...savedSearch, reply_to_email: replyToEmail || null, marketing_postal_address: mailingAddress || null }) }));
  await page.route('**/rest/v1/mova_portfolio_items?*', (route) => route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify([{ media_path: 'x/1.jpg', is_published: true, sort_order: 0 }, { media_path: 'x/2.jpg', is_published: false, sort_order: 1 }]) }));
  await page.route('**/storage/v1/object/sign/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify({ signedURL: '/object/sign/fixture.jpg?token=x' }) }));
  await page.route('**/rest/v1/mova_account_names?*', (route) => route.fulfill({ status: 200, json: savedName, headers }));
  await page.route('**/rest/v1/rpc/mova_update_artist_profile_with_names', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const body = route.request().postDataJSON();
    calls.push(body);
    if (!rpcError) {
      if (typeof body.p_contact?.reply_to_email === 'string') replyToEmail = body.p_contact.reply_to_email;
      if (typeof body.p_contact?.marketing_postal_address === 'string') mailingAddress = body.p_contact.marketing_postal_address;
      savedName = { first_name: body.p_first_name, last_name: body.p_last_name };
      if (body.p_search) savedSearch = {
        search_index_enabled: body.p_search.enabled, search_title: body.p_search.title, search_description: body.p_search.description,
      };
    }
    return rpcError
      ? route.fulfill({ status: 409, contentType: 'application/json', headers, body: JSON.stringify({ code: '23505', message: rpcError, details: null, hint: null }) })
      : route.fulfill({ status: 200, contentType: 'application/json', headers, body: 'null' });
  });
  return calls;
}

test('TC-PROFILE-16C-01 edits each field and saves once something changes', async ({ page }) => {
  await openOperatorPage(page, '/');
  const calls = await mock(page);
  await page.goto('/BID-1/settings/profile');
  const save = page.getByRole('button', { name: 'Save profile' });
  await expect(save).toBeDisabled();
  await expect(page.getByText("Changing it breaks links and QR codes you've already shared.")).toBeVisible();
  await expect(page.getByRole('link', { name: 'Preview' })).toHaveAttribute('href', '/BID-1/settings/profile/preview');
  await expect(page.getByText('2 looks · 1 on your page')).toBeVisible();
  await expect(page.getByLabel('First name')).toHaveValue('Nia');
  await expect(page.getByLabel('Last name')).toHaveValue('Flores');
  await page.getByLabel('Last name').fill('O’Connor');
  await page.getByLabel('Name clients see').fill('Rooted Beauty Studio');
  await page.getByLabel('Your link').fill('rooted-studio');
  await expect(page.getByText("Saving this new link breaks links and QR codes you've already shared.")).toBeVisible();
  await page.getByLabel('About you').fill('Silk presses and braids.');
  await expect(page.getByText('24/280')).toBeVisible();
  await page.getByRole('button', { name: 'Locs' }).click();
  await page.getByRole('button', { name: 'Braids' }).click();
  await expect(save).toBeEnabled();
  await save.click();
  await expect.poll(() => calls.length).toBe(1);
  expect(calls[0]).toMatchObject({ p_first_name: 'Nia', p_last_name: 'O’Connor', p_display_name: 'Rooted Beauty Studio', p_handle: 'rooted-studio', p_bio: 'Silk presses and braids.', p_specialties: ['Silk press', 'Locs'] });
});

test('a private name edit persists after opening the profile again', async ({ page }) => {
  await openOperatorPage(page, '/');
  const calls = await mock(page);
  await page.goto('/BID-1/settings/profile');
  await page.getByLabel('Last name', { exact: true }).fill('O’Connor');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByText('Profile updated.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Last name', { exact: true })).toHaveValue('O’Connor');
  await expect(page.getByLabel('Name clients see')).toHaveValue('Rooted Beauty');
  expect(calls[0]).toMatchObject({ p_first_name: 'Nia', p_last_name: 'O’Connor', p_display_name: 'Rooted Beauty' });
});

test('Reply-To saves with the profile and can be cleared independently of the public email', async ({ page }) => {
  await openOperatorPage(page, '/');
  const calls = await mock(page);
  await page.goto('/BID-1/settings/profile');
  const replyTo = page.getByLabel(/^Reply-To email/);
  const save = page.getByRole('button', { name: 'Save profile' });
  await replyTo.fill('invalid');
  await expect(save).toBeDisabled();
  await replyTo.fill('Bookings@Example.invalid');
  await save.click();
  await expect(page.getByText('Profile updated.')).toBeVisible();
  await page.reload();
  await expect(replyTo).toHaveValue('bookings@example.invalid');
  expect(calls[0]?.p_contact).toMatchObject({ email: 'studio@example.invalid', reply_to_email: 'bookings@example.invalid' });
  await replyTo.clear();
  await save.click();
  await expect(page.getByText('Profile updated.')).toBeVisible();
  await page.reload();
  await expect(replyTo).toHaveValue('');
  expect(calls[1]?.p_contact).toMatchObject({ email: 'studio@example.invalid', reply_to_email: '' });
});

test('a marketing mailing address can be saved from the focused profile field', async ({ page }) => {
  await openOperatorPage(page, '/');
  const calls = await mock(page);
  await page.goto('/BID-1/settings/profile#marketing-mailing-address');
  const field = page.getByLabel(/^Marketing mailing address/);
  await expect(field).toBeFocused();
  const address = 'PO Box 100\nAtlanta, GA 30301\nUSA';
  await field.fill(address);
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByText('Profile updated.')).toBeVisible();
  await page.reload();
  await expect(field).toHaveValue(address);
  expect(calls[0]?.p_contact).toMatchObject({ marketing_postal_address: address });
});

test('TC-PROFILE-16C-02 greys out other specialties at five', async ({ page }) => {
  await openOperatorPage(page, '/');
  await mock(page);
  await page.goto('/BID-1/settings/profile');
  for (const name of ['Natural hair', 'Locs', 'Color']) await page.getByRole('button', { name }).click();
  await expect(page.getByText('(5 of 5)')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Kids' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Locs' })).toBeEnabled();
});

for (const [code, en, es] of [
  ['HANDLE_RESERVED', 'That link is reserved. Choose another.', 'Ese enlace está reservado. Elige otro.'],
  ['HANDLE_TAKEN', 'That link is already in use. Choose another.', 'Ese enlace ya está en uso. Elige otro.'],
] as const) {
  for (const [locale, message] of [['en-US', en], ['es-US', es]] as const) {
    test(`TC-PROFILE-16C-03 ${code} shows an error in ${locale}`, async ({ page }) => {
      await page.addInitScript((loc) => { for (const key of ['mova.locale', 'mova_artist_locale', 'i18nextLng']) localStorage.setItem(key, loc); }, locale);
      await openOperatorPage(page, '/');
      await mock(page, code);
      await page.goto('/BID-1/settings/profile');
      const handle = page.locator('.mova-profile-edit__handle input');
      await handle.fill('book');
      await page.locator('.mova-profile-edit__actions button').click();
      await expect(page.getByRole('alert')).toHaveText(message);
      await expect(handle).toHaveAttribute('aria-invalid', 'true');
    });
  }
}


test('stylist can preview, save and reset public search settings', async ({ page }) => {
  await openOperatorPage(page, '/', 'BID-1', undefined, 'e2500000-0000-4000-8000-000000000010');
  const calls = await mock(page);
  await page.goto('/BID-1/settings/profile');
  const advanced = page.locator('details').filter({ has: page.getByText('Advanced', { exact: true }) });
  await advanced.locator('summary').click();
  const title = advanced.getByLabel('Search title (optional)', { exact: true });
  await expect(title).toHaveAttribute('placeholder', 'Rooted Beauty | Silk press');
  await advanced.getByRole('checkbox', { name: 'Allow search engines to show my profile', exact: false }).check();
  await title.fill('Silk press and braids | Rooted Beauty');
  await advanced.getByRole('textbox', { name: /^Search description/ }).fill('Book a silk press or protective style.');
  await expect(advanced.getByText('Silk press and braids | Rooted Beauty', { exact: true })).toBeVisible();
  const save = page.getByRole('button', { name: 'Save profile' });
  await save.click();
  await expect.poll(() => calls[0]?.p_search).toEqual({ enabled: true, title: 'Silk press and braids | Rooted Beauty', description: 'Book a silk press or protective style.' });
  await expect(page.getByText('Profile updated.')).toBeVisible();
  await page.reload();
  await advanced.locator('summary').click();
  await expect(title).toHaveValue('Silk press and braids | Rooted Beauty');
  await advanced.getByRole('button', { name: 'Reset to suggested' }).click();
  await expect(title).toHaveValue('');
  await save.click();
  await expect.poll(() => calls[1]?.p_search).toEqual({ enabled: true, title: '', description: '' });
});
