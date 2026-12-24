import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../auth/context/AuthContext';
import { leadService } from '../../services/lead.service';
import { LEAD_STAGE_LABELS } from '../../domain/leadStage';
import type { LeadStage } from '../../types';
import { LoadError, StageStrip } from './OverviewSection';

export const LeadStageCounts: React.FC = () => {
  const { permissions } = useAuth();
  const { data: counts, isPending, isError, refetch } = useQuery({
    queryKey: ['leads', 'stage-counts', 'overview'],
    queryFn: () => leadService.stageCounts(),
  });

  // Every stage, legacy ones included: the total must be all of the caller's leads.
  const rows = (Object.keys(LEAD_STAGE_LABELS) as LeadStage[])
    .map(key => ({ label: LEAD_STAGE_LABELS[key], value: counts?.[key] ?? 0, to: `/leads?stage=${key}` }));
  const total = rows.reduce((s, r) => s + r.value, 0);

  return (
    <StageStrip title="Leads by stage" total={total > 0 ? `${total.toLocaleString('en-IN')} total` : undefined} rows={rows}
      empty={isPending ? '' : permissions.can('lead:create') ? 'No leads yet. Add your first one from the Sales page.' : 'No leads assigned to you yet'}>
      {isError ? <LoadError what="leads by stage" onRetry={() => { void refetch(); }} /> : undefined}
    </StageStrip>
  );
};
