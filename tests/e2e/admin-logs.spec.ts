import { expect, test } from '@playwright/test';
import type { SystemLogRow } from '../../apps/web/src/features/admin/admin-api';
import { mockAdminApi } from './admin-session';

const logs: SystemLogRow[] = Array.from({ length: 67 }, (_, index) => ({
  id: String(67 - index).padStart(2, '0'),
  occurred_at: '2026-12-03T12:00:00Z',
  level: index < 4 ? 'error' : 'info',
  source: 'function',
  event_name: `event-${String(index + 1).padStart(2, '0')}`,
  request_id: null,
  route_or_function: null,
  http_status: null,
  duration_ms: null,
  user_id: null,
  artist_business_id: null,
  bid: null,
  business_name: null,
  client_id: null,
  error_code: null,
  message: '',
  context: {},
}));

test('pages through filtered logs and exports across pages', async ({ page }) => {
  const queries: Record<string, unknown>[] = [];
  await mockAdminApi(page, {
    signedIn: true, isAdmin: true,
    rpc: {
      mova_admin_logs_search: (query) => {
        queries.push(query);
        const matching = logs.filter((row) => (!query.p_level || row.level === query.p_level)
          && (typeof query.p_before_id !== 'string' || row.id < query.p_before_id));
        const limit = Number(query.p_limit);
        return { rows: matching.slice(0, limit), has_more: matching.length > limit };
      },
      mova_admin_logs_exported: () => null,
    },
  });

  await page.goto('/admin/logs');
  const rows = page.locator('.logs-table tbody tr');
  const nav = page.getByRole('navigation', { name: 'System logs pagination' });
  const next = nav.getByRole('button', { name: 'Next' });
  const previous = nav.getByRole('button', { name: 'Previous' });

  await expect(rows).toHaveCount(30);
  await expect(previous).toBeDisabled();
  await next.click();
  await expect(rows.first()).toContainText('event-31');
  expect(queries[1]).toMatchObject({ p_limit: 30, p_before: logs[29]?.occurred_at, p_before_id: logs[29]?.id });
  await next.click();
  await expect(rows).toHaveCount(7);
  await expect(next).toBeDisabled();

  const downloadReady = page.waitForEvent('download');
  await page.getByRole('button', { name: /^Export CSV/ }).click();
  const stream = await (await downloadReady).createReadStream();
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  const csv = Buffer.concat(chunks).toString('utf8');
  expect(csv.split('\r\n')).toHaveLength(68);
  expect(csv).toContain('event-01');
  expect(csv).toContain('event-67');

  await previous.click();
  await expect(rows.first()).toContainText('event-31');
  await page.locator('select').filter({ has: page.locator('option', { hasText: 'All levels' }) }).selectOption('error');
  await expect(rows).toHaveCount(4);
  expect(queries.at(-1)).toMatchObject({ p_level: 'error', p_before: null, p_before_id: null });
  await expect(nav).toHaveCount(0);
});
