/**
 * A Case ID is the firm's letters, then 8 characters: V4UB-7K3M-92QD. Only the 8 characters name the
 * file, so an ID with letters the firm used before still opens it.
 */
const CASE_ID = /^[A-Z0-9]{2,6}-[A-Z0-9]{4}-[A-Z0-9]{4}$/;

export const isValidCaseId = (value: string): boolean => CASE_ID.test(value.toUpperCase());

/** What a box shows while someone types. The dashes come by themselves after letters it knows; others stay as typed. */
export function normaliseCaseIdInput(raw: string, letters = 'HPX'): string {
  const typed = raw.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 16);
  const all = typed.replace(/-/g, '');
  const known = [letters, 'HPX'].find((l) => all.startsWith(l) && all.length > l.length);
  if (!known) return typed;
  const code = all.slice(known.length);
  return [known, code.slice(0, 4), code.slice(4, 8)].filter(Boolean).join('-');
}

/** Format for display — adds monospace CSS hint via data attribute (applied by UI). */
export function formatCaseId(caseId: string): string {
  return caseId.toUpperCase();
}

/** Mask middle segment for privacy display: HPX-••••-9QXZ */
export function maskCaseId(caseId: string): string {
  if (!isValidCaseId(caseId)) return caseId;
  const parts = caseId.split('-');
  return `${parts[0]}-••••-${parts[2]}`;
}

/** Extract last 4 of a phone string (digits only). */
export function phoneLast4(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return digits.slice(-4);
}

/** Constant-time comparison to prevent timing attacks on auth checks. */
export function safeCompare(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return result === 0;
}

export const caseIdSample = (letters = 'HPX') => `${letters}-XXXX-XXXX`;
export const CASE_ID_PLACEHOLDER = caseIdSample();
export const CASE_ID_FORMAT_HINT = 'Format: HPX-XXXX-XXXX (letters and numbers only)';
