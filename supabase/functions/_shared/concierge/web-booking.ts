import type { OpenTime, TurnService } from './turn.ts';
import { formatMoney, type Locale } from './replies.ts';

export type CatalogOffer = { locationId: string; locationName: string; price: number; deposit: number };
export type BookingQuestion = 'offer_times' | 'price' | 'deposit';
export type WebBookingContext = {
  now: Date;
  timeZone: string;
  previousServiceId?: string;
  allowCardDeposits: boolean;
};

const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const spanishDays = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
const normalize = (value: string) => value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, ' ').trim();

function similar(left: string, right: string) {
  if (left === right) return true;
  if (Math.min(left.length, right.length) < 4 || Math.abs(left.length - right.length) > 1) return false;
  if (left.length === right.length) {
    const indices = [...left].map((char, index) => char === right[index] ? -1 : index).filter(index => index >= 0);
    return indices.length === 1 || (indices.length === 2 && indices[1] === indices[0]! + 1 &&
      left[indices[0]!] === right[indices[1]!] && left[indices[1]!] === right[indices[0]!]);
  }
  const [shorter, longer] = left.length < right.length ? [left, right] : [right, left];
  const difference = [...shorter].findIndex((char, index) => char !== longer[index]);
  return difference === -1 || shorter.slice(difference) === longer.slice(difference + 1);
}

export function matchWebServices(message: string, services: TurnService[]) {
  const words = normalize(message).split(' ');
  const matches = services.flatMap(service => {
    const name = normalize(service.name).split(' ');
    const exact = words.some((_, index) => name.every((word, part) => word === words[index + part]));
    const fuzzy = name.length > 1 && words.some((_, index) => {
      const phrase = words.slice(index, index + name.length);
      return phrase.length === name.length && name.filter((word, part) => word !== phrase[part]).length === 1
        && name.every((word, part) => similar(word, phrase[part]!));
    });
    return exact || fuzzy ? [{ service, score: (exact ? 100 : 0) + name.length }] : [];
  });
  const best = Math.max(...matches.map(match => match.score));
  return matches.filter(match => match.score === best).map(match => match.service);
}

function localDay(instant: string | Date, timeZone: string) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(instant));
}

function plusDays(date: string, amount: number) {
  const day = new Date(date + 'T12:00:00Z');
  day.setUTCDate(day.getUTCDate() + amount);
  return day.toISOString().slice(0, 10);
}

const months = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const monthPattern = months.map(name => name.slice(0, 3) + '(?:' + name.slice(3) + ')?').join('|');
const datePhrase = new RegExp('\\b(' + monthPattern + ')\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b', 'i');

function namedDate(message: string, today: string) {
  const match = datePhrase.exec(message);
  if (!match) return undefined;
  const month = months.findIndex(name => name.startsWith(match[1]!.toLowerCase())) + 1;
  const suffix = '-' + String(month).padStart(2, '0') + '-' + match[2]!.padStart(2, '0');
  let year = Number(match[3] ?? today.slice(0, 4));
  if (!match[3] && String(year) + suffix < today) year += 1;
  const date = String(year).padStart(4, '0') + suffix;
  const parsed = new Date(date);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? date : undefined;
}

export function requestedSchedule(message: string, context: WebBookingContext) {
  const text = normalize(message);
  const today = localDay(context.now, context.timeZone);
  const words = text.split(' ');
  const index = weekdays.findIndex((day, i) => words.includes(day) || words.includes(spanishDays[i]!));
  const iso = message.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0];
  const parsedISO = iso && Number.isFinite(Date.parse(iso)) && new Date(iso).toISOString().slice(0, 10) === iso ? iso : undefined;
  const offset = (index - new Date(today + 'T12:00:00Z').getUTCDay() + 7) % 7;
  const date = parsedISO ?? namedDate(message, today) ?? (/\b(tomorrow|manana)\b/.test(text) ? plusDays(today, 1) : /\b(today|hoy)\b/.test(text) ? today :
    index < 0 ? undefined : plusDays(today, offset || (/\bnext\b/.test(text) ? 7 : 0)));
  const raw = message.toLowerCase().match(/(?:\b(?:at|a la|a las)\s+|\b)(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b|\b(?:at|a la|a las)\s+(\d{1,2})(?::(\d{2}))?\b|\b(\d{1,2}):(\d{2})\b/);
  const hour = raw ? Number(raw[1] ?? raw[4] ?? raw[6]) : NaN;
  const minute = Number(raw?.[2] ?? raw?.[5] ?? raw?.[7] ?? 0);
  const meridiem = raw?.[3]?.[0];
  const normalizedHour = meridiem ? hour % 12 + (meridiem === 'p' ? 12 : 0) : hour > 0 && hour < 8 ? hour + 12 : hour;
  const minutes = hour >= 0 && hour < 24 && minute < 60 && (!meridiem || (hour >= 1 && hour <= 12))
    ? normalizedHour * 60 + minute : undefined;
  return { date, minutes, today };
}

