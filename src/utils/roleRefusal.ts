/** The API's own wording for these two refusals is generic ("You don't have permission."), so name the rule. */
export const ONLY_YOURS = { AUTHORIZATION_ERROR: 'You can only give out permissions you have yourself.' };
export const KEEP_ADMIN = { BUSINESS_RULE_VIOLATION: 'Your organization must keep at least one active Organization Admin.' };

/** Toast text for a refused role change: our wording for a known code, else the API's message, else the fallback. */
export function roleRefusal(err: unknown, fallback: string, byCode: Record<string, string> = {}): string {
  const data = (err as { response?: { data?: { code?: string; message?: string } } } | null)?.response?.data;
  return byCode[data?.code ?? ''] ?? (data?.message || fallback);
}
