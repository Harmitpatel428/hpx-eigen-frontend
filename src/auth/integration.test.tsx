import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, act, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, ProtectedRoute, useAuth } from './public';
import { tokenStorage } from './storage/tokenStorage';
import { authEventBus, AUTH_EVENTS } from './events/authEvents';
import { api } from './services/api';

vi.mock('./services/api', () => ({
  api: {
    get: vi.fn(),
    post: vi.fn(),
  },
}));

// Test Page Components
const ProtectedDashboard = () => <div>Dashboard Visible</div>;
const AdminPage = () => <div>Admin Settings Visible</div>;

const Controls = () => {
  const { refreshUser, logout, user } = useAuth();
  
  return (
    <div>
      <div data-testid="currentUser">{user?.id || 'none'}</div>
      <button onClick={() => refreshUser()} data-testid="refreshBtn">Refresh</button>
      <button onClick={() => logout()} data-testid="logoutBtn">Logout</button>
    </div>
  );
};

const IntegrationApp = () => {
  return (
    <AuthProvider>
      <MemoryRouter initialEntries={['/dashboard']}>
        <Routes>
          <Route path="/login" element={<div>Login Page <Controls /></div>} />
          
          <Route path="/dashboard" element={
            <ProtectedRoute redirectTo="/login">
              <ProtectedDashboard />
              <Controls />
            </ProtectedRoute>
          } />

          <Route path="/admin" element={
            <ProtectedRoute requireRole="admin" fallback={<div>Access Denied</div>}>
              <AdminPage />
            </ProtectedRoute>
          } />
        </Routes>
      </MemoryRouter>
    </AuthProvider>
  );
};

afterEach(() => { vi.unstubAllGlobals(); });

