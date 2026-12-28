import React from 'react';
import { render, screen, act, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { AuthProvider, useAuth } from './AuthContext';
import { tokenStorage } from '../storage/tokenStorage';
import { authEventBus, AUTH_EVENTS } from '../events/authEvents';
import { api } from '../services/api';
import { knownFirm } from '../session';
import { NetworkError, RateLimitError, ServerError } from '../errors';

vi.mock('../services/api', () => ({
  api: {
    get: vi.fn(),
    post: vi.fn(),
  },
}));

const TestComponent = () => {
  const { status, user, logout, logoutAll, restore } = useAuth();
  return (
    <div>
      <div data-testid="status">{status}</div>
      <div data-testid="user">{user ? user.id : 'none'}</div>
      <button data-testid="restore" onClick={restore}>Restore</button>
      <button data-testid="logout" onClick={() => logout()}>Logout</button>
      <button data-testid="logout-all" onClick={() => logoutAll().catch(() => {})}>LogoutAll</button>
    </div>
  );
};

describe('AuthContext', () => {
  beforeEach(() => {
    tokenStorage.clear();
    vi.clearAllMocks();
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}'))); // signing out: see signOut.test.tsx
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('App startup restores session successfully', async () => {
    tokenStorage.set({ accessToken: 'a', refreshToken: 'r', sessionId: 's', userId: 'u' });
    vi.mocked(api.get).mockResolvedValueOnce({ data: { id: 'user1' } });

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    // Initial state -> then RESTORING -> then AUTHENTICATED
    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('AUTHENTICATED');
    });
    expect(screen.getByTestId('user').textContent).toBe('user1');
    expect(api.get).toHaveBeenCalledWith('/api/v1/users/me');
  });

  it('App startup with corrupt storage logs out', async () => {
    tokenStorage.set({ accessToken: 'a', refreshToken: 'r', sessionId: 's', userId: 'u' });
    vi.mocked(api.get).mockRejectedValueOnce(new Error('Network or 401'));

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('UNAUTHENTICATED');
    });
    expect(screen.getByTestId('user').textContent).toBe('none');
  });

  it.each([['no connection', new NetworkError()], ['a server that cannot answer now', new ServerError(undefined, '503')], ['too many requests', new RateLimitError()]])('startup with %s keeps the person signed in, and tries again when asked or when the connection is back', async (_, error) => {
    tokenStorage.set({ accessToken: 'a', refreshToken: 'r', sessionId: 's', userId: 'u' });
    vi.mocked(api.get).mockRejectedValueOnce(error).mockRejectedValueOnce(error).mockResolvedValueOnce({ data: { id: 'user1' } });
    render(<AuthProvider><TestComponent /></AuthProvider>);
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('RESTORE_ERROR'));
    expect(tokenStorage.get()?.sessionId).toBe('s');
    await act(async () => screen.getByTestId('restore').click());
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('RESTORE_ERROR'));
    act(() => { window.dispatchEvent(new Event('online')); });
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('AUTHENTICATED'));
    act(() => { window.dispatchEvent(new Event('online')); });
    expect(api.get).toHaveBeenCalledTimes(3); // nothing to bring back any more
  });

  it('remembers the firm, so that its name leads the sign-in page', async () => {
    tokenStorage.set({ accessToken: 'a', refreshToken: 'r', sessionId: 's', userId: 'u' });
    vi.mocked(api.get).mockResolvedValueOnce({ data: { data: { id: 'user1', firm: { id: 'f', name: 'V4UB Solutions', color: '#7F1D3A', logoUrl: null, portalUrl: '/p/v4ub' } } } });
    render(<AuthProvider><TestComponent /></AuthProvider>);
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('AUTHENTICATED'));
    expect(knownFirm()).toEqual({ name: 'V4UB Solutions', color: '#7F1D3A', logoUrl: null });
  });

  it.each(['/login', '/signup', '/welcome', '/verify-email', '/accept-invite', '/forgot-password', '/reset-password', '/mandate/upload'])('never picks up an old session on %s, where a new one may be starting', async (path) => {
    tokenStorage.set({ accessToken: 'a', refreshToken: 'r', sessionId: 's', userId: 'u' });
    window.history.pushState({}, '', path);
    try {
      render(<AuthProvider><TestComponent /></AuthProvider>);
      await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('UNAUTHENTICATED'));
      expect(api.get).not.toHaveBeenCalled();
    } finally { window.history.pushState({}, '', '/'); }
  });

  it('Logout updates FSM and clears user', async () => {
    tokenStorage.set({ accessToken: 'a', refreshToken: 'r', sessionId: 's', userId: 'u' });
    vi.mocked(api.get).mockResolvedValueOnce({ data: { id: 'user1' } });

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('AUTHENTICATED');
    });

    act(() => {
      screen.getByTestId('logout').click();
    });

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('UNAUTHENTICATED');
    });
    expect(screen.getByTestId('user').textContent).toBe('none');
    expect(tokenStorage.get()).toBeNull();
  });

  async function renderAuthenticated() {
    tokenStorage.set({ accessToken: 'a', refreshToken: 'r', sessionId: 's', userId: 'u' });
    vi.mocked(api.get).mockResolvedValueOnce({ data: { id: 'user1' } });
    render(<AuthProvider><TestComponent /></AuthProvider>);
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('AUTHENTICATED'));
  }

  it('logoutAll success: POSTs logout-all, clears state, dispatches LOGOUT, goes UNAUTHENTICATED', async () => {
    await renderAuthenticated();
    localStorage.setItem('hpx:active-department', 'd1');
    const logoutSpy = vi.fn();
    authEventBus.subscribe(AUTH_EVENTS.LOGOUT, logoutSpy);
    vi.mocked(api.post).mockResolvedValueOnce({ data: { success: true, count: 2 } });

    act(() => { screen.getByTestId('logout-all').click(); });

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('UNAUTHENTICATED'));
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.post).toHaveBeenCalledWith('/api/v1/auth/logout-all');
    expect(tokenStorage.get()).toBeNull();
    expect(localStorage.getItem('hpx:active-department')).toBeNull();
    expect(logoutSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('user').textContent).toBe('none');
  });

  it('logoutAll failure: rethrows, keeps tokens, no LOGOUT event, still authenticated', async () => {
    let captured: any;
    const Probe = () => {
      const { logoutAll } = useAuth();
      return <button data-testid="probe" onClick={() => logoutAll().catch(e => { captured = e; })}>x</button>;
    };
    tokenStorage.set({ accessToken: 'a', refreshToken: 'r', sessionId: 's', userId: 'u' });
    vi.mocked(api.get).mockResolvedValueOnce({ data: { id: 'user1' } });
    render(<AuthProvider><TestComponent /><Probe /></AuthProvider>);
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('AUTHENTICATED'));
    const logoutSpy = vi.fn();
    authEventBus.subscribe(AUTH_EVENTS.LOGOUT, logoutSpy);
    const boom = new Error('server down');
    vi.mocked(api.post).mockRejectedValueOnce(boom);

    await act(async () => { screen.getByTestId('probe').click(); });

    expect(captured).toBe(boom);
    expect(tokenStorage.get()?.accessToken).toBe('a');
    expect(logoutSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('status').textContent).toBe('AUTHENTICATED');
    expect(screen.getByTestId('user').textContent).toBe('user1');
  });

  it('single-device logout: one LOGOUT event, and only this session, even when the server cannot be reached', async () => {
    await renderAuthenticated();
    const logoutSpy = vi.fn();
    authEventBus.subscribe(AUTH_EVENTS.LOGOUT, logoutSpy);
    vi.mocked(fetch).mockRejectedValue(new TypeError('network'));

    act(() => { screen.getByTestId('logout').click(); });

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('UNAUTHENTICATED'));
    expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/api\/v1\/auth\/logout$/), expect.anything());
    expect(tokenStorage.get()).toBeNull();
    expect(logoutSpy).toHaveBeenCalledTimes(1);
  });

  it('Storage event triggers logout (Cross-tab sync)', async () => {
    tokenStorage.set({ accessToken: 'a', refreshToken: 'r', sessionId: 's', userId: 'u' });
    vi.mocked(api.get).mockResolvedValueOnce({ data: { id: 'user1' } });

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('AUTHENTICATED');
    });

    // Simulate cross-tab logout (key is removed)
    act(() => {
      const event = new StorageEvent('storage', {
        key: 'auth:tokens',
        newValue: null,
      });
      window.dispatchEvent(event);
    });

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('UNAUTHENTICATED');
    });
  });

  it('Duplicate storage events debounced', async () => {
    tokenStorage.set({ accessToken: 'a', refreshToken: 'r', sessionId: 's', userId: 'u' });
    vi.mocked(api.get).mockResolvedValueOnce({ data: { id: 'user1' } });

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('AUTHENTICATED');
    });

    const logoutSpy = vi.fn();
    authEventBus.subscribe(AUTH_EVENTS.LOGOUT, logoutSpy);

    act(() => {
      const event = new StorageEvent('storage', {
        key: 'auth:tokens',
        newValue: null,
      });
      // Dispatch 3 times in quick succession
      window.dispatchEvent(event);
      window.dispatchEvent(event);
      window.dispatchEvent(event);
    });

    await waitFor(() => {
      expect(logoutSpy).toHaveBeenCalledTimes(1);
    });
  });

  it('Context value remains referentially stable', async () => {
    let renders = 0;
    
    const RenderCounter = () => {
      const auth = useAuth();
      renders++;
      return <div data-testid="renders">{renders}</div>;
    };

    render(
      <AuthProvider>
        <RenderCounter />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(renders).toBeGreaterThan(0);
    });
    
    const countAfterMount = renders;
    
    // Dispatch an unrelated storage event
    act(() => {
      const event = new StorageEvent('storage', {
        key: 'some-other-key',
        newValue: 'xyz',
      });
      window.dispatchEvent(event);
    });
    
    // Renders should not increase from unrelated events because state did not change
    expect(renders).toBe(countAfterMount);
  });
});
