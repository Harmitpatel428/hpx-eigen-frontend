import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SalesDashboard } from './SalesDashboard';
import { leadService } from '../../services/lead.service';

// Mutable so a test can let metrics resolve mid-flight and mount the chart.
let metricsState: { data: unknown; isLoading: boolean; error: unknown } = {
  data: undefined, isLoading: true, error: null,
};
const RESOLVED_METRICS = {
  pipelineValue: 0, activeDeals: 0, winRate: 0, avgVelocity: 0,
  currency: 'INR', pipelineByStage: [],
};

vi.mock('../../hooks/useDashboardMetrics', () => ({
  useDashboardMetrics: () => metricsState,
}));

// recharts needs ResizeObserver, absent in jsdom.
if (!(globalThis as any).ResizeObserver) {
  (globalThis as any).ResizeObserver = class {
    observe() {} unobserve() {} disconnect() {}
  };
}

vi.mock('../../services/lead.service', () => ({
  leadService: { stageCounts: vi.fn().mockResolvedValue({}) },
}));

function renderDashboard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const utils = render(
    <QueryClientProvider client={qc}>
      <MemoryRouter><SalesDashboard /></MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...utils, qc };
}

beforeEach(() => {
  vi.clearAllMocks();
  metricsState = { data: undefined, isLoading: true, error: null };
});

describe('SalesDashboard primes stage-counts independently of dashboard metrics', () => {
  it('issues the stage-counts request while metrics is still loading', async () => {
    renderDashboard();
    // Regression guard: fails if the useLeadStageCounts() call is ever moved below
    // the `isLoading` early return, which would re-serialise the two queries.
    await waitFor(() => expect(leadService.stageCounts).toHaveBeenCalled());
  });

  it('issues it exactly once while both observers are concurrently in flight', async () => {
    renderDashboard();
    await waitFor(() => expect(leadService.stageCounts).toHaveBeenCalled());
    expect(leadService.stageCounts).toHaveBeenCalledTimes(1);
  });

  // THE REAL PRODUCTION SEQUENCE. stage-counts (~591ms) resolves BEFORE metrics
  // (~678ms), so the chart mounts and subscribes to an ALREADY-COMPLETED query.
  // Concurrent-observer dedup does not cover that case — only staleTime does.
  // If this ever reports 2, the shared hook needs refetchOnMount: false.
  it('does NOT refetch when the chart mounts after the query already resolved', async () => {
    const { rerender, qc } = renderDashboard();

    // Host primes it; let it fully settle before the chart exists.
    await waitFor(() => expect(leadService.stageCounts).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(qc.getQueryState(['leads', 'stage-counts', 'overview'])?.status).toBe('success'),
    );

    // Metrics resolves -> early return clears -> <LeadStageChart /> mounts now.
    metricsState = { data: RESOLVED_METRICS, isLoading: false, error: null };
    rerender(
      <QueryClientProvider client={qc}>
        <MemoryRouter><SalesDashboard /></MemoryRouter>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getByText('Leads by stage')).toBeTruthy());

    expect(leadService.stageCounts).toHaveBeenCalledTimes(1);
  });
});
