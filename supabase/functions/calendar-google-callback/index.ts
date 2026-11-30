import { withSystemRequestLogging } from '../_shared/system-log.ts';
import { corsHeaders, serviceClient } from '../_shared/booking.ts';
import { decryptProviderSecret, encryptProviderSecret, sha256Hex } from '../_shared/provider-crypto.ts';
import { googleProvider, loadConnection, usesDedicatedCalendar } from '../_shared/google-connection.ts';
import { GOOGLE_APP_CALENDAR_SCOPE, GOOGLE_BUSINESS_SCOPE, MOVA_APPOINTMENTS_CALENDAR } from '../_shared/providers/google/index.ts';
import { planFeatureEnabled } from '../_shared/plan-feature.ts';

const redirect = (path: string) => Response.redirect(`${Deno.env.get('OPERATOR_BASE_URL') ?? 'https://ops.mova-beauty.co'}${path}`, 303);
Deno.serve(withSystemRequestLogging('calendar-google-callback', async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (!state) return redirect('/login?google=connect_error');
  const db = serviceClient();
  const { data: stateRow } = await db.from('mova_google_oauth_states')
    .select('id,artist_business_id,purpose,verifier_encrypted,expires_at,consumed_at')
    .eq('state_hash', await sha256Hex(state)).maybeSingle();
  if (!stateRow || stateRow.consumed_at || new Date(stateRow.expires_at).getTime() < Date.now()) return redirect('/login?google=connect_error');
  const { data: consumed } = await db.from('mova_google_oauth_states').update({ consumed_at: new Date().toISOString() }).eq('id', stateRow.id).is('consumed_at', null).select('id').maybeSingle();
  if (!consumed) return redirect('/login?google=connect_error');

  const businessId = stateRow.artist_business_id as string;
  const purpose = stateRow.purpose as string;
  const { data: business } = await db.from('mova_artist_businesses')
    .select('business_number').eq('id', businessId).maybeSingle();
  if (!business?.business_number) return redirect('/login?google=connect_error');
  const section = purpose === 'calendar' ? 'google-calendar' : 'google';
  const settings = `/BID-${business.business_number}/settings/connections/${section}`;
  const failed = () => redirect(`${settings}?google=connect_error`);
  if (!code || (purpose !== 'calendar' && purpose !== 'business')) return failed();

  try {
    const provider = googleProvider(request);
    const redirectUri = Deno.env.get('GOOGLE_OAUTH_REDIRECT_URI');
    if (!provider || !redirectUri) return failed();
    if (purpose === 'calendar' && !await planFeatureEnabled(businessId, 'google_calendar_sync')) return failed();
    const scope = purpose === 'calendar' ? GOOGLE_APP_CALENDAR_SCOPE : GOOGLE_BUSINESS_SCOPE;
    const token = await provider.exchangeCode({
      code, codeVerifier: await decryptProviderSecret(stateRow.verifier_encrypted), redirectUri, scopes: [scope],
    });
    if (!token.grantedScopes.includes(scope)) return failed();

    const ciphertext = await encryptProviderSecret(token.refreshToken);
    let calendarId: string | null = null;
    if (purpose === 'calendar') {
      const existing = await loadConnection(db, businessId);
      const accessToken = await provider.accessToken(token.refreshToken);
      if (existing && usesDedicatedCalendar(existing) && await provider.canAccessCalendar(accessToken, existing.calendar_id)) {
        calendarId = existing.calendar_id;
      } else {
        calendarId = await provider.createCalendar(accessToken, MOVA_APPOINTMENTS_CALENDAR);
      }
    }
    const { error } = await db.rpc('mova_save_google_grant', {
      p_business_id: businessId, p_purpose: purpose, p_scope: scope,
      p_token: ciphertext, p_calendar_id: calendarId, p_email: token.email,
    });
    if (error) throw new Error('GOOGLE_CONNECTION_SAVE_FAILED');
    return redirect(`${settings}?google=connected`);
  } catch {
    return failed();
  }
}));
