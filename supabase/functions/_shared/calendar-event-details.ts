type AppointmentStatus = 'pending_artist' | 'confirmed' | 'completed' | 'cancelled';

export type CalendarAppointment = {
  id: string;
  appointment_number: number | null;
  business_number: number | null;
  service_name: string;
  location_name: string;
  starts_at: string;
  ends_at: string;
  status: AppointmentStatus;
  client_type: 'new' | 'existing' | 'unknown';
  deposit_status: 'paid' | 'due' | 'not_required' | 'refunded' | 'partially_refunded';
  updated_at: string;
};

const appointmentLabels: Record<AppointmentStatus, string> = {
  pending_artist: 'Appointment awaiting confirmation',
  confirmed: 'Appointment confirmed',
  completed: 'Appointment completed',
  cancelled: 'Appointment cancelled',
};

const clientLabels = { new: 'New client', existing: 'Existing client', unknown: 'Client type unavailable' };

const depositLabels = {
  paid: 'Deposit paid',
  due: 'Deposit due',
  not_required: 'No deposit required',
  refunded: 'Deposit refunded',
  partially_refunded: 'Deposit partially refunded',
};

export function calendarEventDetails(appointment: CalendarAppointment, operatorBaseUrl: string) {
  const { appointment_number, business_number } = appointment;
  const appointmentUrl = appointment_number && business_number
    ? new URL(`/BID-${business_number}/appointments/AID-${appointment_number}`, operatorBaseUrl).href
    : undefined;

  return {
    summary: `Mova | ${appointment.service_name || 'Appointment'}${appointment.client_type === 'new' ? ' (New Client)' : ''}`,
    location: appointment.location_name,
    details: [appointmentLabels[appointment.status], clientLabels[appointment.client_type], depositLabels[appointment.deposit_status]],
    appointmentUrl,
  };
}

export function calendarEventSequence(updatedAt: string, previous = 0): number {
  // Advance entries already subscribed with the original event format.
  return Math.max(previous, Math.floor(new Date(updatedAt).getTime() / 1000) + 1);
}
