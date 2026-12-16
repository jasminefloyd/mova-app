import type { Location } from 'react-router';

type SignupFields = { firstName: string; lastName: string; email: string };

// Keep form values in this page's memory. History state carries only the navigation key.
let draft: (SignupFields & { signupKey: string }) | undefined;

export function readSignupPricingDraft(signupKey: string) {
  return draft?.signupKey === signupKey ? draft : undefined;
}

export function saveSignupPricingDraft(signupKey: string, fields: SignupFields) {
  draft = { ...fields, signupKey };
}

export function clearSignupPricingDraft() {
  draft = undefined;
}

export function scopeSignupPricingDraft({ key, pathname, state }: Location) {
  if (!draft) return;
  const path = pathname.replace(/\/$/, '');
  if (path === '/signup' && key === draft.signupKey) return;
  if (path === '/pricing' && state?.signupPricingKey === draft.signupKey) return;
  clearSignupPricingDraft();
}
