/** Signing out: this device forgets the person at once, and "Signed out" is only said once the server has ended the session. */
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { tokenStorage } from './storage/tokenStorage';
import { authEventBus, AUTH_EVENTS } from './events/authEvents';
import { AppToaster } from '../components/notifications/AppToaster';
import { toast } from '../components/notifications/notify';
import { api } from '../services/http';

const session = { accessToken: 'a', refreshToken: 'r', sessionId: 's', userId: 'u' };
const server = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const says = (status: number, code = '') => new Response(JSON.stringify({ code }), { status });
const asked = () => server.mock.calls.map(([url, { headers }]) => `${url.split('/').pop()} ${new Headers(headers).get('Authorization') ?? ''}`.trim());

function Person() {
  const { status, user, permissions, logout, refreshUser } = useAuth();
  return (
    <>
      <p data-testid="who">{status === 'AUTHENTICATED' ? user?.name : 'nobody'}{permissions.can('lead:view') ? ', may see leads' : ''}</p>
      <button onClick={() => void logout()}>Sign out</button>
      <button onClick={() => void refreshUser()}>Refresh</button>
    </>
  );
}
const who = () => screen.getByTestId('who').textContent;
const press = (name: string) => act(async () => { screen.getByText(name).click(); });
const me = { data: { data: { id: 'u', name: 'Asha', permissions: { 'lead:view': true }, roles: [] } } };

async function signedIn() {
  tokenStorage.set(session);
  vi.spyOn(api, 'get').mockResolvedValue(me);
  render(<><AppToaster /><AuthProvider><Person /></AuthProvider></>);
  await waitFor(() => expect(who()).toBe('Asha, may see leads'));
}

