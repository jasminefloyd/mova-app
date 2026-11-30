import { withSystemRequestLogging } from '../_shared/system-log.ts';
import { artistClient, corsHeaders, respond, serviceClient } from '../_shared/booking.ts';

function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

Deno.serve(withSystemRequestLogging('money-summary', async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return respond({ code: 'METHOD_NOT_ALLOWED' }, 405);
  const actor = await artistClient(request);
  if (!actor) return respond({ code: 'UNAUTHENTICATED' }, 401);
  const body = await request.json().catch(() => null) ?? {};
  if (body.activity_range !== undefined) {
    const { start, end } = body.activity_range ?? {};
    if (!isDate(start) || !isDate(end) || start > end) return respond({ code: 'INVALID_ACTIVITY_RANGE' }, 422);
    const cursor = body.cursor;
    if (cursor != null && (
      typeof cursor.created_at !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(cursor.created_at) ||
      !Number.isFinite(Date.parse(cursor.created_at)) ||
      typeof cursor.id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(cursor.id)
    )) return respond({ code: 'INVALID_ACTIVITY_CURSOR' }, 422);

    const { data, error } = await serviceClient().rpc('mova_money_activity', {
      p_artist_business_id: actor.businessId, p_start: start, p_end: end,
      p_before_at: cursor?.created_at ?? null, p_before_id: cursor?.id ?? null,
    });
    return error ? respond({ code: 'MONEY_ACTIVITY_FAILED' }, 500) : respond(data);
  }
  const month = typeof body.month === 'string' ? body.month : new Date().toISOString().slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return respond({ code: 'INVALID_MONTH' }, 422);
  const { data, error } = await serviceClient().rpc('mova_money_month_summary', {
    p_artist_business_id: actor.businessId,
    p_month: `${month}-01`,
  });
  if (error) return respond({ code: error.message || 'MONEY_SUMMARY_FAILED' }, 500);
  return respond(data);
}));
