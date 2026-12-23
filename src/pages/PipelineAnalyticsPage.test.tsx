import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PipelineAnalyticsPage } from './PipelineAnalyticsPage';
import { get } from '../auth/services/api';

let granted: string[] = [];
vi.mock('../auth/context/AuthContext', () => ({
  useAuth: () => ({ permissions: { can: (p: string) => granted.includes(p) } }),
}));
vi.mock('../auth/services/api', async (orig) => ({ ...(await orig<object>()), get: vi.fn() }));
const UID = '11111111-1111-4111-8111-111111111111';
vi.mock('../services/lead.service', () => ({
  leadService: { assignmentSummary: async () => ({ roleGroups: [{ roleId: 'r1', roleName: 'Sales Executive', users: [{ userId: '11111111-1111-4111-8111-111111111111', firstName: 'Asha', lastName: 'Rao', email: null, count: 2 }] }] }) },
}));
const Address = () => <output data-testid="address">{useLocation().search}</output>;

// recharts needs ResizeObserver, absent in jsdom.
(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

const M = {
  pipelineValue: 1250000, activeDeals: 5, dealsWithoutValue: 2, wonCount: 3, wonValue: 900000, wonWithoutValue: 1, lostCount: 1,
  winRate: 75, avgVelocityDays: 12.5, currency: 'INR',
  pipelineByStage: [
    { stage: 'NEW', count: 3, value: 1250000, avgDaysInStage: 4.2 },
    { stage: 'CONTACTED', count: 2, value: 0, avgDaysInStage: 0 },
  ],
};
const NONE = {
  ...M, pipelineValue: 0, activeDeals: 0, dealsWithoutValue: 0, wonCount: 0, wonValue: 0, wonWithoutValue: 0, lostCount: 0,
  winRate: null, avgVelocityDays: null, pipelineByStage: [],
};

function renderPage(metrics: object = M, permissions = ['opportunity:view'], url = '/pipeline') {
  granted = permissions;
  if (metrics instanceof Error) vi.mocked(get).mockRejectedValueOnce(metrics);
  vi.mocked(get).mockResolvedValue((metrics instanceof Error ? M : metrics) as any);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={[url]}><PipelineAnalyticsPage /><Address /></MemoryRouter></QueryClientProvider>);
}
const figure = async (name: string) => (await screen.findByRole('group', { name })).textContent;

beforeEach(() => vi.clearAllMocks());

describe('PipelineAnalyticsPage', () => {
  it('shows the Overview figures, from the Overview endpoint only', async () => {
    renderPage();
    expect(await figure('Open Pipeline')).toContain('₹12,50,000');
    expect(await figure('Revenue Won')).toContain('₹9,00,000');
    expect(await figure('Win Rate')).toContain('75%');
    expect(vi.mocked(get).mock.calls).toEqual([['/api/v1/dashboard/metrics', {}]]);
    expect(screen.getByText('2 open deals have no value').getAttribute('href')).toBe('/leads?deal=no_value');
    expect(screen.getByText(/1 won deal has no value/)).toBeTruthy();
  });

  it('lists every open stage, legacy ones that hold deals, then Won', async () => {
    renderPage();
    expect(await figure('New')).toMatch(/4\.2d.*3.*₹12,50,000/);
    expect(await figure('Contacted')).toMatch(/<1d.*2.*No values yet/); // deals without values: not ₹0
    expect(await figure('Qualified')).toMatch(/—.*0.*₹0/);              // no deals: really ₹0
    expect(await figure('Won')).toMatch(/12\.5d.*3.*₹9,00,000/);
    expect(screen.queryByRole('group', { name: 'Disqualified' })).toBeNull();
  });

  it('says a rate or value is unknown instead of 0', async () => {
    renderPage({ ...NONE, activeDeals: 1, dealsWithoutValue: 1, pipelineByStage: [{ stage: 'NEW', count: 1, value: 0, avgDaysInStage: 2 }] });
    expect(await figure('Open Pipeline')).toContain('No values yet');
    expect(await figure('Win Rate')).toContain('No closed deals yet');
    expect(await figure('Won')).toMatch(/—.*0.*₹0/);
  });

  it('shows a real 0% and ₹0 when every closed deal was lost', async () => {
    renderPage({ ...NONE, lostCount: 2, winRate: 0 });
    expect(await figure('Win Rate')).toContain('0%');
    expect(await figure('Revenue Won')).toContain('₹0');
    expect(screen.getByText('No deals in the pipeline yet')).toBeTruthy();
  });

  it('a failed request is an error with Retry, never zeros', async () => {
    renderPage(new Error('boom'));
    expect((await screen.findByRole('alert')).textContent).toContain('We could not load the Pipeline figures');
    expect(screen.queryByText('₹0')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await figure('Win Rate')).toContain('75%');
  });

  it('without opportunity:view it explains why, and asks for nothing', () => {
    renderPage(M, ['doc:view']);
    expect(screen.getByText(/Ask your administrator/)).toBeTruthy();
    expect(get).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /Filters/ })).toBeNull();
  });

  describe('Filters', () => {
    const lastParams = () => vi.mocked(get).mock.calls.at(-1)?.[1];

    it('filters the figures, counts the active filters and passes them to the lists the links open', async () => {
      renderPage(M, ['opportunity:view', 'lead:assign']);
      fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
      fireEvent.change(screen.getByLabelText('Filter by source'), { target: { value: 'REFERRAL' } });
      fireEvent.change(screen.getByLabelText('Filter by priority'), { target: { value: 'HIGH' } });
      await screen.findByRole('option', { name: 'Asha Rao' });
      fireEvent.change(screen.getByLabelText('Filter by assignee'), { target: { value: `user:${UID}` } });
      expect(lastParams()).toEqual({ source: 'REFERRAL', priority: 'HIGH', ownerId: UID });
      expect(screen.getByRole('button', { name: 'Filters · 3' })).toBeTruthy();
      expect((await screen.findByText('2 open deals have no value')).getAttribute('href'))
        .toBe(`/leads?deal=no_value&source=REFERRAL&priority=HIGH&assignee=user%3A${UID}`);

      fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
      expect(screen.getByTestId('address').textContent).toBe('');
      expect(screen.getByRole('button', { name: 'Filters' })).toBeTruthy();
    });

    it('closes with Done and with Escape', () => {
      renderPage();
      const button = screen.getByRole('button', { name: 'Filters' });
      fireEvent.click(button);
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
      expect(screen.queryByRole('dialog')).toBeNull();
      fireEvent.click(button);
      fireEvent.keyDown(screen.getByLabelText('Filter by source'), { key: 'Escape' });
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('restores filters from the address, dropping unknown values and an assignee this role cannot choose', async () => {
      renderPage(NONE, ['opportunity:view'], `/pipeline?source=REFERRAL&priority=NOPE&assignee=user:${UID}`);
      expect(await screen.findByText('No deals match these filters')).toBeTruthy();
      expect(lastParams()).toEqual({ source: 'REFERRAL' });
      fireEvent.click(screen.getByRole('button', { name: 'Filters · 1' }));
      expect(screen.queryByLabelText('Filter by assignee')).toBeNull();
    });
  });
});