beforeEach(() => { tokenStorage.clear(); server.mockReset(); vi.stubGlobal('fetch', server); });
afterEach(() => { cleanup(); toast.dismiss(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('forgets the person at once and says "Signed out" when the server has ended the session, not before', async () => {
  let answer!: (response: Response) => void;
  server.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
  await signedIn();
  act(() => { screen.getByText('Sign out').click(); });
  expect(who()).toBe('nobody');
  expect(tokenStorage.get()).toBeNull();
  expect(asked()).toEqual(['logout Bearer a']);
  expect(server.mock.calls[0][1]).toMatchObject({ method: 'POST', keepalive: true }); // sent even when the page is closed at once
  expect(await screen.findByText('Signing out…')).toBeInTheDocument();
  expect(screen.queryByText('Signed out')).toBeNull();
  await act(async () => answer(says(200)));
  expect(await screen.findByText('Signed out')).toBeInTheDocument();
  expect(screen.queryByText('Signing out…')).toBeNull();
});

it.each([['no answer', () => Promise.reject(new TypeError('offline'))], ['a broken server', async () => says(503)], ['too many requests', async () => says(429)]])('%s: says that it is not confirmed, and asks again until it is', async (_, failure) => {
  server.mockImplementation(failure);
  await signedIn();
  await press('Sign out');
  expect(await screen.findByText(/has not confirmed it yet/)).toBeInTheDocument();
  expect(who()).toBe('nobody');
  expect(screen.queryByText('Signed out')).toBeNull();
  server.mockImplementation(async () => says(200));
  await act(async () => { window.dispatchEvent(new Event('online')); }); // the connection is back: no need to wait for the next try
  expect(await screen.findByText('Signed out')).toBeInTheDocument();
  expect(screen.queryByText(/has not confirmed it yet/)).toBeNull();
  expect(asked()).toEqual(['logout Bearer a', 'logout Bearer a']);
});

it('asks once more when the page is left, as the next sign-in does', async () => {
  server.mockRejectedValue(new TypeError('offline'));
  await signedIn();
  await press('Sign out');
  await screen.findByText(/has not confirmed it yet/);
  expect(server).toHaveBeenCalledTimes(1);
  await act(async () => { window.dispatchEvent(new Event('pagehide')); });
  expect(server).toHaveBeenCalledTimes(2);
});

it('tries again by itself, less and less often, and stops when it is done', async () => {
  await signedIn();
  vi.useFakeTimers();
  try {
    server.mockImplementation(async () => says(500));
    await press('Sign out');
    const after = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); return server.mock.calls.length; };
    expect(await after(1_999)).toBe(1);
    expect(await after(1)).toBe(2);
    expect(await after(3_999)).toBe(2);
    expect(await after(1)).toBe(3);
    const hour = await after(3_600_000);
    expect(hour).toBeGreaterThan(50);
    expect(hour).toBeLessThan(70); // about once a minute
    server.mockImplementation(async () => says(200));
    const last = await after(60_000);
    expect(await after(600_000)).toBe(last);
  } finally { vi.useRealTimers(); }
});

it.each([[401, 'SESSION_REVOKED'], [401, 'SESSION_EXPIRED'], [403, 'FIRM_CLOSED'], [404, 'RESOURCE_NOT_FOUND']])('a session that was over already is signed out: %i %s', async (status, code) => {
  server.mockResolvedValue(says(status, code));
  await signedIn();
  await press('Sign out');
  expect(await screen.findByText('Signed out')).toBeInTheDocument();
  expect(server).toHaveBeenCalledTimes(1);
});

it('ends the session as well when only the access token has run out', async () => {
  server.mockImplementation(async (url, { headers }) => (url.endsWith('refresh') ? new Response(JSON.stringify({ accessToken: 'b' }))
    : new Headers(headers).get('Authorization') === 'Bearer b' ? says(200) : says(401, 'AUTHENTICATION_FAILED')));
  await signedIn();
  await press('Sign out');
  expect(await screen.findByText('Signed out')).toBeInTheDocument();
  expect(asked()).toEqual(['logout Bearer a', 'refresh', 'logout Bearer b']);
  expect(JSON.parse(server.mock.calls[1][1].body as string)).toEqual({ refreshToken: 'r' });
  expect(tokenStorage.get()).toBeNull();
});

it.each([['refused', 401, 'Signed out'], ['broken', 503, /has not confirmed it yet/]])('a renewal that is %s decides what is said', async (_, status, words) => {
  server.mockImplementation(async (url) => (url.endsWith('refresh') ? says(status) : says(401, 'AUTHENTICATION_FAILED')));
  await signedIn();
  await press('Sign out');
  expect(await screen.findByText(words)).toBeInTheDocument();
});

it('asks once, however often the button is pressed', async () => {
  server.mockResolvedValue(says(200));
  await signedIn();
  const button = screen.getByText('Sign out');
  await act(async () => { button.click(); button.click(); });
  await press('Sign out');
  expect(server).toHaveBeenCalledTimes(1);
});

it('an answer that is late brings nobody back: while the page was opening', async () => {
  let answer!: (response: unknown) => void;
  tokenStorage.set(session);
  vi.spyOn(api, 'get').mockReturnValue(new Promise((resolve) => { answer = resolve; }) as never);
  render(<AuthProvider><Person /></AuthProvider>);
  act(() => { tokenStorage.clear(); authEventBus.dispatch(AUTH_EVENTS.LOGOUT); }); // signed out in another tab
  await act(async () => answer(me));
  expect(who()).toBe('nobody');
});

it('an answer that is late brings nobody back: from the regular check of the permissions', async () => {
  let answer!: (response: unknown) => void;
  server.mockResolvedValue(says(200));
  await signedIn();
  vi.mocked(api.get).mockReturnValue(new Promise((resolve) => { answer = resolve; }) as never);
  await press('Refresh');
  await press('Sign out');
  await act(async () => answer(me));
  expect(who()).toBe('nobody');
});

it('takes notices about clients off the screen, in every tab', async () => {
  await signedIn();
  act(() => { toast.error('The follow-up with Ramesh Patel was not saved.', { duration: Infinity }); });
  expect(await screen.findByText(/Ramesh Patel/)).toBeInTheDocument();
  act(() => { tokenStorage.clear(); authEventBus.dispatch(AUTH_EVENTS.LOGOUT); });
  await waitFor(() => expect(screen.queryByText(/Ramesh Patel/)).toBeNull());
});

it.each([['someone else signs in there', { ...session, sessionId: 'hers', userId: 'other' }, 'nobody'], ['their own token is renewed there', { ...session, accessToken: 'b' }, 'Asha, may see leads']])('another tab: %s', async (_, next, then) => {
  await signedIn();
  const [oldValue, newValue] = [session, next].map((tokens) => JSON.stringify(tokens));
  tokenStorage.set(next);
  act(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'auth:tokens', oldValue, newValue })); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 100)); });
  expect(who()?.split(', may')[0]).toBe(then.split(', may')[0]);
  expect(tokenStorage.get()).toEqual(next);
});

it.each([['after signing out', null, true], ['after someone else signed in', { ...session, sessionId: 'other' }, true], ['in the same session', session, false]])('a page the browser kept for the Back button, %s', async (_, then, empties) => {
  await signedIn();
  const reload = vi.fn(), page = (name: string) => window.dispatchEvent(Object.assign(new Event(name), { persisted: true }));
  vi.stubGlobal('location', { reload });
  page('pagehide');
  if (then) tokenStorage.set(then); else tokenStorage.clear();
  page('pageshow');
  expect(reload).toHaveBeenCalledTimes(empties ? 1 : 0);
  expect(document.body.childElementCount > 0).toBe(!empties);
});
