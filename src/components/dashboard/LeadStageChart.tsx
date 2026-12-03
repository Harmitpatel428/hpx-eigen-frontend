import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { leadService } from '../../services/lead.service';
import { SELECTABLE_STAGES, LEAD_STAGE_LABELS } from '../../domain/leadStage';
import { StageBarChart } from './StageBarChart';

/**
 * Shared so the host dashboard can start this request before the chart mounts.
 * React Query dedupes by key, so calling this in both places issues ONE request.
 *
 * Deliberately ungated: /leads/stage-counts takes its scope from req.user
 * (departmentId + ABAC buildOwnerFilter), never from the X-Department-Id header,
 * so this does not need to wait on DepartmentContext.
 */
export function useLeadStageCounts() {
  return useQuery({
    queryKey: ['leads', 'stage-counts', 'overview'],
    queryFn: () => leadService.stageCounts(),
    // LOAD-BEARING for the prime, not just a cache hint. In production this query
    // resolves BEFORE /dashboard/metrics, so the chart mounts onto an already-
    // completed query; refetchOnMount (default true) refetches only when STALE, so
    // dropping this to 0 makes that mount issue a SECOND request. Proven: the
    // mount-after-resolve case in SalesDashboard.stageCountsPrime.test.tsx reports
    // 2 calls with staleTime: 0 and 1 with this value.
    staleTime: 60_000,
  });
}

export const LeadStageChart: React.FC = () => {
  const { data: counts, isLoading } = useLeadStageCounts();

  const data = SELECTABLE_STAGES.map((key) => ({ label: LEAD_STAGE_LABELS[key], value: counts?.[key] ?? 0 }));
  const total = data.reduce((s, r) => s + r.value, 0);

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 'var(--space-6)' }}>
        <h2 className="type-title">Leads by stage</h2>
        {total > 0 && (
          <span className="type-ui" style={{ color: 'var(--text-tertiary)', fontVariantNumeric: 'tabular-nums' }}>
            {total} total
          </span>
        )}
      </div>
      <StageBarChart
        data={data}
        isLoading={isLoading}
        emptyMessage="No leads yet"
        tooltipLine={(d) => `${d.value} ${d.value === 1 ? 'lead' : 'leads'}`}
      />
    </div>
  );
};

export default LeadStageChart;
