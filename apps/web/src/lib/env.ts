import { z } from 'zod';

const optionalUrl = z.string().url().optional();
const publicEnvSchema = z.object({
  VITE_SUPABASE_URL: optionalUrl,
  VITE_SUPABASE_ANON_KEY: z.string().min(1).optional(),
  VITE_CLIENT_PROFILES_ENABLED: z.enum(['true','false']).optional(),
  VITE_WALLET_CLIENT_CARD_ENABLED: z.enum(['true','false']).optional(),
  VITE_CONCIERGE_WEB_CHAT_ENABLED: z.enum(['true','false']).optional(),
  VITE_STRIPE_TEST_MODE: z.enum(['true','false']).optional(),
  VITE_TRIAL_ENABLED: z.enum(['true','false']).optional(),
  VITE_HCAPTCHA_SITE_KEY: z.string().regex(/^[0-9a-f-]{20,64}$/i).optional(),
});

const rawEnv = {
  VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL || undefined,
  VITE_SUPABASE_ANON_KEY: import.meta.env.VITE_SUPABASE_ANON_KEY || undefined,
  VITE_CLIENT_PROFILES_ENABLED: import.meta.env.VITE_CLIENT_PROFILES_ENABLED || undefined,
  VITE_WALLET_CLIENT_CARD_ENABLED: import.meta.env.VITE_WALLET_CLIENT_CARD_ENABLED || undefined,
  VITE_CONCIERGE_WEB_CHAT_ENABLED: import.meta.env.VITE_CONCIERGE_WEB_CHAT_ENABLED || undefined,
  VITE_STRIPE_TEST_MODE: import.meta.env.VITE_STRIPE_TEST_MODE || undefined,
  VITE_TRIAL_ENABLED: import.meta.env.VITE_TRIAL_ENABLED || undefined,
  VITE_HCAPTCHA_SITE_KEY: import.meta.env.VITE_HCAPTCHA_SITE_KEY || undefined,
};

export const publicEnv = publicEnvSchema.parse(rawEnv);
/** Client profiles are on unless the deployment sets VITE_CLIENT_PROFILES_ENABLED=false (owner, Nov 22). */
export const clientProfilesEnabled = publicEnv.VITE_CLIENT_PROFILES_ENABLED !== 'false';
export const walletClientCardEnabled = publicEnv.VITE_WALLET_CLIENT_CARD_ENABLED === 'true';
export const stripeTestModeEnabled = publicEnv.VITE_STRIPE_TEST_MODE === 'true';
/** WP7: public pages talk about the 30-day trial. Turn on together with the trial_enabled platform switch. */
export const trialMarketingEnabled = publicEnv.VITE_TRIAL_ENABLED === 'true';
export const webChatEnabled = publicEnv.VITE_CONCIERGE_WEB_CHAT_ENABLED === 'true';
export const conciergeEnabled = import.meta.env.VITE_AI_CONCIERGE_ENABLED === 'true';
const conciergeReviewBusinessId = import.meta.env.VITE_CONCIERGE_REVIEW_BUSINESS_ID?.trim().toLowerCase();
export const conciergeReviewConfigured = Boolean(conciergeReviewBusinessId);
export function isConciergeReviewBusiness(businessId: string | null) {
  return !conciergeEnabled && Boolean(businessId && businessId.toLowerCase() === conciergeReviewBusinessId);
}
export const seatFillerEnabled = import.meta.env.VITE_SEAT_FILLER_ENABLED === 'true';
export const rebookingAutopilotEnabled = import.meta.env.VITE_REBOOKING_AUTOPILOT_ENABLED === 'true';
export const textsEnabled = import.meta.env.VITE_SMS_ENABLED === 'true';
/** Concierge on Instagram and Facebook, and the Meta row in Connections. Off until Meta approves the app (owner, Nov 29). */
export const metaConciergeEnabled = import.meta.env.VITE_META_CONCIERGE_ENABLED === 'true';
/** Concierge channels a stylist can switch on. Portfolio chat only at launch; texts and missed calls follow
 * VITE_SMS_ENABLED, Instagram follows VITE_META_CONCIERGE_ENABLED. */
export function conciergeChannelAvailable(channel: string) {
  if (channel === 'web_chat') return webChatEnabled;
  if (channel === 'sms' || channel === 'missed_call') return textsEnabled;
  if (channel === 'instagram' || channel === 'messenger') return metaConciergeEnabled;
  return false;
}
export const publicReviewsEnabled = import.meta.env.VITE_PUBLIC_REVIEWS_ENABLED === 'true';
/** Shown on feedback so the team knows which build a stylist used. */
export const appVersion = String(import.meta.env.VITE_APP_VERSION || import.meta.env.MODE || 'web').slice(0, 60);

export function requireSupabaseEnv(): { url: string; anonKey: string } {
  if (!publicEnv.VITE_SUPABASE_URL || !publicEnv.VITE_SUPABASE_ANON_KEY) {
    throw new Error('Supabase browser configuration is missing');
  }
  return { url: publicEnv.VITE_SUPABASE_URL, anonKey: publicEnv.VITE_SUPABASE_ANON_KEY };
}

/** O1: hCaptcha on the booking forms. Shown only when a site key is configured. */
export const hcaptchaSiteKey = publicEnv.VITE_HCAPTCHA_SITE_KEY ?? null;
