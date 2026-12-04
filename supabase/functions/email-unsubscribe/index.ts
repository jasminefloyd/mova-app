import { withSystemRequestLogging } from '../_shared/system-log.ts';
import { corsHeaders, respond, serviceClient } from '../_shared/booking.ts';

// RV-D1: the "Stop review emails" link in a review-reply email. The page asks the client to confirm, then
// posts here, so mail scanners that open links can't unsubscribe anyone. Tokens are one-use; reusing one
// still answers with the stylist's name and changes nothing.
const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');

Deno.serve(withSystemRequestLogging('email-unsubscribe', async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return respond({ code: 'METHOD_NOT_ALLOWED' }, 405);
  const headerToken = new URL(request.url).searchParams.get('token');
  const oneClick = headerToken !== null;
  let token: unknown;
  if (oneClick) {
    const form = await request.formData().catch(() => null);
    if (form?.get('List-Unsubscribe') !== 'One-Click') return respond({ code: 'UNSUBSCRIBE_LINK_INVALID' }, 404);
    token = headerToken;
  } else {
    const body = await request.json().catch(() => null);
    token = body?.token;
  }
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{40,64}$/.test(token)) return respond({ code: 'UNSUBSCRIBE_LINK_INVALID' }, 404);
  const hash = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));
  const db = serviceClient();
  if (oneClick) {
    const { data, error } = await db.from('mova_email_unsubscribe_tokens').select('purpose').eq('token_hash', hash).maybeSingle();
    if (error) return respond({ code: 'UNSUBSCRIBE_UNAVAILABLE' }, 500);
    if (data?.purpose !== 'marketing') return respond({ code: 'UNSUBSCRIBE_LINK_INVALID' }, 404);
  }
  const { data, error } = await db.rpc('mova_email_unsubscribe', { p_token_hash: hash });
  if (error) return respond({ code: 'UNSUBSCRIBE_UNAVAILABLE' }, 500);
  if (!data) return respond({ code: 'UNSUBSCRIBE_LINK_INVALID' }, 404);
  return respond({ unsubscribed: true, business_name: data.business_name ?? null, purpose: data.purpose ?? 'review_requests' });
}));
