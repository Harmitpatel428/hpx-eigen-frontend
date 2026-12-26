/** The account menu: what is due, the firm's client page, the way to Settings and out. */
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { AccountMenu } from './AccountMenu';
import { api } from '../../services/api';
import { queryClient } from '../../utils/queryClient';

let granted: string[], due: object[] | null;
const logout = vi.fn(), firm = { name: 'V4UB Solutions', color: null, logoUrl: null, portalUrl: '/p/v4ub-solutions' as string | null, held: false };
vi.mock('../../services/api', () => ({ api: { get: vi.fn() } }));
vi.mock('../../auth/public', () => ({
  useAuth: () => ({ user: { name: 'Asha Rao', email: 'asha@v4ub.test', roles: ['Sales Manager'], firm }, logout, permissions: { can: (slug: string) => granted.includes(slug) } }),
}));

const Where = () => <output>{useLocation().pathname + useLocation().search}</output>;
async function open() {
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/overview']}><AccountMenu initials="AR" /><Where /></MemoryRouter>
    </QueryClientProvider>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Account' }));
  return screen.getByRole('dialog', { name: 'Account' });
}

beforeEach(() => {
  queryClient.clear(); queryClient.setDefaultOptions({ queries: { ...queryClient.getDefaultOptions().queries, retry: false } });
  granted = ['lead:view', 'doc:view', 'process:view', 'process:case:view-all'];
  due = [{ department: 'Sales', late: 3, today: 2 }, { department: 'Documentation', late: 0, today: 0 }, { department: 'Process', late: 0, today: 1 }];
  Object.assign(firm, { portalUrl: '/p/v4ub-solutions', held: false });
  vi.mocked(api.get).mockImplementation((async (url: string) => {
    if (url === '/api/v1/sessions') return { data: [{ id: 'a' }, { id: 'b' }] };
    if (!due) throw new Error('Network Error');
    return { data: { success: true, data: due } };
  }) as never);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

it('counts what is due in each department, and a number opens the list it counts', async () => {
  const menu = await open(), rows = within(await screen.findByRole('region', { name: 'Follow-ups' }));
  expect(await rows.findByText('Nothing due')).toBeInTheDocument();
  expect(rows.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')])).toEqual([['3 late', '/leads?due=late'], ['2 today', '/leads?due=today'], ['1 today', '/process?due=today']]);
  await userEvent.click(rows.getByRole('link', { name: '3 late' }));
  expect(screen.getByRole('status')).toHaveTextContent('/leads?due=late');
  expect(menu).not.toBeInTheDocument();
});

it('counts again every time it opens', async () => {
  await open();
  expect(await screen.findByRole('link', { name: '3 late' })).toBeInTheDocument();
  due = [{ department: 'Sales', late: 2, today: 2 }];
  await userEvent.keyboard('{Escape}');
  await userEvent.click(screen.getByRole('button', { name: 'Account' }));
  expect(await screen.findByRole('link', { name: '2 late' })).toBeInTheDocument();
});

it('leaves out a department without a list for this person', async () => {
  granted = ['process:view', 'doc:view']; // a Process Executive has "My components" there, no list of follow-ups
  await open();
  const rows = within(await screen.findByRole('region', { name: 'Follow-ups' }));
  expect(rows.getByText('Documentation')).toBeInTheDocument();
  expect(rows.queryByText('Sales')).toBeNull();
  expect(rows.queryByText('Process')).toBeNull();
});

it('asks nothing and shows nothing where no department is open to this person', async () => {
  granted = [];
  await open();
  expect(screen.queryByRole('region', { name: 'Follow-ups' })).toBeNull();
  expect(api.get).not.toHaveBeenCalledWith('/api/v1/dashboard/follow-ups');
});

it('never calls a failed count "nothing due", and counts again on request', async () => {
  due = null;
  await open();
  expect(await screen.findByText('Could not be counted.')).toBeInTheDocument();
  expect(screen.queryByText('Nothing due')).toBeNull();
  due = [{ department: 'Sales', late: 1, today: 0 }];
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('link', { name: '1 late' })).toBeInTheDocument();
});

it('copies the address of the client page', async () => {
  const written = vi.fn().mockResolvedValue(undefined);
  await open();
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: written } });
  expect(screen.getByRole('link', { name: /v4ub-solutions/ })).toHaveAttribute('href', `${location.origin}/p/v4ub-solutions`);
  await userEvent.click(screen.getByRole('button', { name: 'Copy the link' }));
  expect(written).toHaveBeenCalledWith(`${location.origin}/p/v4ub-solutions`);
  expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
});

it('gives no address while the name of the firm is being checked', async () => {
  firm.held = true;
  await open();
  expect(screen.getByText(/opens once the firm’s name is approved/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Copy the link' })).toBeNull();
});

it('leads to the pages of the account and signs out', async () => {
  await open();
  expect(await screen.findByRole('link', { name: /Security.*2 devices/ })).toHaveAttribute('href', '/settings?tab=security');
  expect(screen.getByRole('link', { name: 'Profile' })).toHaveAttribute('href', '/settings?tab=profile');
  expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings?tab=firm');
  await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
  expect(logout).toHaveBeenCalledOnce();
});

it('closes on Escape and gives the focus back, and on a press beside it', async () => {
  const menu = await open(), face = screen.getByRole('button', { name: 'Account' });
  await userEvent.tab();
  await userEvent.keyboard('{Escape}');
  expect(menu).not.toBeInTheDocument();
  expect(face).toHaveFocus();
  await userEvent.click(face);
  await userEvent.click(document.body);
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Account' })).toBeNull());
});
