import { z } from 'zod';

export const discoveryPath = z.string().regex(/^\/(?:features|pricing|calculator|signup|guides(?:\/[a-z0-9-]{1,140})?)?$/);
export const discoveryLabel = z.string().regex(/^[a-z0-9._-]{0,100}$/);
export const discoveryContent = z.string().regex(/^[a-z0-9._-]{0,120}$/);
export const PRICEPILOT_CAMPAIGN = 'aig_pp_search';
export const PRICEPILOT_CONTENT = 'pricepilot';

/** Google Ads campaigns the website records, each with the ad groups (utm_content) it may name. */
export const AD_CAMPAIGNS: Readonly<Record<string, readonly string[]>> = {
  [PRICEPILOT_CAMPAIGN]: [PRICEPILOT_CONTENT, 'price_menu'],
  stylist_signup_search: ['independent', 'booking_app', 'alternatives'],
};

/** The campaign and ad group to record for a visit; anything not listed above is left blank. */
export function adCampaign(campaign: string | null | undefined, content: string | null | undefined): { campaign: string; content: string } {
  const groups = campaign ? AD_CAMPAIGNS[campaign] : undefined;
  if (!campaign || !groups || !Object.hasOwn(AD_CAMPAIGNS, campaign)) return { campaign: '', content: '' };
  return { campaign, content: content && groups.includes(content) ? content : '' };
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
}).strict();
export type DiscoveryEvent = z.infer<typeof discoveryEvent>;
