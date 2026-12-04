import { describe, expect, it } from 'vitest';
import { FakeEmailProvider } from './fake.ts';
import { emailProviderFromEnv, emailSender, sendEmail, type EmailDb } from './send.ts';
import { EMAIL_TEMPLATES, renderEmail } from './templates.ts';
import { sendAppointmentEmail } from '../../appointment-emails.ts';
import { ResendEmailProvider, senderAddress } from './resend.ts';
import { vi } from 'vitest';

const vars = { clientName: 'Jordan Lee', businessName: 'Rooted Beauty', serviceName: 'Silk press', startsAt: '2026-11-12T20:00:00.000Z', timeZone: 'America/New_York', locationName: 'Rooted Beauty Studio' };

function stubDb(gate: Record<string, unknown> | null, context: Record<string, unknown> | null = null, capped = false) {
  const rows: (Record<string, unknown> & { id: string })[] = [];
  const db: EmailDb = {
    rpc: async (name) => ({ data: name === 'mova_messaging_reserve_spend' ? { allowed: !capped } : name === 'mova_email_send_gate' ? gate : context, error: null }),
    from: () => ({
      insert: (row) => ({ select: () => ({ single: async () => {
        if (rows.some((r) => r.idempotency_key === row.idempotency_key)) return { data: null, error: { message: '23505 duplicate' } };
        const saved = { ...row, id: `e${rows.length + 1}` }; rows.push(saved); return { data: { id: saved.id }, error: null };
      } }) }),
      update: (fields) => ({ eq: (_c, value) => { Object.assign(rows.find((r) => r.id === value) ?? {}, fields); return Promise.resolve({ error: null }); } }),
    }),
  };
  return { db, rows };
}

describe('appointment email templates (task 4.3)', () => {
  it('renders every template in both languages with the details', () => {
    for (const id of EMAIL_TEMPLATES) for (const locale of ['en-US', 'es-US'] as const) {
      const email = renderEmail(id, locale, vars);
      expect(email.subject).toContain('Rooted Beauty');
      expect(email.text).toContain(locale === 'es-US' ? 'Hola Jordan' : 'Hi Jordan');
      expect(email.text).toContain('Rooted Beauty Studio');
      expect(email.html).toContain(locale === 'es-US' ? 'lang="es"' : 'lang="en"');
    }
  });
  it('shows the time in the location time zone and language', () => {
    expect(renderEmail('booking_confirmation', 'en-US', vars).text).toMatch(/Thursday, November 12.*3:00\s?PM EST/);
    expect(renderEmail('booking_confirmation', 'es-US', vars).text).toMatch(/jueves, 12 de noviembre.*3:00\s?p\.\s?m\./);
  });
  it('escapes variables in HTML and keeps distinct subjects per template', () => {
    const email = renderEmail('request_received', 'en-US', { ...vars, businessName: '<b>Evil</b> & Co' });
    expect(email.html).not.toContain('<b>Evil</b>');
    expect(email.html).toContain('&lt;b&gt;Evil&lt;/b&gt; &amp; Co');
    expect(new Set(EMAIL_TEMPLATES.map((id) => renderEmail(id, 'en-US', vars).subject)).size).toBe(EMAIL_TEMPLATES.length);
  });
  it('omits the postal address from transactional footers and keeps it in review requests', () => {
    const postalAddress = 'PO Box 100, Atlanta, GA';
    for (const id of ['booking_confirmation', 'appointment_cancelled', 'review_request'] as const) {
      const email = renderEmail(id, 'en-US', { ...vars, postalAddress });
      expect(email.text.includes(postalAddress)).toBe(id === 'review_request');
      expect(email.html.includes(postalAddress)).toBe(id === 'review_request');
      expect(renderEmail(id, 'en-US', vars).html).not.toContain('[MAILING ADDRESS]');
    }
  });
  it('without a manage link the footer says to contact the stylist', () => {
    expect(renderEmail('booking_confirmation', 'en-US', vars).text).toContain('To change it, contact Rooted Beauty.');
    expect(renderEmail('booking_confirmation', 'en-US', { ...vars, manageUrl: 'https://mova-beauty.co/m/x' }).text).toContain('View or change your appointment: https://mova-beauty.co/m/x');
  });
});

