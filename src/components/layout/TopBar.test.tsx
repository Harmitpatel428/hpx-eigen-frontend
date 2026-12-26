import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TopBar } from './TopBar';
import { api } from '../../services/api';

vi.mock('../../services/api', () => ({ api: { get: vi.fn(), patch: vi.fn() } }));
vi.mock('../../context/ThemeContext', () => ({ useTheme: () => ({ theme: 'light', toggle: vi.fn() }) }));
vi.mock('../../auth/public', () => ({
  useAuth: () => ({ user: { email: 'u@example.com' }, logout: vi.fn(), permissions: { can: (p: string) => p === 'process:view' } }),
}));
vi.mock('../ui/DepartmentSwitcher', () => ({ DepartmentSwitcher: () => null }));
vi.mock('./HeaderTimeStat', () => ({ HeaderTimeStat: () => null }));

const NOTIFS = [
  { id: 'n1', type: 'X', title: 'Component assigned to you', message: 'm1', readAt: null, createdAt: new Date().toISOString(), actionUrl: '/process?component=abc' },
  { id: 'n2', type: 'X', title: 'Legacy notice', message: 'm2', readAt: null, createdAt: new Date().toISOString(), actionUrl: '/nowhere' },
];

const Where = () => <div data-testid="where">{useLocation().pathname + useLocation().search}</div>;

const mount = () => render(
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter initialEntries={['/overview']}>
      <TopBar />
      <Routes><Route path="*" element={<Where />} /></Routes>
    </MemoryRouter>
  </QueryClientProvider>,
);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.get).mockImplementation(async (url: string) =>
    (url.endsWith('unread-count') ? { data: { data: { count: 2 } } } : { data: { data: { notifications: NOTIFS } } }) as never);
  vi.mocked(api.patch).mockResolvedValue({} as never);
});

describe('TopBar notification click-through', () => {
  it('a resolvable row is marked read and navigates to its target', async () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: /^Notifications/ }));
    fireEvent.click(await screen.findByText('Component assigned to you'));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/api/v1/notifications/n1/read'));
    expect(screen.getByTestId('where').textContent).toBe('/process?component=abc');
  });

  it('an unresolvable row is marked read but does not navigate', async () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: /^Notifications/ }));
    fireEvent.click(await screen.findByText('Legacy notice'));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/api/v1/notifications/n2/read'));
    expect(screen.getByTestId('where').textContent).toBe('/overview');
    expect(screen.getByText('Legacy notice')).toBeTruthy(); // panel stays open
  });
});
