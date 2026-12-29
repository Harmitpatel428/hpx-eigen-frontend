/** On a phone the Settings menu is one field (.settings-pick). It must open the same sections as the side menu, and no more. */
import '@testing-library/jest-dom/vitest';
import { it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { SettingsPage } from './SettingsPage';

let mine: string[] = [];
const can = (slug: string) => mine.includes(slug);
vi.mock('../services/http', () => ({ api: { get: vi.fn().mockResolvedValue({ data: [] }), post: vi.fn() } }));
let deadlinesOn = false;
vi.mock('../hooks/useCaseFields', async (original) => ({ ...(await original<object>()), useCaseEngineSettings: () => ({ data: { caseOperationsEngineEnabled: false, deadlinesOn } }) }));
vi.mock('../auth/public', () => ({
  useAuth: () => ({ user: { id: 'me' }, refreshUser: vi.fn(), permissions: { can, canAny: (slugs: string[]) => slugs.some(can) } }),
}));

function open(permissions: string[], address = '/settings') {
  mine = permissions;
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[address]}><SettingsPage /></MemoryRouter></QueryClientProvider>);
  return screen.getByRole<HTMLSelectElement>('combobox', { name: 'Settings section' });
}
const sections = (field: HTMLElement) => within(field).getAllByRole('option').map(o => o.textContent);

afterEach(cleanup);

it('offers every section of the side menu and opens the chosen one', async () => {
  const field = open(['user:view', 'role:manage', 'case-engine:manage', 'firm:manage', 'firm:export', 'audit:view']);
  await userEvent.click(screen.getByRole('button', { name: 'Documentation' })); // the side menu folds this group
  const menu = within(document.getElementById('settings-nav')!).getAllByRole('button').map(b => b.textContent);
  expect(sections(field)).toEqual(menu.filter(name => name !== 'Documentation'));

  await userEvent.selectOptions(field, 'Organization Management');
  expect(await screen.findByRole('heading', { name: 'Authorization Console' })).toBeInTheDocument();
  expect(field).toHaveValue('org-management');
});

it('leaves out what the person may not open', () => {
  expect(sections(open([]))).toEqual(['Profile', 'Security', 'General']);
});

it('opens the section that the address names, and the profile for one this person may not open', () => {
  expect(open(['audit:view'], '/settings?tab=activity')).toHaveValue('activity');
  cleanup();
  for (const tab of ['activity', 'firm', 'export', 'constructor', '']) { expect(open([], `/settings?tab=${tab}`)).toHaveValue('profile'); cleanup(); }
});

it('has Deadlines only for an administrator of a firm that has them on', () => {
  deadlinesOn = true;
  expect(sections(open(['role:manage'], '/settings?tab=deadlines'))).toContain('Deadlines');
  expect(screen.getByRole('combobox', { name: 'Settings section' })).toHaveValue('deadlines');
  cleanup();
  expect(open(['user:view'], '/settings?tab=deadlines')).toHaveValue('profile');
  cleanup();
  deadlinesOn = false;
  expect(open(['role:manage'], '/settings?tab=deadlines')).toHaveValue('profile');
});