describe('EM11 welcome email', () => {
  const welcome = { ...vars, stylistName: 'Ari Monroe', postalAddress: '1 Main St', welcome: {
    firstName: 'Ari', pageUrl: 'https://mova-beauty.co/a/ari', settingsUrl: 'https://mova-beauty.co/BID-1/settings',
    servicesUrl: 'https://mova-beauty.co/BID-1/settings/services', locationsUrl: 'https://mova-beauty.co/BID-1/settings/locations',
    qrUrl: 'https://mova-beauty.co/BID-1/settings/qr', assetBaseUrl: 'https://mova-beauty.co' } };
  it('greets by first name and shows the live page, the three steps and Finish setting up', () => {
    const email = renderEmail('stylist_welcome', 'en-US', welcome);
    expect(email.subject).toBe('Welcome to Mova, Ari');
    expect(email.html).not.toContain(welcome.postalAddress);
    expect(email.text).not.toContain(welcome.postalAddress);
    expect(email.preview).toBe('Your business moves with you. Three steps to your first booking.');
    expect(email.html).toContain('Welcome to Mova, Ari.');
    expect(email.html).toContain('mova-beauty.co/a/ari');
    for (const step of ['Add more services and prices', 'Add every place you work', 'Share your link or QR code']) expect(email.html).toContain(step);
    expect(email.html).toContain('href="https://mova-beauty.co/BID-1/settings/qr"');
    expect(email.html).toContain('Finish setting up');
    expect(email.html).toContain('https://mova-beauty.co/email/welcome-leaf.png');
    expect(email.html).not.toContain('For Ari');
    expect(email.text).toContain('Finish setting up: https://mova-beauty.co/BID-1/settings');
  });
  it('has a Spanish version and never links to a non-https page', () => {
    const es = renderEmail('stylist_welcome', 'es-US', welcome);
    expect(es.subject).toBe('Te damos la bienvenida a Mova, Ari');
    expect(es.html).toContain('lang="es"');
    const unsafe = renderEmail('stylist_welcome', 'en-US', { ...welcome, welcome: { ...welcome.welcome, pageUrl: 'javascript:alert(1)' } });
    expect(unsafe.html).not.toContain('javascript:');
  });
});

describe('sendEmail with the fake (task 4.3)', () => {
  const input = { artistBusinessId: 'b1', clientId: 'c1', to: 'Jordan@Example.com ', templateId: 'booking_confirmation' as const, locale: 'en-US' as const, vars, idempotencyKey: 'email:evt-1' };
  it('records the email and never sends twice for the same key', async () => {
    const { db, rows } = stubDb({ allowed: true });
    const fake = new FakeEmailProvider();
    expect((await sendEmail(db, fake, input)).status).toBe('sent');
    expect(await sendEmail(db, fake, input)).toEqual({ status: 'duplicate' });
    expect(fake.outbox).toHaveLength(1);
    expect(fake.outbox[0]).toMatchObject({ to: 'jordan@example.com', templateId: 'booking_confirmation' });
    expect(rows[0]).toMatchObject({ channel: 'email', status: 'sent', provider: 'fake', origin: 'transactional', purpose: 'booking_confirmation' });
  });
  it('skips suppressed and invalid addresses', async () => {
    const { db } = stubDb({ allowed: false, reason: 'suppressed' });
    const fake = new FakeEmailProvider();
    expect(await sendEmail(db, fake, input)).toEqual({ status: 'suppressed', reason: 'suppressed' });
    expect(await sendEmail(db, fake, { ...input, to: 'not-an-email' })).toEqual({ status: 'suppressed', reason: 'contact_missing' });
    expect(fake.outbox).toHaveLength(0);
  });
  it('marks provider failures', async () => {
    const { db, rows } = stubDb({ allowed: true });
    const fake = new FakeEmailProvider(); fake.failOnce();
    expect((await sendEmail(db, fake, input)).status).toBe('failed');
    expect(rows[0]).toMatchObject({ status: 'failed', error_code: 'PROVIDER_ERROR' });
  });
  it('only the fake can be configured', () => {
    expect(emailProviderFromEnv((n) => (n === 'MOVA_EMAIL_PROVIDER' ? 'fake' : undefined))?.live).toBe(false);
    expect(emailProviderFromEnv((n) => (n === 'MOVA_EMAIL_PROVIDER' ? 'resend' : undefined))).toBeNull();
  });
});

