import React from 'react';
import { useDashboardMetrics, type SalesMetrics } from '../../hooks/useDashboardMetrics';
import { plural } from '../../hooks/useClientLine';
import { useAuth } from '../../auth/context/AuthContext';
import { formatCurrency } from '../../utils/crm';
import { stageLabel } from '../../domain/leadStage';
import type { LeadStage } from '../../types';
import { OverviewSection, StageStrip, type Figure } from './OverviewSection';
import { LeadStageCounts } from './LeadStageCounts';

/** Open deals exist but none has a value: the total is unknown, not ₹0. */
const valueUnknown = (m: SalesMetrics) => m.activeDeals > 0 && m.dealsWithoutValue === m.activeDeals;

function figures(m: SalesMetrics): Figure[] {
  const noneClosed = m.wonCount + m.lostCount === 0;
  return [
    {
      title: 'Pipeline value', to: '/leads?deal=open', tone: 'money',
      value: valueUnknown(m) || m.activeDeals === 0 ? null : formatCurrency(m.pipelineValue, m.currency),
      empty: m.activeDeals === 0 ? 'No open deals' : 'No values yet',
    },
    { title: 'Active deals', to: '/leads?deal=open', value: m.activeDeals },
    {
      title: 'Win rate', to: '/leads?deal=closed', value: m.winRate === null ? null : `${m.winRate}%`, empty: 'No closed deals yet',
      detail: noneClosed ? 'Last 90 days' : `${m.wonCount} won, ${m.lostCount} lost in 90 days`,
    },
    {
      title: 'Average velocity', to: '/leads?deal=won', detail: 'Creation to won, last 90 days',
      value: m.avgVelocityDays === null ? null : m.avgVelocityDays < 1 ? 'Under 1 day' : plural(m.avgVelocityDays, 'day'),
      empty: noneClosed ? 'No closed deals yet' : 'No won deals yet',
    },
  ];
}

export const SalesDashboard: React.FC = () => {
  const query = useDashboardMetrics();
  const { permissions } = useAuth();
  const m = query.data;

  return (
    <>
      <OverviewSection
        title="Sales" query={query} figures={m ? figures(m) : []}
        note={!!m && m.dealsWithoutValue > 0 && {
          text: `${plural(m.dealsWithoutValue, 'deal')} ${m.dealsWithoutValue === 1 ? 'has' : 'have'} no value`, to: '/leads?deal=no_value',
        }}
      />
      {permissions.can('lead:view') && <LeadStageCounts />}
      {m && m.pipelineValue > 0 && (
        <StageStrip title="Value by stage" empty="" format={v => formatCurrency(v, m.currency)}
          rows={m.pipelineByStage.map(s => ({ label: stageLabel(s.stage as LeadStage), value: s.value, to: `/leads?deal=open&stage=${s.stage}` }))} />
      )}
    </>
  );
};
