import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '../auth/context/AuthContext';
import { tokenStorage } from '../auth/storage/tokenStorage';
import { authEventBus, AUTH_EVENTS } from '../auth/events/authEvents';
import { api } from '../services/http';
import { toast } from '../components/notifications/notify';
import { MemoryRouter } from 'react-router-dom';
import { SettingsPage } from './SettingsPage';

vi.mock('../services/http', () => ({ api: { get: vi.fn(), post: vi.fn() } }));
vi.mock('../components/notifications/notify', () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), dismiss: vi.fn() },
}));

const post = vi.mocked(api.post);

async function openSecurity() {
  tokenStorage.set({ accessToken: 'a', refreshToken: 'r', sessionId: 's', userId: 'u' });
  vi.mocked(api.get).mockImplementation(async (url) => ({ data: url === '/api/v1/sessions' ? [] : { id: 'user1' } }) as never);
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AuthProvider><MemoryRouter><SettingsPage /></MemoryRouter></AuthProvider></QueryClientProvider>);
  await userEvent.click(await screen.findByRole('button', { name: /Security/ }));
}
const trigger = () => screen.getByRole('button', { name: 'Log Out from All Devices' });
const confirmBtn = () => screen.getByRole('button', { name: /Log out everywhere|Logging out/ });

beforeEach(() => { tokenStorage.clear(); vi.clearAllMocks(); });
afterEach(() => cleanup());

describe('Security tab: log out from all devices', () => {
  it('clicking the button only opens the dialog (no API call)', async () => {
    await openSecurity();
    await userEvent.click(trigger());
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it('opening the dialog focuses Cancel; closing restores focus to the trigger', async () => {
    await openSecurity();
    await userEvent.click(trigger());
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(trigger()).toHaveFocus();
  });

  it('Cancel and Escape close the dialog without an API call', async () => {
    await openSecurity();
    await userEvent.click(trigger());
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    await userEvent.click(trigger());
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(post).not.toHaveBeenCalled();
  });

  it('confirm POSTs exactly /api/v1/auth/logout-all; in flight the button is disabled and loading', async () => {
    await openSecurity();
    let resolve!: (v: unknown) => void;
    post.mockReturnValueOnce(new Promise(r => { resolve = r; }) as any);
    await userEvent.click(trigger());
    await userEvent.click(confirmBtn());

    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith('/api/v1/auth/logout-all');
    expect(confirmBtn()).toBeDisabled();
    await waitFor(() => expect(confirmBtn()).toHaveTextContent('Logging out'));

    await act(async () => { resolve({ data: { success: true, count: 1 } }); });
  });

  it('success: toast, tokens cleared, LOGOUT dispatched, no follow-up request', async () => {
    await openSecurity();
    const logoutSpy = vi.fn();
    authEventBus.subscribe(AUTH_EVENTS.LOGOUT, logoutSpy);
    post.mockResolvedValueOnce({ data: { success: true, count: 3 } });
    await userEvent.click(trigger());
    await userEvent.click(confirmBtn());

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Signed out of all devices.'));
    expect(tokenStorage.get()).toBeNull();
    expect(logoutSpy).toHaveBeenCalledTimes(1);
    // The FSM -> UNAUTHENTICATED transition is asserted in AuthContext.test.tsx.
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('failure: server message toasted, tokens kept, no LOGOUT, dialog closed', async () => {
    await openSecurity();
    const logoutSpy = vi.fn();
    authEventBus.subscribe(AUTH_EVENTS.LOGOUT, logoutSpy);
    post.mockRejectedValueOnce({ response: { data: { code: 'X', message: 'Session store unavailable' } } });
    await userEvent.click(trigger());
    await userEvent.click(confirmBtn());

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Session store unavailable'));
    expect(tokenStorage.get()?.accessToken).toBe('a');
    expect(logoutSpy).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(trigger()).toBeEnabled();
  });

  it('401 rejection shows no error toast; 500 and response-less errors still do', async () => {
    await openSecurity();
    post.mockRejectedValueOnce({ response: { status: 401, data: { message: 'Unauthorized' } } });
    await userEvent.click(trigger());
    await userEvent.click(confirmBtn());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(toast.error).not.toHaveBeenCalled();

    post.mockRejectedValueOnce({ response: { status: 500, data: {} } });
    await userEvent.click(trigger());
    await userEvent.click(confirmBtn());
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to sign out of all devices.'));

    vi.mocked(toast.error).mockClear();
    post.mockRejectedValueOnce(new Error('Network Error'));
    await userEvent.click(trigger());
    await userEvent.click(confirmBtn());
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to sign out of all devices.'));
  });
});
