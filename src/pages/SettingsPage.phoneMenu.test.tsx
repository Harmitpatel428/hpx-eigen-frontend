/** On a phone the Settings menu is one field (.settings-pick). It must open the same sections as the side menu, and no more. */
import '@testing-library/jest-dom/vitest';
import { it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SettingsPage } from './SettingsPage';

let mine: string[] = [];
const can = (slug: string) => mine.includes(slug);
vi.mock('../services/http', () => ({ api: { get: vi.fn().mockResolvedValue({ data: [] }), post: vi.fn() } }));
vi.mock('../auth/public', () => ({
  useAuth: () => ({ user: { id: 'me' }, refreshUser: vi.fn(), permissions: { can, canAny: (slugs: string[]) => slugs.some(can) } }),
}));

function open(permissions: string[]) {
  mine = permissions;
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><SettingsPage /></QueryClientProvider>);
  return screen.getByRole<HTMLSelectElement>('combobox', { name: 'Settings section' });
}
const sections = (field: HTMLElement) => within(field).getAllByRole('option').map(o => o.textContent);

afterEach(cleanup);

it('offers every section of the side menu and opens the chosen one', async () => {
  const field = open(['user:view', 'role:manage', 'case-engine:manage']);
  await userEvent.click(screen.getByRole('button', { name: 'Documentation' })); // the side menu folds this group
  const menu = within(document.getElementById('settings-nav')!).getAllByRole('button').map(b => b.textContent);
  expect(sections(field)).toEqual(menu.filter(name => name !== 'Documentation'));

  await userEvent.selectOptions(field, 'Organization Management');
  expect(await screen.findByRole('heading', { name: 'Authorization Console' })).toBeInTheDocument();
  expect(field).toHaveValue('org-management');
});

it('leaves out what the person may not open', () => {
  expect(sections(open([]))).toEqual(['Profile', 'Notifications', 'Security', 'General', 'Billing', 'Client Portal']);
});
