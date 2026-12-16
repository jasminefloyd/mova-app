import { campaignAttribution, discoveryLabel, discoveryPath, type DiscoveryEvent } from './discovery-contract';

const key = 'mova_discovery_visit';
const visitorKey = 'mova_discovery_browser';
const visitTimeout = 30 * 60 * 1000;
type Visit = Pick<DiscoveryEvent, 'visit' | 'landing' | 'channel' | 'source' | 'medium' | 'campaign' | 'content' | 'referrer'> & { seenAt: number };
let visit: Visit | undefined;
let lastPage: string | undefined;
let pending: { visit: string; request: Promise<unknown> } | undefined;

function browserVisitor(): string | undefined {
  try {
    const saved = localStorage.getItem(visitorKey);
    if (saved && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(saved)) return saved;
    const id = crypto.randomUUID();
    localStorage.setItem(visitorKey, id);
    return id;
  } catch { return undefined; }
}

function channelFor(host: string, campaign: boolean, paidClick: boolean, medium: string): Visit['channel'] {
  if (medium === 'organic_social') return 'social';
  if (campaign || paidClick) return 'paid search';
  if (/(^|\.)(instagram\.com|facebook\.com|tiktok\.com|linkedin\.com|youtube\.com|reddit\.com|pinterest\.com|x\.com|t\.co)$/.test(host)) return 'social';
  if (/(^|\.)(google\.(?:com|[a-z]{2,3}|co\.[a-z]{2}|com\.[a-z]{2})|bing\.com|search\.yahoo\.com|duckduckgo\.com)$/.test(host)) return 'organic search';
  return host ? 'referral' : 'direct / unknown';
}

function activeVisit(path: string): Visit | undefined {
  if (typeof window === 'undefined' || !discoveryPath.safeParse(path).success || !globalThis.crypto?.randomUUID
    || (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl) return;
  if (!visit) {
    try {
      const saved = sessionStorage.getItem(key);
      if (saved) visit = JSON.parse(saved) as Visit;
    } catch { /* Use memory if browser storage is unavailable. */ }
  }
  const now = Date.now();
  const params = new URLSearchParams(window.location.search);
  const tagged = campaignAttribution(params.get('utm_campaign'), params.get('utm_content'), params.get('utm_source'), params.get('utm_medium'));
  const incomingCampaign = tagged.campaign && (tagged.campaign !== visit?.campaign || tagged.content !== (visit?.content ?? ''));
  if (!visit || !(now - visit.seenAt < visitTimeout) || incomingCampaign) {
    let host = '';
    try {
      const referrer = new URL(document.referrer);
      if (referrer.hostname.replace(/^www\./, '') !== window.location.hostname.replace(/^www\./, '')) host = discoveryLabel.safeParse(referrer.hostname).data ?? '';
    } catch { /* No usable external referrer. */ }
    const hasPaidClick = ['gclid', 'gbraid', 'wbraid', 'msclkid'].some(name => params.has(name));
    const source = tagged.source || (hasPaidClick ? (params.has('msclkid') ? 'bing' : 'google') : host);
    const medium = tagged.medium || (hasPaidClick ? 'cpc' : '');
    visit = {
      visit: crypto.randomUUID(), landing: path, seenAt: now,
      channel: channelFor(host, Boolean(tagged.campaign), hasPaidClick, tagged.medium),
      source, medium, campaign: tagged.campaign, content: tagged.content, referrer: host,
    };
  }
  visit.seenAt = now;
  try { sessionStorage.setItem(key, JSON.stringify(visit)); } catch { /* Optional storage. */ }
  return visit;
}

function send(path: string, eventName: DiscoveryEvent['eventName'], placement?: DiscoveryEvent['placement']) {
  const active = activeVisit(path);
  if (!active) return;
  const { visit, landing, channel, source, medium, campaign, content = '', referrer = '' } = active;
  const visitor = browserVisitor();
  const event: DiscoveryEvent = {
    visit, landing, channel, source, medium, campaign, content, referrer,
    ...(visitor ? { visitor } : {}), path, signupClick: eventName === 'signup_cta_click',
    event: crypto.randomUUID(), eventName, ...(placement ? { placement } : {}),
  };
  pending = {
    visit,
    request: fetch('/api/discovery-event', { method: 'POST', body: JSON.stringify(event), credentials: 'omit', keepalive: true, referrerPolicy: 'origin' })
      .catch(() => undefined),
  };
}

export function trackDiscoveryPage(path: string, locationKey: string) {
  const page = `${path}:${locationKey}`;
  if (lastPage === page) return;
  lastPage = page;
  send(path, 'page_view');
}

export function trackDiscoverySignupClick(path: string, placement?: 'hero' | 'footer') {
  send(path, 'signup_cta_click', placement);
}

export function trackDiscoveryDemoPlay(path: string) {
  send(path, 'demo_play');
}

/** Pass the landing visit only when asking Auth to create a new stylist account. */
export async function discoverySignupVisit(): Promise<string | undefined> {
  const signupVisit = activeVisit('/signup');
  if (!signupVisit) return;
  if (pending?.visit !== signupVisit.visit) send('/signup', 'page_view');
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([pending?.request, new Promise<void>(resolve => { timeout = setTimeout(resolve, 1200); })]);
  } finally {
    clearTimeout(timeout);
  }
  return signupVisit.visit;
}
