import { z } from 'zod';

export const discoveryPath = z.string().regex(/^\/(?:features|pricing|calculator|signup|two-salons|guides(?:\/[a-z0-9-]{1,140})?)?$/);
export const discoveryLabel = z.string().regex(/^[a-z0-9._-]{0,100}$/);
export const discoveryContent = z.string().regex(/^[a-z0-9._-]{0,120}$/);
export const PRICEPILOT_CAMPAIGN = 'aig_pp_search';
export const PRICEPILOT_CONTENT = 'pricepilot';
export const TWO_SALONS_CAMPAIGN = 'mova_two_salons_5day';

/** Google Ads campaigns the website records, each with the ad groups (utm_content) it may name. */
export const AD_CAMPAIGNS: Readonly<Record<string, readonly string[]>> = {
  [PRICEPILOT_CAMPAIGN]: [PRICEPILOT_CONTENT, 'price_menu'],
  stylist_signup_search: ['independent', 'booking_app', 'alternatives'],
};

/** Keep known paid campaigns and the explicitly tagged two-salons Reddit campaign. */
export function campaignAttribution(campaign: string | null | undefined, content: string | null | undefined,
  source?: string | null, medium?: string | null): { campaign: string; content: string; source: string; medium: string } {
  const groups = campaign ? AD_CAMPAIGNS[campaign] : undefined;
  if (campaign && groups && Object.hasOwn(AD_CAMPAIGNS, campaign)) {
    return { campaign, content: content && groups.includes(content) ? content : '', source: 'google', medium: '' };
  }
  if (campaign === TWO_SALONS_CAMPAIGN && source === 'reddit' && medium === 'organic_social') {
    return { campaign, content: content && /^[a-z0-9-]{1,120}$/.test(content) ? content : '', source: 'reddit', medium };
  }
  return { campaign: '', content: '', source: '', medium: '' };
}

export const discoveryEvent = z.object({
  visit: z.string().uuid(),
  event: z.string().uuid(),
  path: discoveryPath,
  landing: discoveryPath,
  channel: z.enum(['organic search', 'paid search', 'social', 'email', 'referral', 'direct / unknown', 'other campaign']),
  source: discoveryLabel,
  medium: discoveryLabel,
  campaign: discoveryLabel,
  content: discoveryContent.optional(),
  visitor: z.string().uuid().optional(),
  referrer: discoveryLabel.optional(),
  signupClick: z.boolean(),
  eventName: z.enum(['page_view', 'signup_cta_click', 'demo_play']),
  placement: z.enum(['hero', 'footer']).optional(),
}).strict();
export type DiscoveryEvent = z.infer<typeof discoveryEvent>;
