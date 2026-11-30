import type { LoaderFunctionArgs } from 'react-router';
import { cronAuthorized } from './cron-auth';

export async function loader({ request }: LoaderFunctionArgs) {
  const { CRON_SECRET, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
  const headers = { 'Cache-Control': 'no-store' };
  if (!cronAuthorized(request, CRON_SECRET)) return new Response('Unauthorized', { status: 401, headers });
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    return Response.json({ error: 'Demo refresh is not configured' }, { status: 503, headers });
  }

  try {
    const response = await fetch(`${SUPABASE_URL.replace(/\/$/, '')}/rest/v1/rpc/mova_refresh_rooted_demo`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json',
      },
      body: '{}',
      signal: AbortSignal.timeout(25000),
    });
    if (response.ok) return Response.json(await response.json(), { headers });
    const error = await response.json().catch(() => null);
    console.error('Rooted Beauty demo refresh failed', error?.code ?? response.status);
  } catch (error) {
    console.error('Rooted Beauty demo refresh unavailable', error instanceof Error ? error.name : 'UNKNOWN');
  }
  return Response.json({ error: 'Demo refresh failed' }, { status: 503, headers });
}
