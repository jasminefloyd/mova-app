import { withSystemRequestLogging } from '../_shared/system-log.ts';
import { corsHeaders, respond, serviceClient } from '../_shared/booking.ts';
import { calendarAccessTokenFor, googleProvider, hasCalendarScope, usesDedicatedCalendar, CONNECTION_COLUMNS, type GoogleConnectionRow } from '../_shared/google-connection.ts';
import { calendarEventDetails, calendarEventSequence } from '../_shared/calendar-event-details.ts';
import { loadCalendarAppointments } from '../_shared/calendar-appointments.ts';
import { planFeatureEnabled } from '../_shared/plan-feature.ts';

// One-way sync (P6): Mova appointments -> the stylist's chosen Google calendar. Runs from the cron route with
// CRON_SECRET. Reads the single connection row; writes go through the Google provider adapter.
Deno.serve(withSystemRequestLogging('calendar-sync-run', async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return respond({ code: 'METHOD_NOT_ALLOWED' }, 405);
  const secret = Deno.env.get('CRON_SECRET'); if (!secret || request.headers.get('Authorization') !== `Bearer ${secret}`) return respond({ code: 'UNAUTHORIZED' }, 401);
  const provider = googleProvider(request);
  if (!provider) return respond({ code: 'GOOGLE_NOT_CONFIGURED', synced: 0, failed: 0 }, 503);
  const db = serviceClient();
  const { data: connections, error } = await db.from('mova_google_connections').select(CONNECTION_COLUMNS).eq('status', 'active').eq('calendar_enabled', true).limit(100);
  if (error) return respond({ code: 'CALENDAR_CONNECTIONS_FAILED' }, 500);
  let synced = 0; let failed = 0;
  for (const connection of (connections ?? []) as GoogleConnectionRow[]) {
    if (!await planFeatureEnabled(connection.artist_business_id, 'google_calendar_sync')) continue;
    if (!hasCalendarScope(connection)) { failed++; continue; }
    try {
      const accessToken = await calendarAccessTokenFor(provider, connection).catch(async (error) => {
        // A failed independent Calendar grant must not disable an unrelated Business Profile grant.
        if (!connection.calendar_refresh_token_encrypted && error instanceof Error && error.message === 'GOOGLE_REFRESH_FAILED') {
          await db.from('mova_google_connections').update({ status: 'error' })
            .eq('artist_business_id', connection.artist_business_id).is('calendar_refresh_token_encrypted', null);
        }
        throw error;
      });
      const { data: settings, error: settingsError } = await db.from('mova_calendar_sync_settings').select('location_ids').eq('artist_business_id', connection.artist_business_id).maybeSingle();
      if (settingsError) throw new Error('CALENDAR_SETTINGS_READ_FAILED');
      const appointments = await loadCalendarAppointments(
        db, connection.artist_business_id, settings?.location_ids, new Date(Date.now() - 45 * 86400000).toISOString(), 500,
      );
      const colorLabelId = usesDedicatedCalendar(connection) && appointments.some(appointment => appointment.status !== 'cancelled')
        ? await provider.ensureMovaCalendarLabel(accessToken, connection.calendar_id).catch(() => undefined)
        : undefined;
      const { data: mappings, error: mappingError } = await db.from('mova_external_calendar_events').select('appointment_id,provider_event_id,event_sequence')
        .eq('artist_business_id', connection.artist_business_id).eq('provider_calendar_id', connection.calendar_id);
      if (mappingError) throw new Error('EVENT_MAPPING_READ_FAILED');
      const mapped = new Map((mappings ?? []).map((row: { appointment_id: string; provider_event_id: string; event_sequence: number }) => [row.appointment_id, row]));
      const operatorBase = Deno.env.get('OPERATOR_BASE_URL') ?? 'https://mova-beauty.co';
      for (const appointment of appointments) {
        const old = mapped.get(appointment.id); const cancelled = appointment.status === 'cancelled';
        if (cancelled && !old) continue;
        const eventId = old?.provider_event_id ?? `mova${appointment.id.replaceAll('-', '')}`;
        const sequence = calendarEventSequence(appointment.updated_at, old?.event_sequence);
        await provider.saveCalendarEvent(accessToken, connection.calendar_id, {
          ...calendarEventDetails(appointment, operatorBase),
          eventId, startsAt: appointment.starts_at, endsAt: appointment.ends_at,
          cancelled, tentative: appointment.status === 'pending_artist', sequence, exists: Boolean(old), colorLabelId,
        });
        const { error: saveError } = await db.from('mova_external_calendar_events').upsert({ artist_business_id: connection.artist_business_id, appointment_id: appointment.id, provider_event_id: eventId, provider_calendar_id: connection.calendar_id, event_sequence: sequence, last_synced_at: new Date().toISOString() }, { onConflict: 'appointment_id' });
        if (saveError) throw new Error('EVENT_MAPPING_SAVE_FAILED');
        synced++;
      }
    } catch { failed++; }
  }
  return respond({ synced, failed });
}));
