import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../auth/context/AuthContext';
import { leadService } from '../../services/lead.service';
import { LEAD_STAGE_LABELS } from '../../domain/leadStage';
import type { LeadStage } from '../../types';
import { StageBarChart } from './StageBarChart';
import { LoadError } from './OverviewSection';

export const LeadStageChart: React.FC = () => {
  const { permissions } = useAuth();
  const { data: counts, isPending, isError, refetch } = useQuery({
    queryKey: ['leads', 'stage-counts', 'overview'],
    queryFn: () => leadService.stageCounts(),
  });

  // Every stage, legacy ones included: the total must be all of the caller's leads. Empty stages are not drawn.
  const data = (Object.keys(LEAD_STAGE_LABELS) as LeadStage[])
    .map(key => ({ label: LEAD_STAGE_LABELS[key], value: counts?.[key] ?? 0, to: `/leads?stage=${key}` }));
  const total = data.reduce((s, r) => s + r.value, 0);

  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 'var(--space-6)' }}>
        <h2 className="type-subtitle">Leads by stage</h2>
        {total > 0 && (
          <span className="type-ui" style={{ color: 'var(--text-tertiary)', fontVariantNumeric: 'tabular-nums' }}>
            {total} total
          </span>
        )}
      </div>
      {isError ? <LoadError what="leads by stage" onRetry={() => { void refetch(); }} /> : (
        <StageBarChart
          data={data}
          isLoading={isPending}
          emptyMessage={permissions.can('lead:create') ? 'No leads yet. Add your first one from the Sales page.' : 'No leads assigned to you yet.'}
          tooltipLine={(d) => `${d.value} ${d.value === 1 ? 'lead' : 'leads'}`}
        />
      )}
    </div>
  );
};

export default LeadStageChart;
