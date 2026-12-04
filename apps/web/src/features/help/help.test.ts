import { describe, expect, it } from 'vitest';
import en from '../../i18n/resources/en-US/common.json';
import es from '../../i18n/resources/es-US/common.json';
import { HELP_APP_PATHS, HELP_SCREENS, HELP_TOPICS, helpScreenFor, safeHelpAppPath } from './help-catalog';
import { SCREEN_TIPS, WALKTHROUGHS, tipFor, walkthroughForArticle } from './walkthroughs';
import { helpfulShare } from '../admin/support/AdminSupportArticlesPage';
import { microsToDollars } from '../admin/support/AdminHelpUsagePage';
import { needsReview, parseKeywords, supportDraftErrors, supportPayload, supportSlugify, emptySupportDraft } from '../admin/support/support-model';

function lookup(bundle: unknown, key: string): unknown {
  return key.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), bundle);
}

describe('helpScreenFor', () => {
  const id = 'BID-123';
  it('maps stylist app paths to help screens', () => {
    expect(helpScreenFor('/BID-123', id)).toBe('home');
    expect(helpScreenFor('/BID-123/', id)).toBe('home');
    expect(helpScreenFor('/BID-123/calendar/block-time', id)).toBe('calendar');
    expect(helpScreenFor('/BID-123/appointments/abc/pay', id)).toBe('get_paid');
    expect(helpScreenFor('/BID-123/appointments/abc', id)).toBe('appointment');
    expect(helpScreenFor('/BID-123/clients', id)).toBe('clients');
    expect(helpScreenFor('/BID-123/clients/new', id)).toBe('clients');
    expect(helpScreenFor('/BID-123/clients/abc', id)).toBe('client');
    expect(helpScreenFor('/BID-123/settings/reviews', id)).toBe('reviews');
    expect(helpScreenFor('/BID-123/growth/price-pilot', id)).toBe('price_pilot');
    expect(helpScreenFor('/BID-123/settings/locations', id)).toBe('locations');
    expect(helpScreenFor('/BID-123/settings', id)).toBe('settings');
    expect(helpScreenFor('/BID-123/unknown-place', id)).toBe('home');
  });
});

describe('safeHelpAppPath', () => {
  it('keeps app paths and Home, and refuses anything else', () => {
    expect(safeHelpAppPath('')).toBe('');
    expect(safeHelpAppPath('settings/locations')).toBe('settings/locations');
    expect(safeHelpAppPath(null)).toBeNull();
    expect(safeHelpAppPath('https://evil.example.com')).toBeNull();
    expect(safeHelpAppPath('/settings')).toBeNull();
    expect(safeHelpAppPath('settings//x')).toBeNull();
    expect(safeHelpAppPath('settings/../admin')).toBeNull();
  });
  it('accepts every Take me there destination offered in the editor', () => {
    for (const item of HELP_APP_PATHS) expect(safeHelpAppPath(item.path)).toBe(item.path);
  });
});

describe('walkthroughs and tips', () => {
  it('have their words in English and Spanish', () => {
    const keys = [
      ...WALKTHROUGHS.flatMap((tour) => tour.steps.flatMap((step) => [step.titleKey, step.bodyKey])),
      ...SCREEN_TIPS.flatMap((tip) => [tip.titleKey, tip.bodyKey]),
      ...HELP_TOPICS.map((topic) => `help.topics.${topic.key}`),
      ...HELP_SCREENS.map((screen) => `help.screens.${screen.key}`),
    ];
    for (const key of keys) {
      expect(typeof lookup(en, key), key).toBe('string');
      expect(typeof lookup(es, key), key).toBe('string');
    }
  });
  it('open safe app paths and point at screens Help knows', () => {
    for (const tour of WALKTHROUGHS) expect(safeHelpAppPath(tour.appPath)).toBe(tour.appPath);
    const screens: string[] = HELP_SCREENS.map((screen) => screen.key);
    for (const tip of SCREEN_TIPS) expect(screens).toContain(tip.screen);
  });
  it('finds a walkthrough by article and skips tips already seen', () => {
    expect(walkthroughForArticle('instant-vs-request')?.id).toBe('request-to-book');
    expect(walkthroughForArticle('nope')).toBeNull();
    expect(walkthroughForArticle(undefined)).toBeNull();
    const first = tipFor('locations', []);
    expect(first).not.toBeNull();
    expect(tipFor('locations', [first!.id])).toBeNull();
    expect(tipFor('home', [])).toBeNull();
  });
});

describe('support article admin', () => {
  it('cleans search words and flags too many', () => {
    expect(parseKeywords(' Deposit, deposit ,refund,, ').keywords).toEqual(['deposit', 'refund']);
    expect(parseKeywords(Array.from({ length: 21 }, (_, i) => `w${i}`).join(',')).error).toBe(true);
  });
  it('builds slugs and checks drafts', () => {
    expect(supportSlugify('How do deposits work?')).toBe('how-do-deposits-work');
    expect(supportSlugify('Señal y depósitos')).toBe('senal-y-depositos');
    const draft = { ...emptySupportDraft(), title: 'Deposits', slug: 'deposits' };
    expect(supportDraftErrors(draft, false)).toEqual({});
    expect(supportDraftErrors(draft, true).body).toBeTruthy();
    expect(supportDraftErrors({ ...draft, slug: 'Bad Slug' }, false).slug).toBeTruthy();
    expect(supportPayload({ ...draft, appPath: '' }).app_path).toBeNull();
  });
  it('asks for a re-check after 90 days', () => {
    const now = new Date('2026-12-04T12:00:00Z');
    expect(needsReview(null, now)).toBe(true);
    expect(needsReview('2026-11-01T00:00:00Z', now)).toBe(false);
    expect(needsReview('2026-08-01T00:00:00Z', now)).toBe(true);
  });
  it('reports helpful share and answer cost', () => {
    expect(helpfulShare(0, 0)).toBeNull();
    expect(helpfulShare(3, 1)).toBe(75);
    expect(microsToDollars(20_000_000)).toMatch(/20/);
    expect(microsToDollars(12_340)).toMatch(/0\.01/);
  });
});
