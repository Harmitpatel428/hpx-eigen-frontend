/** A request that was turned down, in words the person can act on. `fields` belong beside their inputs. */
export class Refused extends Error {
  readonly code: string;
  readonly fields: Record<string, string>;
  readonly until?: string;
  constructor(message: string, { code = '', fields = {}, until }: { code?: string; fields?: Record<string, string>; until?: string } = {}) {
    super(message);
    this.code = code;
    this.fields = fields;
    this.until = Number.isNaN(Date.parse(until ?? '')) ? undefined : until;
  }
}

/** 4:35 pm */
export const clock = (moment: string | Date) => new Date(moment).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, ' ');

/** What went wrong, from a server's reply. No status means that nothing came back. */
export function refusal(status: number | undefined, body: any): Refused {
  const code = typeof body?.code === 'string' ? body.code : '';
  if (!status) return new Refused('No connection. Check your internet, then try again.', { code: 'OFFLINE' });
  if (code === 'CAPTCHA_REQUIRED') return new Refused('We could not check that you are a person. Try again, or switch off your ad blocker for this page.', { code });
  if (status === 429) return new Refused(body?.details?.until ? `Too many tries. Try again at ${clock(body.details.until)}.` : 'Too many tries. Wait a few minutes, then try again.', { code });
  if (status >= 500 && code !== 'LETTER_NOT_SENT') return new Refused('Something went wrong on our side. Nothing you typed is lost. Try again in a moment.', { code });
  return new Refused(body?.message || 'That did not work. Try again.', { code, fields: body?.details?.fields });
}
