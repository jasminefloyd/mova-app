// Mova Help, phase 3: "Show me" walkthroughs and screen tips.
// A walkthrough opens the real screen and highlights each thing to tap, one step at a time. Targets are CSS
// selectors on the live app; when one isn't on screen (a different layout, nothing to tap yet) the step still
// shows its words, just without the highlight. Each walkthrough belongs to the article that explains the task.

export type WalkthroughStep = { target: string | null; titleKey: string; bodyKey: string };
export type Walkthrough = { id: string; articleSlug: string; appPath: string; steps: WalkthroughStep[] };

export const WALKTHROUGHS: Walkthrough[] = [
  {
    id: 'request-to-book', articleSlug: 'instant-vs-request', appPath: 'settings/locations',
    steps: [
      { target: '.mova-location-card__chips', titleKey: 'help.tours.requestToBook.s1Title', bodyKey: 'help.tours.requestToBook.s1Body' },
      { target: '.mova-location-card__toggle', titleKey: 'help.tours.requestToBook.s2Title', bodyKey: 'help.tours.requestToBook.s2Body' },
      { target: '.mova-location-card__actions .mova-button--secondary', titleKey: 'help.tours.requestToBook.s3Title', bodyKey: 'help.tours.requestToBook.s3Body' },
    ],
  },
  {
    id: 'turn-off-location', articleSlug: 'turn-off-a-location', appPath: 'settings/locations',
    steps: [
      { target: '.mova-location-card__toggle', titleKey: 'help.tours.turnOff.s1Title', bodyKey: 'help.tours.turnOff.s1Body' },
      { target: '.mova-location-card__actions .mova-button--secondary', titleKey: 'help.tours.turnOff.s2Title', bodyKey: 'help.tours.turnOff.s2Body' },
      { target: null, titleKey: 'help.tours.turnOff.s3Title', bodyKey: 'help.tours.turnOff.s3Body' },
    ],
  },
  {
    id: 'block-time', articleSlug: 'block-time', appPath: 'calendar',
    steps: [
      { target: '.mova-calendar__fab', titleKey: 'help.tours.blockTime.s1Title', bodyKey: 'help.tours.blockTime.s1Body' },
      { target: null, titleKey: 'help.tours.blockTime.s2Title', bodyKey: 'help.tours.blockTime.s2Body' },
    ],
  },
  {
    id: 'new-appointment', articleSlug: 'add-an-appointment', appPath: 'calendar',
    steps: [
      { target: '.mova-calendar__fab', titleKey: 'help.tours.newAppointment.s1Title', bodyKey: 'help.tours.newAppointment.s1Body' },
      { target: null, titleKey: 'help.tours.newAppointment.s2Title', bodyKey: 'help.tours.newAppointment.s2Body' },
    ],
  },
  {
    id: 'booking-requests', articleSlug: 'booking-requests', appPath: 'calendar',
    steps: [
      { target: '.mova-calendar__view-tabs', titleKey: 'help.tours.requests.s1Title', bodyKey: 'help.tours.requests.s1Body' },
      { target: null, titleKey: 'help.tours.requests.s2Title', bodyKey: 'help.tours.requests.s2Body' },
    ],
  },
];

export function walkthroughForArticle(slug: string | null | undefined): Walkthrough | null {
  return slug ? WALKTHROUGHS.find((tour) => tour.articleSlug === slug) ?? null : null;
}

/** Screen tips: one short card the first time a stylist opens a busy screen, pointing to the article that helps. */
export type ScreenTip = { id: string; screen: string; articleSlug: string; titleKey: string; bodyKey: string };
export const SCREEN_TIPS: ScreenTip[] = [
  { id: 'tip-locations-mode', screen: 'locations', articleSlug: 'instant-vs-request', titleKey: 'help.tips.locations.title', bodyKey: 'help.tips.locations.body' },
  { id: 'tip-services-deposits', screen: 'services', articleSlug: 'how-deposits-work', titleKey: 'help.tips.services.title', bodyKey: 'help.tips.services.body' },
  { id: 'tip-payments-stripe', screen: 'payments', articleSlug: 'connect-stripe', titleKey: 'help.tips.payments.title', bodyKey: 'help.tips.payments.body' },
];

export const TIPS_SEEN_KEY = 'mova_help_tips_seen';

export function tipFor(screen: string, seen: readonly string[]): ScreenTip | null {
  return SCREEN_TIPS.find((tip) => tip.screen === screen && !seen.includes(tip.id)) ?? null;
}

export function readSeenTips(): string[] {
  try {
    const raw = window.localStorage.getItem(TIPS_SEEN_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch { return []; }
}

export function markTipSeen(id: string) {
  try {
    const seen = readSeenTips();
    if (!seen.includes(id)) window.localStorage.setItem(TIPS_SEEN_KEY, JSON.stringify([...seen, id]));
  } catch { /* storage unavailable: the tip may show again, which is harmless */ }
}
