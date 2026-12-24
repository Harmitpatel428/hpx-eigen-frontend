import { tokenStorage } from './storage/tokenStorage';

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
}

const FIRM = 'hpx:firm';
export type KnownFirm = Pick<Firm, 'name' | 'color' | 'logoUrl'>;

/** The firm that was used last on this device. Its name and mark lead the sign-in page. */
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

/** Keeps a new session on this device. The app then starts afresh with it, so load a page, do not route to one. */
export function keepSession({ accessToken, refreshToken, sessionId, user, firm }: Opened): void {
  tokenStorage.set({ accessToken, refreshToken, sessionId, userId: user.id });
  // The department someone else worked in on this device must not follow the new person.
  for (const key of ['hpx:active-department', 'activeDepartmentId']) try { localStorage.removeItem(key); } catch { /* no storage */ }
  if (firm) rememberFirm(firm);
}