export function webBookingIntent(message: string, hasService: boolean, schedule: ReturnType<typeof requestedSchedule>): BookingQuestion | undefined {
  const text = normalize(message);
  if (/\b(deposit|down payment|deposito|anticipo)\b/.test(text)) return 'deposit';
  if (/\b(price|prices|cost|how much|cuanto|precio|cuesta)\b/.test(text)) return 'price';
  if (/\b(available|availability|openings?|free|book|reservar|disponibles?|horarios?)\b/.test(text) ||
      (hasService && (schedule.date || schedule.minutes !== undefined))) return 'offer_times';
  return undefined;
}

export function isServiceChoice(message: string, service: TurnService) {
  const normalized = normalize(message);
  return normalized.split(' ').length === normalize(service.name).split(' ').length;
}

function clockMinutes(time: OpenTime) {
  const local = new Intl.DateTimeFormat('en-GB', { timeZone: time.time_zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .format(new Date(time.starts_at)).split(':');
  return Number(local[0]) * 60 + Number(local[1]);
}

function requestedOffers(service: TurnService, message: string) {
  const offers = service.offers ?? [];
  const text = ' ' + normalize(message) + ' ';
  const exact = offers.filter(offer => text.includes(' ' + normalize(offer.locationName) + ' '));
  if (exact.length) return exact;
  const bySuffix = offers.filter(offer => {
    const suffix = normalize(offer.locationName).split(' ').at(-1) ?? '';
    return suffix.length >= 4 && text.includes(' ' + suffix + ' ');
  });
  return bySuffix.length === 1 ? bySuffix : offers;
}

export function chooseWebTimes(times: OpenTime[], schedule: ReturnType<typeof requestedSchedule>, context: WebBookingContext, service: TurnService, message = '') {
  const offers = requestedOffers(service, message);
  const eligible = times.filter(time => time.location_id && Date.parse(time.starts_at) > context.now.getTime()
    && offers.some(offer => offer.locationId === time.location_id && (context.allowCardDeposits || offer.deposit === 0)))
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  const dateOf = (time: OpenTime) => localDay(time.starts_at, time.time_zone);
  if (!schedule.date && schedule.minutes === undefined) return { times: eligible.slice(0, 3), match: 'next' as const };
  const onDay = schedule.date ? eligible.filter(time => dateOf(time) === schedule.date) : eligible;
  const target = schedule.minutes;
  if (target !== undefined) {
    const exact = onDay.filter(time => clockMinutes(time) === target);
    if (exact.length) return { times: exact.slice(0, 3), match: 'exact' as const };
  }
  if (onDay.length) {
    const nearby = target === undefined ? onDay : [...onDay].sort((left, right) => Math.abs(clockMinutes(left) - target) - Math.abs(clockMinutes(right) - target));
    return { times: nearby.slice(0, 3), match: target === undefined ? 'day' as const : 'nearby' as const };
  }
  const later = eligible.filter(time => dateOf(time) > schedule.date!);
  return { times: later.filter(time => dateOf(time) === (later[0] && dateOf(later[0]))).slice(0, 3), match: 'later' as const };
}

export function requestedLabel(schedule: ReturnType<typeof requestedSchedule>, locale: Locale) {
  const day = schedule.date ? new Intl.DateTimeFormat(locale, { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' })
    .format(new Date(schedule.date + 'T12:00:00Z')) : '';
  const time = schedule.minutes === undefined ? '' : new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' })
    .format(new Date(Date.UTC(2000, 0, 1, 0, schedule.minutes)));
  return [day, time].filter(Boolean).join(locale === 'es-US' ? ' a las ' : ' at ');
}

export function catalogReply(service: TurnService, intent: 'price' | 'deposit', locale: Locale, message = '') {
  const offers = requestedOffers(service, message);
  const spanish = locale === 'es-US';
  const amount = (offer: CatalogOffer) => intent === 'price' ? offer.price : offer.deposit;
  const label = (value: number) => intent === 'deposit'
    ? value === 0 ? (spanish ? 'sin depósito' : 'no deposit') : formatMoney(value, locale)
    : formatMoney(value, locale);
  if (!offers.length) return null;
  const value = amount(offers[0]!);
  if (offers.every(offer => amount(offer) === value)) {
    if (intent === 'price') return spanish ? `${service.name} cuesta ${label(value)}.` : `${service.name} is ${label(value)}.`;
    if (value === 0) return spanish ? `${service.name} no requiere depósito.` : `${service.name} doesn’t require a deposit.`;
    return spanish ? `El depósito de ${service.name} es de ${label(value)}.` : `The deposit for ${service.name} is ${label(value)}.`;
  }
  const list = offers.map(offer => `${offer.locationName}: ${label(amount(offer))}`).join('\n');
  return `${intent === 'price' ? (spanish ? 'Precio' : 'Price') : (spanish ? 'Depósito' : 'Deposit')} · ${service.name}\n${list}`;
}