describe('appointment emails from events (task 4.3)', () => {
  const context = { template_id: 'request_accepted', artist_business_id: 'b1', client_id: null, to: 'guest@example.com', locale: 'es-US', client_name: 'Ana', business_name: 'Rooted Beauty', service_name: 'Trenzas', starts_at: vars.startsAt, time_zone: vars.timeZone, location_name: 'Studio' };
  it('sends the mapped template in the client language', async () => {
    const { db } = stubDb({ allowed: true }, context);
    const fake = new FakeEmailProvider();
    expect((await sendAppointmentEmail(db, fake, 'a1', 'appointment.confirmed', 'email:evt-2'))?.status).toBe('sent');
    expect(fake.outbox[0]).toMatchObject({ templateId: 'request_accepted', locale: 'es-US', subject: 'Rooted Beauty aceptó tu solicitud' });
  });
  it('does nothing for events without an email or guests without an address', async () => {
    const fake = new FakeEmailProvider();
    expect(await sendAppointmentEmail(stubDb({ allowed: true }, { ...context, template_id: null }).db, fake, 'a1', 'appointment.no_show', 'k1')).toBeNull();
    expect(await sendAppointmentEmail(stubDb({ allowed: true }, { ...context, to: null }).db, fake, 'a1', 'appointment.confirmed', 'k2')).toBeNull();
    expect(fake.outbox).toHaveLength(0);
  });
});

