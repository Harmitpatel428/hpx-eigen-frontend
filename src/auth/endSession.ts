import { toast } from '../components/notifications/notify';
import { API_BASE_URL } from '../services/http';
import type { AuthTokens } from './contracts/TokenStorage';

/** Not through `api`: that one renews and clears the tokens of whoever is signed in by now. `keepalive` sends it even when the page is closed at once. */
const post = (path: string, init: RequestInit) =>
  fetch(`${API_BASE_URL}/api/v1/auth/${path}`, { method: 'POST', keepalive: true, signal: AbortSignal.timeout(15_000), ...init });
const later = ({ status }: Response) => status === 429 || status >= 500;

/** Whether the server says that this session is over, now or already before. */
async function ended(accessToken: string, refreshToken?: string): Promise<boolean> {
  try {
    const answer = await post('logout', { headers: { Authorization: `Bearer ${accessToken}` } });
    if (answer.ok || later(answer)) return answer.ok;
    if (!refreshToken || (await answer.json()).code !== 'AUTHENTICATION_FAILED') return true;
    // The access token has run out, the session has not.
    const renewed = await post('refresh', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken }) });
    return renewed.ok ? await ended((await renewed.json()).accessToken) : !later(renewed);
  } catch { return false; } // no answer
}

/** Until the next try. Sooner when the connection is back, and when the page is left: that try is the last. */
const wait = (ms: number) => new Promise<void>((resolve) => {
  const sooner = ['online', 'pagehide'];
  const go = () => { clearTimeout(timer); sooner.forEach((event) => window.removeEventListener(event, go)); resolve(); };
  const timer = setTimeout(go, ms);
  sooner.forEach((event) => window.addEventListener(event, go));
});

/** A notice drawn in the middle of a page change holds it up: on a slow phone the sign-in form came half a second later. */
const pageStands = () => new Promise<void>((resolve) => {
  if ('requestIdleCallback' in window) window.requestIdleCallback(() => resolve(), { timeout: 1_000 }); else setTimeout(resolve);
});

/**
 * Ends a session on the server after this device has forgotten it, and says how that goes. The tokens live on in here only:
 * kept in the browser for a later try, they would open the account to whoever uses it next.
 */
export async function endSession({ accessToken, refreshToken }: AuthTokens): Promise<void> {
  const id = 'sign-out', ask = () => ended(accessToken, refreshToken), first = ask();
  await pageStands();
  toast.loading('Signing out…', { id });
  for (let tries = 0; !(await (tries ? ask() : first)); tries++) {
    if (!tries) toast.warning('The server has not confirmed it yet. We keep trying while this page is open.', { id, title: 'Signed out on this device', duration: Infinity });
    await wait(Math.min(60_000, 2_000 * 2 ** tries));
  }
  toast.success('Signed out', { id });
}
