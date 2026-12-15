export const CLIENT_NAME_MAX = 160;
export const CLIENT_EMAIL_MAX = 320;
export const CLIENT_PHONE_MAX = 40;

export function validateClientContact(emailInput: string, phoneInput: string) {
  const email = emailInput.trim();
  const phone = phoneInput.trim();
  const digits = phone.replace(/\D/g, '');
  const domestic = digits.length === 10 || (digits.length === 11 && digits.startsWith('1'));
  const international = phone.startsWith('+') && /^[2-9]\d{7,14}$/.test(digits);
  return {
    email: Boolean(email && (email.length > CLIENT_EMAIL_MAX || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))),
    phone: Boolean(phone && (phone.length > CLIENT_PHONE_MAX || !/^\+?[\d() .-]+$/.test(phone) ||
      !(domestic || international))),
    contact: !phone && !email,
  };
}
