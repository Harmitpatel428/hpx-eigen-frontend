/**
 * The same rule as src/domain/password-policy.ts of the backend, which decides. Said here first, so
 * nobody waits for a request to learn that a password is too short.
 */
export const PASSWORD_RULE = '12 characters or more, with a capital letter, a small letter, a number and a symbol.';

export function passwordProblem(password: string, about: { email?: string; name?: string } = {}): string | null {
  if (password.length < 12) return 'Use at least 12 characters.';
  if (new TextEncoder().encode(password).length > 72) return 'Use 72 characters or fewer.';
  if (!/[a-z]/.test(password)) return 'Add a small letter.';
  if (!/[A-Z]/.test(password)) return 'Add a capital letter.';
  if (!/[0-9]/.test(password)) return 'Add a number.';
  if (!/[^A-Za-z0-9]/.test(password)) return 'Add a symbol, such as - or !.';
  const own = [about.email, about.email?.split('@')[0], ...(about.name ?? '').split(' ')].map((part) => part?.trim().toLowerCase() ?? '');
  return own.some((part) => part.length >= 3 && password.toLowerCase().includes(part)) ? 'Leave out your name or email.' : null;
}
