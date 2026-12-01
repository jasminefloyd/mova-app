import type { serviceClient } from './booking.ts';
import type { CalendarAppointment } from './calendar-event-details.ts';

export async function loadCalendarAppointments(
  db: ReturnType<typeof serviceClient>,
  businessId: string,
  locationIds: string[] | undefined,
  endsAfter: string | null,
  limit: number,
): Promise<CalendarAppointment[]> {
  const { data, error } = await db.rpc('mova_calendar_event_details', {
    p_artist_business_id: businessId,
    p_location_ids: locationIds ?? [],
    p_ends_after: endsAfter,
    p_limit: limit,
  });
  if (error) throw new Error('CALENDAR_APPOINTMENT_READ_FAILED');
  return data ?? [];
}