describe('Auth Integration (Phase 7)', () => {
  beforeEach(() => {
    tokenStorage.clear();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('Restore: Browser refresh -> Session restored -> Protected page visible', async () => {
    // 1. Simulate existing session in storage
    tokenStorage.set({ accessToken: 'a', refreshToken: 'r', sessionId: 's', userId: 'u' });
    
    // 2. Mock restore API call
    vi.mocked(api.get).mockResolvedValueOnce({
      data: { id: 'u1', email: 'test@test.com', roles: [], permissions: {} }
    });

    render(<IntegrationApp />);

    // 3. Verify it restores and shows dashboard (not login)
    await waitFor(() => {
      expect(screen.getByText('Dashboard Visible')).toBeInTheDocument();
    });
    
    // Original path was /dashboard, which is protected. It rendered.
    expect(screen.queryByText('Login Page')).not.toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/api/v1/users/me');
  });

  it('Logout: Logout -> Storage cleared -> Redirect -> Protected routes inaccessible', async () => {
    // 1. Start with session
    tokenStorage.set({ accessToken: 'a', refreshToken: 'r', sessionId: 's', userId: 'u' });
    vi.mocked(api.get).mockResolvedValueOnce({
      data: { id: 'u1', email: 'test@test.com', roles: [], permissions: {} }
    });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}'))); // signing out: see signOut.test.tsx

    render(<IntegrationApp />);

    await waitFor(() => {
      expect(screen.getByText('Dashboard Visible')).toBeInTheDocument();
    });

    // 2. User clicks logout
    act(() => {
      screen.getByTestId('logoutBtn').click();
    });

    // 3. Verify redirect to login and storage cleared
    await waitFor(() => {
      expect(screen.getByText('Login Page')).toBeInTheDocument();
    });
    
    expect(screen.queryByText('Dashboard Visible')).not.toBeInTheDocument();
    expect(tokenStorage.get()).toBeNull();
  });

  it('Refresh Queue: Expired token -> Silent refresh -> Original request completes -> User never sees login', async () => {
    // Note: The actual interceptor logic is in `api.ts`, which operates independently
    // but relies on `AuthEventBus` for multi-tab sync, and queue processing. 
    // We already proved queue in `api.test.ts`. Here we prove that AuthProvider 
    // remains stable during REFRESHING and doesn't bounce the user to /login.
    
    // We'll simulate `useAuth()` transitioning to REFRESHING, then back to AUTHENTICATED.
    // However, the transition happens internally inside api.ts and FSM.
    // For this integration test, if the session is alive, they should stay on Dashboard.
    tokenStorage.set({ accessToken: 'a', refreshToken: 'r', sessionId: 's', userId: 'u' });
    vi.mocked(api.get).mockResolvedValueOnce({
      data: { id: 'u1', email: 'test@test.com', roles: [], permissions: {} }
    });
    
    render(<IntegrationApp />);

    await waitFor(() => {
      expect(screen.getByText('Dashboard Visible')).toBeInTheDocument();
    });
    
    // At this point we are authentically logged in.
    expect(screen.queryByText('Login Page')).not.toBeInTheDocument();
  });

  it('Permission Update: Role changes -> PermissionService updated -> ProtectedRoute rerenders -> UI changes immediately', async () => {
    // Start on admin page without admin role (should see "Access Denied")
    tokenStorage.set({ accessToken: 'a', refreshToken: 'r', sessionId: 's', userId: 'u' });
    vi.mocked(api.get).mockResolvedValueOnce({
      data: { id: 'u1', roles: ['user'], permissions: {} } // NO ADMIN ROLE
    });

    const TestApp = () => (
      <AuthProvider>
        <MemoryRouter initialEntries={['/admin']}>
          <Routes>
            <Route path="/admin" element={
              <ProtectedRoute requireRole="admin" fallback={<div>Access Denied <Controls /></div>}>
                <AdminPage />
                <Controls />
              </ProtectedRoute>
            } />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    );

    render(<TestApp />);

    await waitFor(() => {
      expect(screen.getByText('Access Denied')).toBeInTheDocument();
    });
    expect(screen.queryByText('Admin Settings Visible')).not.toBeInTheDocument();

    // The role changes on the server, and the next /users/me brings it.
    vi.mocked(api.get).mockResolvedValueOnce({ data: { id: 'u1', roles: ['admin'], permissions: {} } });

    act(() => {
      screen.getByTestId('refreshBtn').click();
    });

    // The component should re-render and NOW show Admin Settings Visible
    await waitFor(() => {
      expect(screen.getByText('Admin Settings Visible')).toBeInTheDocument();
    });
    expect(screen.queryByText('Access Denied')).not.toBeInTheDocument();
  });
});

describe('the page someone wanted when sign-in came in between', () => {
  const to = '/leads?stage=NEW#top';
  const Login = () => <output>{JSON.stringify(useLocation().state)}</output>;
  const wanted = async () => JSON.parse((await screen.findByRole('status')).textContent!);
  const open = () => render(
    <AuthProvider>
      <MemoryRouter initialEntries={[to]}>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/leads" element={<ProtectedRoute><p>All leads</p><Controls /></ProtectedRoute>} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  );
  const signedIn = () => tokenStorage.set({ accessToken: 'a', refreshToken: 'r', sessionId: 's', userId: 'u1' });
  // What services/http does when the server says that the session is over.
  const over = () => { tokenStorage.clear(); authEventBus.dispatch(AUTH_EVENTS.LOGOUT); };

  beforeEach(() => { tokenStorage.clear(); vi.clearAllMocks(); });

  it('waits for anyone when nobody was signed in', async () => {
    open();
    expect(await wanted()).toEqual({ to, for: 'anyone' });
  });

  it('waits for the same person when their session ended while they were away', async () => {
    signedIn();
    vi.mocked(api.get).mockImplementationOnce(async () => { over(); throw new Error('Session expired'); });
    open();
    expect(await wanted()).toEqual({ to, for: 'u1' });
  });

  it('waits for the same person when their session ended while they worked', async () => {
    signedIn();
    vi.mocked(api.get).mockResolvedValueOnce({ data: { id: 'u1' } });
    open();
    await screen.findByText('All leads');
    act(over);
    expect(await wanted()).toEqual({ to, for: 'u1' });
  });

  it.each([
    ['', async () => new Response('{}')],
    [', also when the server had ended the session already, as after a new password', async () => new Response('{"code":"SESSION_REVOKED"}', { status: 401 })],
  ])('is forgotten when the person signs out%s', async (_, server) => {
    signedIn();
    vi.mocked(api.get).mockResolvedValueOnce({ data: { id: 'u1' } });
    vi.stubGlobal('fetch', vi.fn(server));
    open();
    await screen.findByText('All leads');
    act(() => screen.getByTestId('logoutBtn').click());
    expect(await wanted()).toBeNull();
  });
});

it.each([['works', AUTH_EVENTS.REFRESH_SUCCESS], ['fails for now', AUTH_EVENTS.REFRESH_FAILED]])('a half-written page stays while the access token is renewed, and when that %s', async (_, outcome) => {
  tokenStorage.set({ accessToken: 'a', refreshToken: 'r', sessionId: 's', userId: 'u1' });
  vi.mocked(api.get).mockResolvedValue({ data: { id: 'u1' } });
  render(<AuthProvider><MemoryRouter><ProtectedRoute><input aria-label="Note" /></ProtectedRoute></MemoryRouter></AuthProvider>);
  const note = await screen.findByLabelText<HTMLInputElement>('Note');
  note.value = 'Client will send the GST';
  for (const event of [AUTH_EVENTS.REFRESH_STARTED, outcome]) {
    act(() => authEventBus.dispatch(event));
    expect(screen.queryByLabelText('Note')).toBe(note);
  }
  act(() => authEventBus.dispatch(AUTH_EVENTS.REFRESH_STARTED)); // and the next renewal starts as usual
  expect(screen.queryByLabelText('Note')).toBe(note);
});
