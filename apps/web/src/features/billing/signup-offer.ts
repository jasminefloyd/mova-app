export type SignupOffer = 'free' | 'pro' | 'ai_growth' | 'growth-trial';

export function signupOffer(value: string | null, trialEnabled: boolean): SignupOffer {
  if (value === 'pro' || value === 'ai_growth') return value;
  if (value === 'growth-trial' && trialEnabled) return value;
  return 'free';
}

export function signupOfferHref(offer: SignupOffer) {
  return offer === 'free' ? '/signup' : `/signup?offer=${offer}`;
}

const keyFor = (userId: string) => `mova_signup_offer_${userId}`;

export function saveSignupOffer(userId: string, offer: SignupOffer) {
  try { window.sessionStorage.setItem(keyFor(userId), offer); } catch { /* optional signup preference */ }
}

export function takeSignupOffer(userId: string): SignupOffer {
  try {
    const key = keyFor(userId);
    const offer = signupOffer(window.sessionStorage.getItem(key), true);
    window.sessionStorage.removeItem(key);
    return offer;
  } catch { return 'free'; }
}

export function signupOfferDestination(offer: SignupOffer, trialEligible: boolean) {
  if (offer === 'free') return null;
  if (offer === 'growth-trial') return trialEligible ? 'start-trial' : 'settings/plan?plan=ai_growth';
  return `settings/plan?plan=${offer}`;
}
