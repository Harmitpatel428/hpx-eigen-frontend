import React from 'react';
import { useDashboardMetrics, type SalesMetrics } from '../../hooks/useDashboardMetrics';
import { useAuth } from '../../auth/context/AuthContext';
import { formatCurrency, formatNumber } from '../../utils/crm';
import { stageLabel } from '../../domain/leadStage';
import type { LeadStage } from '../../types';
import { OverviewSection, type OverviewSectionSlots } from './OverviewSection';
import type { KpiCardProps } from './KpiCard';
import { LeadStageChart } from './LeadStageChart';
import { StageBarChart } from './StageBarChart';

const plural = (n: number, one: string) => `${formatNumber(n)} ${n === 1 ? one : `${one}s`}`;

/** Open deals exist but none has a value: the total is unknown, not ₹0. */
const valueUnknown = (m: SalesMetrics) => m.activeDeals > 0 && m.dealsWithoutValue === m.activeDeals;

function headline(m: SalesMetrics): React.ReactNode {
  if (m.activeDeals === 0) return 'You have no open deals.';
  if (valueUnknown(m)) return `You have ${plural(m.activeDeals, 'open deal')}, with no values entered yet.`;
  return <>Your active pipeline is currently sitting at <span style={{ color: 'var(--color-success)' }}>{formatCurrency(m.pipelineValue, m.currency)}</span>.</>;
}

function cards(m: SalesMetrics): KpiCardProps[] {
  const noneClosed = m.wonCount + m.lostCount === 0;
  return [
    {
      title: 'Pipeline Value', to: '/leads?deal=open', subtitle: 'Expected value of open deals',
      value: valueUnknown(m) ? null : formatCurrency(m.pipelineValue, m.currency), empty: 'No values yet',
    },
    { title: 'Active Deals', to: '/leads?deal=open', subtitle: 'Leads neither won nor lost', value: formatNumber(m.activeDeals) },
    {
      title: 'Win Rate', to: '/leads?deal=closed', empty: 'No closed deals yet',
      value: m.winRate === null ? null : `${m.winRate}%`,
      subtitle: noneClosed ? 'Last 90 days' : `${m.wonCount} won, ${m.lostCount} lost in 90 days`,
    },
    {
      title: 'Avg Velocity', to: '/leads?deal=won', subtitle: 'Creation to won, last 90 days',
      value: m.avgVelocityDays === null ? null : m.avgVelocityDays < 1 ? 'Under 1 day' : `${m.avgVelocityDays} days`,
      empty: noneClosed ? 'No closed deals yet' : 'No won deals yet',
    },
  ];
}

export const SalesDashboard: React.FC<OverviewSectionSlots> = (slots) => {
  const query = useDashboardMetrics();
  const { permissions } = useAuth();
  const m = query.data;

  return (
    <OverviewSection
      {...slots} title="Sales" query={query} headline={m && headline(m)} cards={m ? cards(m) : []}
      note={!!m && m.dealsWithoutValue > 0 && {
        text: `${plural(m.dealsWithoutValue, 'deal')} ${m.dealsWithoutValue === 1 ? 'has' : 'have'} no value`,
        to: '/leads?deal=no_value', color: 'var(--color-info)',
      }}
    >
      {/* Mounted at once, so its request never waits for the figures above. */}
      {permissions.can('lead:view') && <LeadStageChart />}
      {m && m.pipelineValue > 0 && (
        <div>
          <h2 className="type-subtitle" style={{ marginBottom: 'var(--space-6)' }}>Pipeline value by stage</h2>
          <StageBarChart
            data={m.pipelineByStage.map(s => ({ label: stageLabel(s.stage as LeadStage), value: s.value, to: `/leads?deal=open&stage=${s.stage}` }))}
            emptyMessage="No values yet"
            formatValue={v => formatCurrency(v, m.currency)}
          />
        </div>
      )}
    </OverviewSection>
  );
};

export default SalesDashboard;
