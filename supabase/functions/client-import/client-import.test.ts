import { parseClientImportCsv } from '../../../packages/domain/src/client-import.ts';
import { importEndpoint } from '../_shared/clients.ts';

Deno.test('S11-003 preview and commit classify the same CSV rows', async () => {
  const env = { SUPABASE_URL: 'http://supabase.local', SUPABASE_ANON_KEY: 'test-anon', SUPABASE_SERVICE_ROLE_KEY: 'test-service' };
  const previous = Object.fromEntries(Object.keys(env).map((key) => [key, Deno.env.get(key)]));
  for (const [key, value] of Object.entries(env)) Deno.env.set(key, value);
  const originalFetch = globalThis.fetch;
  const businessId = 'e1530000-0000-4000-8000-000000000001';
  const actorId = 'e1530000-0000-4000-8000-000000000002';
  const existingId = 'e1530000-0000-4000-8000-000000000003';
  const commits: Array<Record<string, unknown>> = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    if (url.pathname === '/auth/v1/user') return Response.json({ id: actorId, role: 'authenticated' });
    if (url.pathname === '/rest/v1/mova_artist_memberships') return Response.json([{ artist_business_id: businessId }]);
    if (url.pathname === '/rest/v1/mova_clients') {
      if (url.searchParams.get('artist_business_id') !== `eq.${businessId}` || init?.method !== 'GET') throw new Error('UNSCOPED_PREVIEW');
      return Response.json([{ id: existingId, display_name: 'Existing', email_normalized: 'existing@example.invalid', phone_normalized: null }]);
    }
    if (url.pathname === '/rest/v1/mova_client_import_batches') return Response.json([]);
    if (url.pathname === '/rest/v1/rpc/mova_client_import_commit') {
      commits.push(JSON.parse(String(init?.body)));
      return Response.json({ imported: 1, merged: 1 });
    }
    throw new Error('UNEXPECTED_REQUEST');
  };

  const rows = parseClientImportCsv([
    'first_name,last_name,email,phone',
    'Ada,Example,ada@example.invalid,(202) 555-0101',
    'Ada,Example,ADA@example.invalid,+1 202 555 0101',
    ',,broken,123',
    'Other,Example,ada@example.invalid,',
    'Existing,Example,existing@example.invalid,',
  ].join('\r\n'));
  const request = (action: string, input = rows) => importEndpoint(new Request('http://localhost/client-import', {
    method: 'POST', headers: { authorization: 'Bearer test-stylist', 'x-mova-artist-business-id': businessId, 'Idempotency-Key': 'qa-import-key' },
    body: JSON.stringify({ action, rows: input }),
  }));

  try {
    const preview = await (await request('preview')).json();
    const statuses = preview.data.preview.map((row: { status: string }) => row.status).join(',');
    if (statuses !== 'new,duplicate,invalid,review,match' || preview.data.preview[0].name !== 'Ada Example' || commits.length) {
      throw new Error('INCORRECT_IMPORT_PREVIEW');
    }
    if ((await request('commit')).status !== 400 || commits.length) throw new Error('UNRESOLVED_ROW_WAS_WRITTEN');
    const resolved = rows.map((row, i) => i === 3 ? { ...row, decision: 'skip' } : row);
    if ((await request('commit', resolved)).status !== 200) throw new Error('RESOLVED_IMPORT_FAILED');
    const accepted = commits[0]?.p_rows as Array<Record<string, unknown>>;
    if (accepted.length !== 2 || accepted[0].decision !== 'new' || accepted[0].phone_normalized !== '12025550101' ||
        accepted[1].decision !== 'merge' || accepted[1].target_client_id !== existingId) throw new Error('INCORRECT_IMPORT_COMMIT');
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  }
});
