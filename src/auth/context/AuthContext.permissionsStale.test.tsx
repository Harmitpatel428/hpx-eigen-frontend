import { render, screen, waitFor, act } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { AuthProvider, useAuth } from './AuthContext';
import { tokenStorage } from '../storage/tokenStorage';
import { api } from '../services/api';

vi.mock('../services/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));

/** The UI never keeps permissions it was not just given: a stale signal refetches /users/me (throttled). */
const Probe = () => {
  const { status, permissions } = useAuth();
  return <div><div data-testid="status">{status}</div><div data-testid="can">{String(permissions.can('doc:view'))}</div></div>;
};

describe('AuthContext: permissions-stale refetch', () => {
  beforeEach(() => { tokenStorage.clear(); vi.clearAllMocks(); });

  it('refetches /users/me on the stale event, picks up the new permissions, and throttles a burst', async () => {
    tokenStorage.set({ accessToken: 'a', refreshToken: 'r', sessionId: 's', userId: 'u' });
    vi.mocked(api.get)
      .mockResolvedValueOnce({ data: { id: 'u', permissions: {} } })                       // boot restore
      .mockResolvedValue({ data: { id: 'u', permissions: { 'doc:view': 'OWN' } } });       // after the role change
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('AUTHENTICATED'));
    expect(screen.getByTestId('can').textContent).toBe('false');

    await act(async () => { window.dispatchEvent(new Event('hpx:permissions-stale')); });
    await waitFor(() => expect(screen.getByTestId('can').textContent).toBe('true'));
    const calls = vi.mocked(api.get).mock.calls.length;

    await act(async () => { window.dispatchEvent(new Event('hpx:permissions-stale')); });
    expect(vi.mocked(api.get).mock.calls.length).toBe(calls); // burst within the throttle window: no refetch
  });
});
