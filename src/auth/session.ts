import { Refused } from '../forms/refused';
import { isStorageDegraded, tokenStorage } from './storage/tokenStorage';

/** The firm as the signed-in pages know it. */
export interface Firm {
  id: string;
  name: string;
  color: string | null;
  logoUrl: string | null;
  casePrefix: string;
  portalUrl: string | null;
  held: boolean;
  pendingName: string | null;
}

/** What the server answers when a session starts. */
export interface Opened {
  accessToken: string;
  refreshToken: string;
  sessionId: string;
  user: { id: string };
  firm?: Firm;
  /** Proof that this person has typed a code on this device. Without it the server sends another one. */
  device?: string;
}

const FIRM = 'hpx:firm';
export type KnownFirm = Pick<Firm, 'name' | 'color' | 'logoUrl'>;

/** The firm that was used last on this device. The sign-in page greets the person with its name. */
export function knownFirm(): KnownFirm | null {
  try {
    const kept = JSON.parse(localStorage.getItem(FIRM) ?? 'null');
    return typeof kept?.name === 'string' ? kept : null;
  } catch { return null; }
}

export function rememberFirm(firm: KnownFirm | null | undefined): void {
  try {
    if (firm) localStorage.setItem(FIRM, JSON.stringify({ name: firm.name, color: firm.color, logoUrl: firm.logoUrl }));
    else localStorage.removeItem(FIRM);
  } catch { /* a browser without storage forgets the firm, nothing else */ }
}

const DEVICES = 'hpx:devices';
const devices = (): Record<string, string> => {
  try { return { ...JSON.parse(localStorage.getItem(DEVICES) ?? 'null') }; } catch { return {}; }
};

/** The proofs of everyone who signs in on this device. Worthless without their passwords, so signing out keeps them. */
export const knownDevices = () => Object.values(devices());

export function rememberDevice(userId: string | undefined, proof: string | undefined): void {
  if (!userId || !proof) return;
  const { [userId]: _, ...others } = devices();
  const newest = [...Object.entries(others), [userId, proof]].slice(-20); // the server reads no more
  try { localStorage.setItem(DEVICES, JSON.stringify(Object.fromEntries(newest))); } catch { /* no storage: a code every time */ }
}

/** Keeps a new session on this device. The app starts afresh with it: load a page, do not route to one. */
export function keepSession({ accessToken, refreshToken, sessionId, user, firm, device }: Opened): void {
  tokenStorage.set({ accessToken, refreshToken, sessionId, userId: user.id });
  if (isStorageDegraded()) throw new Refused('Your browser does not let us keep you signed in. Allow cookies for this page, then sign in again.');
  // The department someone else worked in on this device must not follow the new person.
  for (const key of ['hpx:active-department', 'activeDepartmentId']) try { localStorage.removeItem(key); } catch { /* no storage */ }
  if (firm) rememberFirm(firm);
  rememberDevice(user.id, device);
}

/** Where someone was going when sign-in came in between, and who: "anyone", or the person whose session ended there. */
export interface Wanted { to: string; for: string }

/** That place, if it is this person's and inside the app. Otherwise the Overview. */
export function placeFor(userId: string, state: unknown): string {
  const { to, for: whom } = (state ?? {}) as Partial<Wanted>;
  return typeof to === 'string' && /^\/(?![\s/\\])/.test(to) && (whom === 'anyone' || whom === userId) ? to : '/overview';
}

/** Loads the app with the new session. A browser can keep the page it leaves, password included, and show it again on Back: so it is emptied. */
export const enter = (to = '/overview') => new Promise<never>(() => {
  window.addEventListener('pagehide', () => document.body.replaceChildren());
  window.addEventListener('pageshow', (event) => { if (event.persisted) window.location.reload(); });
  window.location.assign(to);
});
