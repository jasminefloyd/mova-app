// Mova Help: the fixed lists shared by the stylist app and the admin Support Articles editor.
// Screen keys tie an article to the app screens it is about; app paths are where "Take me there" goes.
// The database checks the shape of both (migration 0144); these lists are what the editors offer.

export const HELP_TOPICS = [
  { key: 'getting_started', label: 'Getting started' },
  { key: 'booking_calendar', label: 'Booking & calendar' },
  { key: 'payments', label: 'Payments & payouts' },
  { key: 'clients', label: 'Clients & notes' },
  { key: 'reviews', label: 'Reviews' },
  { key: 'ai_growth', label: 'AI & growth' },
  { key: 'account', label: 'Your page, plan & account' },
] as const;
export type HelpTopic = (typeof HELP_TOPICS)[number]['key'];

export const HELP_SCREENS = [
  { key: 'home', label: 'Home' },
  { key: 'calendar', label: 'Calendar' },
  { key: 'appointment', label: 'An appointment' },
  { key: 'get_paid', label: 'Get paid' },
  { key: 'clients', label: 'Clients' },
  { key: 'client', label: 'A client profile' },
  { key: 'reviews', label: 'Reviews' },
  { key: 'reports', label: 'Reports' },
  { key: 'money', label: 'Money' },
  { key: 'revenue', label: 'AI Revenue Center' },
  { key: 'concierge', label: 'Concierge' },
  { key: 'price_pilot', label: 'PricePilot' },
  { key: 'marketing', label: 'Marketing' },
  { key: 'settings', label: 'Settings' },
  { key: 'profile', label: 'Profile & looks' },
  { key: 'qr', label: 'Show my QR code' },
  { key: 'services', label: 'Services & prices' },
  { key: 'locations', label: 'Locations & hours' },
  { key: 'payments', label: 'Payments & payouts' },
  { key: 'connections', label: 'Connections' },
  { key: 'plan', label: 'Plan' },
  { key: 'notifications', label: 'Language & notifications' },
  { key: 'privacy', label: 'Privacy & data' },
] as const;
export type HelpScreen = (typeof HELP_SCREENS)[number]['key'];

/** Where "Take me there" can go, relative to the stylist's business. '' is Home. */
export const HELP_APP_PATHS = [
  { path: '', label: 'Home' },
  { path: 'calendar', label: 'Calendar' },
  { path: 'calendar/new-appointment', label: 'Calendar › New appointment' },
  { path: 'calendar/block-time', label: 'Calendar › Block time' },
  { path: 'clients', label: 'Clients' },
  { path: 'clients/new', label: 'Clients › Add client' },
  { path: 'clients/import', label: 'Clients › Import' },
  { path: 'reports', label: 'Reports' },
  { path: 'reports/reputation', label: 'Reviews' },
  { path: 'money', label: 'Money' },
  { path: 'growth', label: 'AI Revenue Center' },
  { path: 'growth/concierge', label: 'Concierge' },
  { path: 'growth/concierge/setup', label: 'Concierge › Teach it' },
  { path: 'growth/price-pilot', label: 'PricePilot' },
  { path: 'growth/marketing', label: 'Marketing' },
  { path: 'settings', label: 'Settings' },
  { path: 'settings/profile', label: 'Settings › Profile, photo & looks' },
  { path: 'settings/portfolio', label: 'Settings › Manage looks' },
  { path: 'settings/qr', label: 'Settings › Show my QR code' },
  { path: 'settings/services', label: 'Settings › Services, prices & deposits' },
  { path: 'settings/locations', label: 'Settings › Locations & hours' },
  { path: 'settings/payments', label: 'Settings › Payments & payouts' },
  { path: 'settings/connections', label: 'Settings › Connections' },
  { path: 'settings/connections/stripe', label: 'Settings › Connections › Stripe' },
  { path: 'settings/connections/google', label: 'Settings › Connections › Google' },
  { path: 'settings/connections/google-calendar', label: 'Settings › Connections › Google Calendar' },
  { path: 'settings/connections/apple-calendar', label: 'Settings › Connections › Apple Calendar' },
  { path: 'settings/plan', label: 'Settings › Plan' },
  { path: 'settings/notifications', label: 'Settings › Language & notifications' },
  { path: 'settings/privacy', label: 'Settings › Privacy & data' },
] as const;

const APP_PATH_SHAPE = /^[a-z0-9][a-z0-9/_-]{0,119}$/;

/** The app path an article's "Take me there" may open, or null when it is not a safe app path. '' is Home. */
export function safeHelpAppPath(appPath: string | null | undefined): string | null {
  if (appPath == null) return null;
  if (appPath === '') return '';
  return APP_PATH_SHAPE.test(appPath) && !appPath.includes('//') && !appPath.includes('..') ? appPath : null;
}

// Ordered: the first prefix that matches wins.
const SCREEN_RULES: Array<[RegExp, HelpScreen]> = [
  [/^calendar\/(new-appointment|add|block-time)?$/, 'calendar'],
  [/^calendar/, 'calendar'],
  [/^appointments\/[^/]+\/pay/, 'get_paid'],
  [/^appointments\//, 'appointment'],
  [/^clients\/(new|import)$/, 'clients'],
  [/^clients\/[^/]+/, 'client'],
  [/^clients$/, 'clients'],
  [/^(reports\/reputation|settings\/reviews)/, 'reviews'],
  [/^reports/, 'reports'],
  [/^money/, 'money'],
  [/^growth\/concierge/, 'concierge'],
  [/^growth\/price-pilot/, 'price_pilot'],
  [/^growth\/marketing/, 'marketing'],
  [/^(growth|start-trial)/, 'revenue'],
  [/^settings\/(profile|portfolio)/, 'profile'],
  [/^settings\/qr/, 'qr'],
  [/^settings\/services/, 'services'],
  [/^settings\/locations/, 'locations'],
  [/^settings\/payments/, 'payments'],
  [/^settings\/(connections|google|calendar-sync)/, 'connections'],
  [/^settings\/plan/, 'plan'],
  [/^settings\/notifications/, 'notifications'],
  [/^settings\/privacy/, 'privacy'],
  [/^settings/, 'settings'],
  [/^notifications/, 'notifications'],
];

/** Which help screen key a stylist-app pathname belongs to, for "About this screen" suggestions. */
export function helpScreenFor(pathname: string, businessId: string): HelpScreen {
  const base = `/${encodeURIComponent(businessId)}`;
  let rest = pathname.startsWith(base) ? pathname.slice(base.length) : pathname;
  rest = rest.replace(/^\/+|\/+$/g, '');
  if (!rest) return 'home';
  for (const [pattern, screen] of SCREEN_RULES) if (pattern.test(rest)) return screen;
  return 'home';
}

export function helpTopicLabel(topic: string): string {
  return HELP_TOPICS.find((item) => item.key === topic)?.label ?? topic;
}

export function helpScreenLabel(screen: string): string {
  return HELP_SCREENS.find((item) => item.key === screen)?.label ?? screen;
}