describe('Resend and the spend cap', () => {
  const input = { artistBusinessId: 'b1', clientId: null, to: 'guest@example.com', templateId: 'booking_confirmation' as const, locale: 'en-US' as const, vars, idempotencyKey: 'email:cap' };
  it('pauses email at the shared monthly cap', async () => {
    const fake = new FakeEmailProvider(1000);
    expect(await sendEmail(stubDb({ allowed: true }, null, true).db, fake, input)).toEqual({ status: 'suppressed', reason: 'spend_cap_reached' });
    expect(fake.outbox).toHaveLength(0);
  });
  const config = { apiKey: 're_test_0000000000000000', fromAddress: 'bookings@mova-beauty.co' };
  it('Resend posts the rendered email through a fake fetcher with an idempotency key', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ id: '4ef9a417-02e9-4d39-ad75-9611e0fcc33c' }), { status: 200 }));
    const resend = new ResendEmailProvider(config, fetcher);
    const email = renderEmail('request_received', 'es-US', vars);
    expect(await resend.send({ to: 'guest@example.com', from: 'x', ...email, templateId: 'request_received', locale: 'es-US', idempotencyKey: 'email:evt-9' }))
      .toEqual({ providerMessageId: '4ef9a417-02e9-4d39-ad75-9611e0fcc33c', status: 'queued' });
    const [url, init] = fetcher.mock.calls[0]!;
    expect(String(url)).toBe('https://api.resend.com/emails');
    const headers = init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Bearer ${config.apiKey}`);
    expect(headers['Idempotency-Key']).toBe('email:evt-9');
    expect(JSON.parse(String(init?.body))).toEqual({ from: 'Mova <bookings@mova-beauty.co>', to: ['guest@example.com'], subject: email.subject, text: email.text, html: email.html,
      tags: [{ name: 'mova_template', value: 'request_received' }, { name: 'mova_locale', value: 'es-US' }] });
    expect(resend.estimateCostMicros()).toBe(1000);
  });
  it('Resend failures and replies without an id throw', async () => {
    const send = (response: Response) => new ResendEmailProvider(config, vi.fn<typeof fetch>().mockResolvedValue(response))
      .send({ to: 'a@b.co', from: 'x', subject: 's', text: 't', html: 'h', templateId: 'booking_confirmation', locale: 'en-US', idempotencyKey: 'k' });
    await expect(send(new Response('{}', { status: 401 }))).rejects.toThrow('RESEND_SEND_FAILED_401');
    await expect(send(new Response('{}', { status: 200 }))).rejects.toThrow('RESEND_SEND_NO_ID');
  });
  it('rejects a malformed key or sender', () => {
    expect(() => new ResendEmailProvider({ ...config, apiKey: 'SG.old' })).toThrow('RESEND_CONFIG_INVALID');
    expect(() => new ResendEmailProvider({ ...config, fromAddress: 'Mova <bookings@mova-beauty.co>' })).toThrow('RESEND_CONFIG_INVALID');
  });
  it('Resend is wired only with the live switch and complete configuration', () => {
    const env = (values: Record<string, string>) => (name: string) => values[name];
    const full = { MOVA_EMAIL_PROVIDER: 'resend', RESEND_API_KEY: config.apiKey, MOVA_EMAIL_FROM: config.fromAddress };
    expect(emailProviderFromEnv(env(full))).toBeNull();
    expect(emailProviderFromEnv(env({ ...full, MOVA_MESSAGING_LIVE_EMAIL: 'true' }))?.name).toBe('resend');
    expect(emailProviderFromEnv(env({ ...full, MOVA_MESSAGING_LIVE_EMAIL: 'true', RESEND_API_KEY: 'nope' }))).toBeNull();
    // The retired provider name no longer selects anything.
    expect(emailProviderFromEnv(env({ ...full, MOVA_EMAIL_PROVIDER: 'sendgrid', MOVA_MESSAGING_LIVE_EMAIL: 'true' }))).toBeNull();
  });
});

describe('who client emails come from', () => {
  const vars = { businessName: 'Ari Monroe Hair' } as never;
  const dbWith = (data: Record<string, unknown> | null) => ({ rpc: async () => ({ data, error: null }), from: () => ({}) }) as unknown as EmailDb;

  it('sends client emails from the stylist handle with replies to the stylist', async () => {
    expect(await emailSender(dbWith({ handle: 'ari', reply_to: 'ari@example.com' }), { artistBusinessId: 'b', templateId: 'booking_confirmation', vars }))
      .toEqual({ name: 'Ari Monroe Hair', address: 'ari@mova-beauty.co', replyTo: 'ari@example.com' });
  });

  it('keeps emails to the stylist on hello@ with no reply-to', async () => {
    expect(await emailSender(dbWith({ handle: 'ari', reply_to: 'ari@example.com' }), { artistBusinessId: 'b', templateId: 'stylist_alert', vars }))
      .toEqual({ name: 'Mova', address: 'hello@mova-beauty.co', replyTo: null });
  });

  it('falls back to bookings@ when the handle is missing', async () => {
    expect((await emailSender(dbWith(null), { artistBusinessId: 'b', templateId: 'appointment_reminder', vars })).address).toBe('bookings@mova-beauty.co');
  });

  it('Resend uses a same-domain address and passes reply_to, but never another domain', async () => {
    expect(senderAddress('Ari <ari@mova-beauty.co>', 'hello@mova-beauty.co')).toBe('ari@mova-beauty.co');
    expect(senderAddress('Ari <ari@evil.example>', 'hello@mova-beauty.co')).toBe('hello@mova-beauty.co');
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ id: 'email-12345678' }), { status: 200 }));
    await new ResendEmailProvider({ apiKey: 're_test_0000000000000000', fromAddress: 'hello@mova-beauty.co' }, fetcher as unknown as typeof fetch)
      .send({ to: 'guest@example.com', from: 'Ari Monroe Hair <ari@mova-beauty.co>', replyTo: 'ari@example.com', subject: 's', text: 't', html: 'h', templateId: 'booking_confirmation', locale: 'en-US', idempotencyKey: 'k' });
    const body = JSON.parse(String((fetcher.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body.from).toBe('Ari Monroe Hair <ari@mova-beauty.co>');
    expect(body.reply_to).toBe('ari@example.com');
  });
});
