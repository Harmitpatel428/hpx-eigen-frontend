/** Profile tab: when the server refuses a value, the person reads why. */
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '../auth/context/AuthContext';
import { tokenStorage } from '../auth/storage/tokenStorage';
import { api } from '../services/http';
import { toast } from '../components/notifications/notify';
import { MemoryRouter } from 'react-router-dom';
import { SettingsPage } from './SettingsPage';

vi.mock('../services/http', () => ({ api: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));
vi.mock('../components/notifications/notify', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), dismiss: vi.fn() } }));

afterEach(() => { cleanup(); tokenStorage.clear(); vi.clearAllMocks(); });

it.each([
  [{ response: { data: { message: 'Enter the number with its country code, like +91 98250 12345.' } } }, 'Enter the number with its country code, like +91 98250 12345.'],
  [new Error('Network Error'), 'Failed to save profile'],
])('says why saving failed', async (refusal, words) => {
  tokenStorage.set({ accessToken: 'a', refreshToken: 'r', sessionId: 's', userId: 'u' });
  vi.mocked(api.get).mockResolvedValue({ data: { id: 'user1' } });
  vi.mocked(api.patch).mockRejectedValue(refusal);
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AuthProvider><MemoryRouter><SettingsPage /></MemoryRouter></AuthProvider></QueryClientProvider>);
  await screen.findByText('Your Profile');
  await userEvent.click(screen.getByRole('button', { name: /^Save/ }));
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith(words));
});
