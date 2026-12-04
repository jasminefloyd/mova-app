// Email provider interface (task 4.3). Providers: the fake, and Resend (owner decision, Nov 13; approval A-03).

export type EmailTemplateId = 'marketing_campaign' | 'booking_confirmation' | 'request_received' | 'request_accepted' | 'request_declined' | 'appointment_reminder' | 'appointment_moved' | 'appointment_cancelled' | 'review_request' | 'review_reply' | 'stylist_welcome' | 'stylist_new_request' | 'stylist_alert' | 'stylist_trial_ending' | 'stylist_payment_failed' | 'stylist_trial_ended' | 'stylist_account_farewell' | 'stylist_account_deletion_requested';
export type EmailLocale = 'en-US' | 'es-US';

export type EmailSendInput = {
  to: string;
  /** Sender address; the fake ignores it. */
  from: string;
  /** Where replies go (the stylist's own email for client emails). */
  replyTo?: string;
  subject: string;
  text: string;
  html: string;
  templateId: EmailTemplateId;
  headers?: Record<string, string>;
  locale: EmailLocale;
  /** Stable per logical email; providers must de-duplicate on it. */
  idempotencyKey: string;
};

export type EmailSendResult = { providerMessageId: string; status: 'queued' | 'sent' };

export interface EmailProvider {
  readonly name: string;
  readonly live: boolean;
  send(input: EmailSendInput): Promise<EmailSendResult>;
  /** Estimated cost in micro-dollars, reserved against the shared monthly cap before sending (0047). */
  estimateCostMicros?(input: EmailSendInput): number;
}
