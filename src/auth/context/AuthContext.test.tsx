import React from 'react';
import { render, screen, act, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { AuthProvider, useAuth } from './AuthContext';
import { tokenStorage } from '../storage/tokenStorage';
import { authEventBus, AUTH_EVENTS } from '../events/authEvents';
import { api } from '../services/api';

vi.mock('../services/api', () => ({
  api: {
    get: vi.fn(),
    post: vi.fn(),
  },
}));

const TestComponent = () => {
  const { status, user, login, logout, logoutAll } = useAuth();
  return (
    <div>
      <div data-testid="status">{status}</div>
      <div data-testid="user">{user ? user.id : 'none'}</div>
      <button data-testid="login" onClick={() => login('test@test.com', 'pw')}>Login</button>
      <button data-testid="logout" onClick={() => logout()}>Logout</button>
      <button data-testid="logout-all" onClick={() => logoutAll().catch(() => {})}>LogoutAll</button>
    </div>
  );
};

describe('AuthContext', () => {
  beforeEach(() => {
    tokenStorage.clear();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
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

  it('Login updates FSM and sets user', async () => {
    // Mock must mirror the REAL backend envelope for POST /api/auth/login
    // (see hpx-eigen-s1-foundation src/routes/auth.router.ts):
    // { success, data: { accessToken, refreshToken, user, sessionId, ... } }.
    // AuthContext.login() reads res.data?.data?.accessToken (double-unwrap:
    // axios's own `.data` + the backend's `{success,data}` envelope) — this
    // mock was previously single-wrapped, so accessToken always came back
    // undefined and login() threw "No token received" every run. Not a
    // timing/async issue: the mock shape just didn't match the API contract.
    vi.mocked(api.post).mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          accessToken: 'new-a',
          refreshToken: 'new-r',
          sessionId: 'new-s',
          user: { id: 'user2' }
        }
      }
    });

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('UNAUTHENTICATED');
    });

    act(() => {
      screen.getByTestId('login').click();
    });

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('AUTHENTICATED');
    });
    expect(screen.getByTestId('user').textContent).toBe('user2');
    expect(tokenStorage.get()?.accessToken).toBe('new-a');
  });

  it('Logout updates FSM and clears user', async () => {
    tokenStorage.set({ accessToken: 'a', refreshToken: 'r', sessionId: 's', userId: 'u' });
    vi.mocked(api.get).mockResolvedValueOnce({ data: { id: 'user1' } });
    vi.mocked(api.post).mockResolvedValueOnce({}); // logout api call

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

  it('single-device logout is unchanged: logout endpoint, teardown, swallows transport errors', async () => {
    await renderAuthenticated();
    const logoutSpy = vi.fn();
    authEventBus.subscribe(AUTH_EVENTS.LOGOUT, logoutSpy);
    vi.mocked(api.post).mockRejectedValueOnce(new Error('network'));

    act(() => { screen.getByTestId('logout').click(); });

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('UNAUTHENTICATED'));
    expect(api.post).toHaveBeenCalledWith('/api/v1/auth/logout');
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
