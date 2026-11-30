import { describe, expect, it } from 'vitest';
import { sanitizeConciergeChannels } from './channels';

const env = (values: Record<string, string>) => (name: string) => values[name];
const all = { web_chat: true, sms: true, missed_call: true, instagram: true, messenger: true };

describe('Concierge channels (launch: portfolio chat only)', () => {
  it('only portfolio chat can be switched on with the launch settings', () => {
    expect(sanitizeConciergeChannels(all, env({ MOVA_CONCIERGE_WEB_CHAT_ENABLED: 'true' })))
      .toEqual({ web_chat: true, sms: false, missed_call: false, instagram: false, messenger: false });
  });
  it('texts, missed calls and Meta follow their own switches', () => {
    expect(sanitizeConciergeChannels(all, env({ MOVA_SMS_PROVIDER: 'twilio', MOVA_MESSAGING_LIVE_SMS: 'true', MOVA_META_CONNECT_ENABLED: 'true' })))
      .toEqual({ web_chat: false, sms: true, missed_call: false, instagram: true, messenger: true });
  });
  it('junk and missing values are off', () => {
    expect(sanitizeConciergeChannels({ web_chat: 'yes', other: true }, env({ MOVA_CONCIERGE_WEB_CHAT_ENABLED: 'true' })))
      .toEqual({ web_chat: false, sms: false, missed_call: false, instagram: false, messenger: false });
    expect(sanitizeConciergeChannels(null, env({})).web_chat).toBe(false);
  });
});
