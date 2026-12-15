import { clientsEndpoint } from '../_shared/clients.ts';

Deno.test('S11-015 client creation rejects invalid inputs and returns the same record after a lost response', async () => {
  const env = { SUPABASE_URL: 'http://supabase.local', SUPABASE_ANON_KEY: 'test-anon', SUPABASE_SERVICE_ROLE_KEY: 'test-service' };
  const previous = Object.fromEntries(Object.keys(env).map((key) => [key, Deno.env.get(key)]));
  for (const [key, value] of Object.entries(env)) Deno.env.set(key, value);
  const originalFetch = globalThis.fetch;
  const userId = 'e1550000-0000-4000-8000-000000000001';
  const businessId = 'e1550000-0000-4000-8000-000000000002';
  const clientId = 'e1550000-0000-4000-8000-000000000003';
  let insertCount = 0;
  let stored: Record<string, unknown> | undefined;

  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    if (url.pathname === '/auth/v1/user') return Response.json({ id: userId, role: 'authenticated' });
    if (url.pathname === '/rest/v1/mova_artist_memberships') return Response.json([{ artist_business_id: businessId }]);
    if (url.pathname !== '/rest/v1/mova_clients') throw new Error('UNEXPECTED_REQUEST');
    if (init?.method === 'POST') {
      insertCount++;
      const data = JSON.parse(String(init.body));
      if (data.id !== clientId || data.artist_business_id !== businessId || data.created_by !== userId ||
        data.display_name !== 'Synthetic client' || data.phone_normalized !== '447700900123' ||
        url.searchParams.get('on_conflict') !== 'id' || !new Headers(init.headers).get('prefer')?.includes('ignore-duplicates')) {
        throw new Error('INCORRECT_INSERT');
      }
      if (stored) return Response.json([]);
      stored = { ...data, client_number: 17 };
      return Response.json([stored], { status: 201 });
    }
    if (url.searchParams.get('id') !== `eq.${clientId}` || url.searchParams.get('artist_business_id') !== `eq.${businessId}` ||
      url.searchParams.get('created_by') !== `eq.${userId}`) throw new Error('UNSCOPED_RETRY');
    return Response.json(stored ? [stored] : []);
  };

  const create = (fields: Record<string, unknown>) => clientsEndpoint(new Request('http://local/client-crud', {
    method: 'POST',
    headers: { authorization: 'Bearer test-stylist', 'x-mova-artist-business-id': businessId },
    body: JSON.stringify({ action: 'create', creation_id: clientId, ...fields }),
  }));

  try {
    for (const input of [{ display_name: ' ' }, { display_name: 'Synthetic client' },
      { display_name: 'Synthetic client', email: 'broken' },
      { display_name: 'Synthetic client', phone: 'abc2025550224' }]) {
      const response = await create(input);
      if (response.status !== 400 || insertCount !== 0) throw new Error('INVALID_CLIENT_WAS_WRITTEN');
    }

    const fields = { display_name: ' Synthetic client ', phone: ' +44 7700 900123 ' };
    const first = await create(fields);
    const again = await create(fields);
    const firstClient = (await first.json()).data;
    const repeated = (await again.json()).data;
    if (first.status !== 200 || again.status !== 200 || repeated.id !== clientId ||
      repeated.client_number !== firstClient.client_number || insertCount !== 2) throw new Error('RETRY_DID_NOT_RESOLVE');
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  }
});
