/** Rules for Mona Lisa accounts, shared by the server and the sign-in screens. */

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 20;
const USERNAME_RE = /^[A-Za-z0-9_.-]+$/;

/** Problem with a username, or null if it's fine. Usernames ignore case when matched. */
export function usernameProblem(raw: string): string | null {
  const name = raw.trim();
  if (name.length < USERNAME_MIN) return `Usernames are at least ${USERNAME_MIN} characters.`;
  if (name.length > USERNAME_MAX) return `Usernames are at most ${USERNAME_MAX} characters.`;
  if (!USERNAME_RE.test(name)) return 'Use letters, numbers, dots, dashes or underscores.';
  return null;
}

export function usernameKey(raw: string): string {
  return raw.trim().toLowerCase();
}

export const ACCOUNT_PIN_MIN = 4;
export const ACCOUNT_PIN_MAX = 8;

export function accountPinProblem(pin: string): string | null {
  if (!/^\d+$/.test(pin)) return 'Your PIN is numbers only.';
  if (pin.length < ACCOUNT_PIN_MIN || pin.length > ACCOUNT_PIN_MAX) {
    return `Your PIN is ${ACCOUNT_PIN_MIN} to ${ACCOUNT_PIN_MAX} digits.`;
  }
  return null;
}

/** US numbers as 10 digits (any punctuation), or any number in international form (+…), as E.164. */
export function normalizePhone(raw: string): string | null {
  const trimmed = raw.trim();
  const digits = trimmed.replace(/\D/g, '');
  if (trimmed.startsWith('+')) return digits.length >= 8 && digits.length <= 15 && digits[0] !== '0' ? `+${digits}` : null;
  if (digits.length === 10 && /^[2-9]/.test(digits)) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith('1') && /^[2-9]/.test(digits.slice(1))) return `+${digits}`;
  return null;
}

export const PHONE_HINT = 'A 10-digit US number, or an international number starting with +.';

/** "•••-•••-1234": enough to recognize your own number. */
export function maskPhone(phone: string): string {
  return `•••-•••-${phone.slice(-4)}`;
}

/** "(555) 123-4567" for US numbers, otherwise as stored. */
export function formatPhone(phone: string): string {
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(phone);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : phone;
}

export const ACCOUNT_TEAM_MESSAGE = 'This team signs in with its owner’s Mona Lisa account. Use your username and PIN.';
