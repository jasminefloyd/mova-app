import { describe, expect, it } from 'vitest';
import { buildIcsFeed, escapeIcsText, foldIcsLine, toIcsUtc } from './ics.ts';

describe('ICS feed formatting',()=>{
  it('escapes RFC 5545 text values',()=>expect(escapeIcsText('Cut, color; care\\line\nnext')).toBe('Cut\\, color\\; care\\\\line\\nnext'));
  it('writes stable UTC timestamps and cancelled event status',()=>{
    const feed=buildIcsFeed([{id:'appointment-1',summary:'Color service',startsAt:'2026-11-06T15:00:00.000Z',endsAt:'2026-11-06T16:00:00.000Z',updatedAt:'2026-11-05T10:00:00.000Z',status:'cancelled',sequence:123}], '2026-11-05T10:00:00.000Z');
    expect(feed).toContain('UID:appointment-1@mova-beauty.co');expect(feed).toContain('DTSTART:20261106T150000Z');expect(feed).toContain('STATUS:CANCELLED');expect(feed.endsWith('\r\n')).toBe(true);
    expect(toIcsUtc('2026-11-06T15:00:00.000Z')).toBe('20261106T150000Z');
  });
  it('serializes location, separate bullets and the exact appointment URL', () => {
    const url = 'https://mova-beauty.co/BID-1/appointments/AID-42';
    const feed = buildIcsFeed([{
      id: 'appointment-42', summary: 'Mova | Silk Press (New Client)', location: 'Studio, Suite 9',
      startsAt: '2026-11-06T15:00:00Z', endsAt: '2026-11-06T16:00:00Z',
      updatedAt: '2026-11-05T10:00:00Z', status: 'pending_artist', sequence: 123,
      details: ['Appointment awaiting confirmation', 'New client', 'Deposit due'], appointmentUrl: url,
    }], '2026-11-05T10:00:00Z').replaceAll('\r\n ', '');
    expect(feed).toContain('SUMMARY:Mova | Silk Press (New Client)');
    expect(feed).toContain('LOCATION:Studio\\, Suite 9');
    expect(feed).toContain('STATUS:TENTATIVE');
    expect(feed).toContain('URL:' + url + '\r\n');
    expect(feed).toContain('DESCRIPTION:• Appointment awaiting confirmation\\n• New client\\n• Deposit due\\n\\nOpen in Mova: ' + url);
  });
  it('folds long UTF-8 content lines at no more than 75 octets',()=>{
    const folded=foldIcsLine(`SUMMARY:${'É'.repeat(50)}`);
    expect(folded.split('\r\n').every(line=>new TextEncoder().encode(line).length<=75)).toBe(true);
    expect(folded.split('\r\n').slice(1).every(line=>line.startsWith(' '))).toBe(true);
  });
});
