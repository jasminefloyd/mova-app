import { describe, expect, it } from 'vitest';
import { FakeConciergeModel } from '../providers/ai/fake';
import { handleTurn, type OpenTime, type TurnContext } from './turn';
import { webCatalog } from './web-catalog';

const studio = { id: 'studio', name: 'Rooted Beauty Studio', time_zone: 'America/New_York', payment_collector: 'artist' as const };
const salon = { ...studio, id: 'salon', name: 'Rooted Beauty Salon', payment_collector: 'salon' as const };
const silk = { id: 'silk', name: 'Silk Press', base_price_minor: 5000, deposit_type: 'fixed' as const, deposit_value: 1000, location_assignment_mode: 'all' };

const context: TurnContext = {
  stylistName: 'Rooted Beauty', bookUrl: 'https://example.invalid/book', locale: 'en-US', languages: ['en-US'], permissions: {},
  knowledge: [{ id: 'parking', kind: 'location_detail', question: 'Where should I park?', answer_en: 'Use the guest spots by the front door.', answer_es: null }],
  services: webCatalog([silk], [studio, salon], [{ service_id: 'silk', location_id: 'studio', price_minor_override: 6500 }], true),
  webBooking: { now: new Date('2026-11-24T14:00:00Z'), timeZone: 'America/New_York', allowCardDeposits: true },
};
const time = (iso: string, id = 'salon'): OpenTime => ({
  starts_at: iso, time_zone: 'America/New_York', location_id: id, location_name: id === 'salon' ? salon.name : studio.name,
  booking_mode: id === 'salon' ? 'request' : 'instant',
});
const sat = time('2026-11-28T20:00:00Z');
const nearest = time('2026-11-28T20:15:00Z');
const first = time('2026-11-25T14:00:00Z');
const next = time('2026-11-30T14:00:00Z');
const model = new FakeConciergeModel();

describe('public booking assistant', () => {
  it('checks Saturday at 3, remembers Silk Press, and understands a transposed spelling', async () => {
    const calls: string[] = [];
    const findTimes = async (serviceId: string) => { calls.push(serviceId); return [first, next, nearest]; };
    const firstReply = await handleTurn('Are you free for a Silk Press on Saturday at 3?', context, { model, findTimes });
    expect(firstReply).toMatchObject({ decision: 'replied', serviceId: 'silk', action: 'book', offeredTimes: [nearest] });
    expect(firstReply.reply).toContain('3:00 PM isn’t available');
    const nextContext: TurnContext = { ...context, webBooking: { ...context.webBooking!, previousServiceId: firstReply.serviceId } };
    const nextReply = await handleTurn('I want to book the next available', nextContext, { model, findTimes });
    expect(nextReply.offeredTimes?.[0]).toEqual(first);
    const typo = await handleTurn('slik press??', nextContext, { model, findTimes });
    expect(typo).toMatchObject({ decision: 'replied', serviceId: 'silk' });
    expect(typo.reply).not.toContain('https://');
    expect(calls).toEqual(['silk', 'silk', 'silk']);
  });

  it('offers exact request slots and falls forward only when there are no openings that day', async () => {
    const request = 'Are you free for a silk press on Saturday at 3?';
    const exact = await handleTurn(request, context, { model, findTimes: async () => [first, sat, nearest] });
    expect(exact).toMatchObject({ offeredTimes: [sat], decision: 'replied' });
    expect(exact.reply).not.toContain('confirmed');
    const noSaturday = await handleTurn(request, context, { model, findTimes: async () => [first, next] });
    expect(noSaturday.offeredTimes).toEqual([next]);
    expect(noSaturday.reply).toContain('There are no openings');
  });

  it('offers tappable choices instead of picking an ambiguous service', async () => {
    const another = { ...context.services[0]!, id: 'silt', name: 'Silt Press' };
    const ambiguous = await handleTurn('Sils Press?', { ...context, services: [...context.services, another] }, { model, findTimes: async () => [] });
    expect(ambiguous.serviceChoices?.map(service => service.id)).toEqual(['silk', 'silt']);
    expect(ambiguous.decision).toBe('replied');
  });

  it('keeps the date or intent when the client selects a service', async () => {
    const deps = { model, findTimes: async () => [first, nearest] };
    const question = 'Are you free on Nov 28 at 3?';
    const choices = await handleTurn(question, context, deps);
    expect(choices.serviceChoices).toEqual([{ id: 'silk', name: 'Silk Press' }]);
    const selection = { ...context.webBooking!, selectedServiceId: 'silk' };
    const booking = await handleTurn('Silk Press', {
      ...context, webBooking: { ...selection, pendingChoice: { intent: 'offer_times', message: question } },
    }, deps);
    expect(booking.offeredTimes).toEqual([nearest]);
    const price = await handleTurn('Silk Press', {
      ...context, webBooking: { ...selection, pendingChoice: { intent: 'price', message: 'What are your prices at the studio?' } },
    }, deps);
    expect(price).toMatchObject({ action: 'service', reply: 'Silk Press is $65.' });
  });

  it('uses public location prices, deposit rules and approved information', async () => {
    const deps = { model, findTimes: async () => [first] };
    expect((await handleTurn('How much is a Silk Press?', context, deps)).reply).toContain('Rooted Beauty Studio: $65');
    expect((await handleTurn('What is the Silk Press deposit?', context, deps)).reply).toContain('Rooted Beauty Salon: no deposit');
    expect((await handleTurn('Where should I park?', context, deps)).reply).toBe('Use the guest spots by the front door.');
    const denied = { ...context, webBooking: { ...context.webBooking!, allowCardDeposits: false } };
    const availability = await handleTurn('Are you free for a silk press?', denied, { model, findTimes: async () => [time(first.starts_at, 'studio'), first] });
    expect(availability.offeredTimes).toEqual([first]);
  });

  it('still gives complaints and quotes to the stylist with no booking tool', async () => {
    for (const text of ['My Silk Press was awful. Are you free Saturday at 3?', 'Could I get a quote for my Silk Press?']) {
      const result = await handleTurn(text, context, { model, findTimes: async () => { throw new Error('Unexpected lookup'); } });
      expect(result.decision).toBe('handoff');
      expect(result.offeredTimes).toBeUndefined();
    }
  });
});
