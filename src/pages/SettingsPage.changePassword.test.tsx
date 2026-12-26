/**
 * Security tab: changing the password now revokes every session server-side, the current
 * one included — so the UI must sign the user out instead of leaving them holding a dead
 * access token and silently 401ing on the next click.
 *
 * Harness mirrors SettingsPage.logoutAll.test.tsx.
 */
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '../auth/context/AuthContext';
import { tokenStorage } from '../auth/storage/tokenStorage';
import { authEventBus, AUTH_EVENTS } from '../auth/events/authEvents';
import { api } from '../services/http';
import { toast } from '../components/notifications/notify';
import { MemoryRouter } from 'react-router-dom';
import { SettingsPage } from './SettingsPage';
import { knownDevices } from '../auth/session';

vi.mock('../services/http', () => ({ API_BASE_URL: '', api: { get: vi.fn(), post: vi.fn() } }));
vi.mock('../components/notifications/notify', () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), loading: vi.fn(), dismiss: vi.fn() },
}));

const post = vi.mocked(api.post);
/** What signing out asks. The server has revoked this session with the password, so it says no. */
const signOut = vi.fn(async (..._: [string, RequestInit]) => new Response(JSON.stringify({ code: 'SESSION_REVOKED' }), { status: 401 }));

async function openSecurity() {
  tokenStorage.set({ accessToken: 'a', refreshToken: 'r', sessionId: 's', userId: 'u' });
  vi.mocked(api.get).mockImplementation(async (url) => ({ data: url === '/api/v1/sessions' ? [] : { id: 'user1' } }) as never);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthProvider>
        <MemoryRouter><SettingsPage /></MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
  await userEvent.click(await screen.findByRole('button', { name: /Security/ }));
}

async function fillAndSubmit(pw = 'NewPassword123!') {
  const boxes = screen.getAllByLabelText(/Password/i);
  await userEvent.type(boxes[0], 'OldPassword123!');
  await userEvent.type(boxes[1], pw);
  await userEvent.type(boxes[2], pw);
  await userEvent.click(screen.getByRole('button', { name: /Change Password/ }));
}

beforeEach(() => { tokenStorage.clear(); vi.clearAllMocks(); vi.stubGlobal('fetch', signOut); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Security tab: changing the password signs you out', () => {
  it('on success it calls change-password then logout, and clears local auth state', async () => {
    const logoutEvent = vi.fn();
    const unsub = authEventBus.subscribe(AUTH_EVENTS.LOGOUT, logoutEvent);
    post.mockResolvedValue({ data: { success: true, sessionsInvalidated: 3 } });

    await openSecurity();
    await fillAndSubmit();

    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/v1/auth/change-password', expect.anything()));
    // logout() is how the teardown + redirect is reused, so its endpoint must be hit too.
    await waitFor(() => expect(signOut).toHaveBeenCalledWith('/api/v1/auth/logout', expect.anything()));
    await waitFor(() => expect(tokenStorage.get()).toBeNull());
    expect(logoutEvent).toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith('Password changed. Please sign in again.');
    // Signing out takes the notices off the screen, so this one must come after it.
    expect(vi.mocked(toast.success).mock.invocationCallOrder[0]).toBeGreaterThan(vi.mocked(toast.dismiss).mock.invocationCallOrder[0]);
    unsub();
  });

  it('keeps this device known through the sign-out, so that the next sign-in needs no code', async () => {
    localStorage.clear();
    post.mockResolvedValue({ data: { success: true, sessionsInvalidated: 1, user: { id: 'u' }, device: 'known-now' } });
    await openSecurity();
    await fillAndSubmit();
    await waitFor(() => expect(tokenStorage.get()).toBeNull());
    expect(knownDevices()).toEqual(['known-now']);
  });

  it('a dead /auth/logout (401) still tears down: the session is over, which is what was asked for', async () => {
    post.mockResolvedValue({ data: { success: true } });

    await openSecurity();
    await fillAndSubmit();

    await waitFor(() => expect(tokenStorage.get()).toBeNull());
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('on failure it does NOT sign the user out', async () => {
    const logoutEvent = vi.fn();
    const unsub = authEventBus.subscribe(AUTH_EVENTS.LOGOUT, logoutEvent);
    post.mockRejectedValue({ response: { status: 401, data: { message: 'Current password is incorrect.' } } });

    await openSecurity();
    await fillAndSubmit();

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Current password is incorrect.'));
    expect(signOut).not.toHaveBeenCalled();
    expect(tokenStorage.get()).not.toBeNull();
    expect(logoutEvent).not.toHaveBeenCalled();
    unsub();
  });
});
