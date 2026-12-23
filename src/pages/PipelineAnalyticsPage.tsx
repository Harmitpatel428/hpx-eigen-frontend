import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Target, Trophy, Activity } from 'lucide-react';
import { useAuth } from '../auth/context/AuthContext';
import { useDashboardMetrics, type SalesMetrics } from '../hooks/useDashboardMetrics';
import { SELECTABLE_STAGES, stageLabel } from '../domain/leadStage';
import { LEAD_FILTER_KEYS, readLeadFilters, type LeadFilters } from '../domain/leadFilters';
import { leadService } from '../services/lead.service';
import type { LeadStage } from '../types';
import { displayName, formatCurrency, formatNumber } from '../utils/crm';
import { FilterSelect, LeadFiltersButton } from '../components/leads/LeadFiltersButton';
import { LoadError } from '../components/dashboard/OverviewSection';
import { StageBarChart } from '../components/dashboard/StageBarChart';

/** Deals exist but none has a value: the total is unknown, not ₹0. */
const money = (value: number, deals: number, currency: string) =>
  value === 0 && deals > 0 ? 'No values yet' : formatCurrency(value, currency);

const days = (n: number | null) => (n === null ? '—' : n < 1 ? '<1d' : `${n}d`);

const noValue = (n: number, kind: string) => `${formatNumber(n)} ${kind} ${n === 1 ? 'deal has' : 'deals have'} no value`;

/** One card per open stage (a legacy stage only while deals sit in it), then Won. */
function stageCards(m: SalesMetrics, leadsLink: (query: string) => string) {
  const listed: LeadStage[] = SELECTABLE_STAGES.filter(s => s !== 'DISQUALIFIED');
  const legacy = m.pipelineByStage.map(s => s.stage as LeadStage).filter(s => !listed.includes(s));
  const open = [...listed, ...legacy].map(stage => {
    const s = m.pipelineByStage.find(x => x.stage === stage);
    return {
      label: stageLabel(stage), count: s?.count ?? 0, value: s?.value ?? 0, days: s ? s.avgDaysInStage : null,
      caption: 'Avg. time in stage', to: leadsLink(`deal=open&stage=${stage}`),
    };
  });
  return [...open, {
    label: 'Won', count: m.wonCount, value: m.wonValue, days: m.avgVelocityDays,
    caption: 'Creation to won, last 90 days', to: leadsLink('deal=won'),
  }];
}

export function PipelineAnalyticsPage() {
  const { permissions } = useAuth();
  const canView = permissions.can('opportunity:view');
  const canAssign = permissions.can('lead:assign');
  // Kept in the address, so Back from a lead list and a refresh both return to the same figures.
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = readLeadFilters(searchParams, canAssign);
  const changeFilters = (change: Partial<LeadFilters>) => setSearchParams(prev => {
    const next = new URLSearchParams(prev);
    Object.entries(change).forEach(([key, value]) => (value ? next.set(key, value) : next.delete(key)));
    return next;
  }, { replace: true });

  return (
    <div className="p-6 md:p-8 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-8">
        <div className="flex flex-col gap-1">
          <h1 className="type-title">Pipeline</h1>
          <p className="type-body">Performance and Forecasting</p>
        </div>
        {canView && (
          <LeadFiltersButton source={filters.source} priority={filters.priority} count={LEAD_FILTER_KEYS.filter(k => filters[k]).length}
            onChange={changeFilters} className="btn btn-secondary" panelClassName="left-0 sm:left-auto sm:right-0">
            {canAssign && <AssigneeSelect value={filters.assignee} onChange={assignee => changeFilters({ assignee })} />}
          </LeadFiltersButton>
        )}
      </div>

      {canView
        ? <PipelineFigures filters={filters} />
        : <p className="type-body">Your role has no pipeline figures to show. Ask your administrator to give it access to Sales.</p>}
    </div>
  );
}

const labelStyle = { color: 'var(--text-tertiary)', marginBottom: 'var(--space-2)', display: 'flex', alignItems: 'center', gap: 'var(--space-2)' };
const captionStyle = { color: 'var(--text-secondary)', marginTop: 'var(--space-2)' };

/** The same choices as the Role / Assignee menu on Leads. */
function AssigneeSelect({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { data } = useQuery({ queryKey: ['lead-assignment-summary'], queryFn: () => leadService.assignmentSummary(), staleTime: 30_000 });
  return (
    <FilterSelect label="Assignee" all="All assignees" value={value} onChange={onChange}>
      <option value="UNASSIGNED">Unassigned</option>
      {(data?.roleGroups ?? []).map(g => (
        <optgroup key={g.roleId} label={g.roleName}>
          <option value={`role:${g.roleId}`}>All {g.roleName}</option>
          {g.users.map(u => <option key={u.userId} value={`user:${u.userId}`}>{displayName({ ...u, id: u.userId })}</option>)}
        </optgroup>
      ))}
    </FilterSelect>
  );
}

/** The figures Overview shows, from the same request, so the two pages cannot disagree. Links carry the filters along. */
function PipelineFigures({ filters }: { filters: LeadFilters }) {
  const { data: m, isError, refetch } = useDashboardMetrics(filters);
  const active = LEAD_FILTER_KEYS.filter(k => filters[k]).map(k => `&${k}=${encodeURIComponent(filters[k])}`).join('');
  const leadsLink = (query: string) => `/leads?${query}${active}`;
  if (isError) return <LoadError what="the Pipeline figures" wholePage onRetry={() => { void refetch(); }} />;
  if (!m) return <div style={{ padding: 'var(--space-12)', textAlign: 'center', color: 'var(--text-tertiary)' }}>Compiling data...</div>;

  const cards = stageCards(m, leadsLink);
  const top = [
    { icon: Target, title: 'Open Pipeline', value: money(m.pipelineValue, m.activeDeals, m.currency), caption: 'Expected value of open deals' },
    { icon: Trophy, title: 'Revenue Won', value: money(m.wonValue, m.wonCount, m.currency), caption: 'Expected value of deals won in the last 90 days' },
    {
      icon: Activity, title: 'Win Rate', value: m.winRate === null ? 'No closed deals yet' : `${m.winRate}%`,
      caption: m.winRate === null ? 'Last 90 days' : `${m.wonCount} won, ${m.lostCount} lost in 90 days`,
    },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-16)' }}>

      {/* Top Level Metrics (Massive Typography) */}
      <div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 'var(--space-8)' }}>
          {top.map(({ icon: Icon, title, value, caption }) => (
            <div key={title} role="group" aria-label={title} style={{ containerType: 'inline-size' }}>
              <div className="type-ui" style={labelStyle}><Icon size={14} /> {title}</div>
              {/* Sized by its column, so a long rupee figure never runs into the next one. */}
              <div className={/\d/.test(value) ? 'type-hero' : 'type-h2'} style={/\d/.test(value) ? { fontSize: 'clamp(24px, 13cqi, 48px)', whiteSpace: 'nowrap' } : undefined}>{value}</div>
              <div className="type-ui" style={captionStyle}>{caption}</div>
            </div>
          ))}
        </div>
        {(m.dealsWithoutValue > 0 || m.wonWithoutValue > 0) && (
          <p className="type-ui" style={{ marginTop: 'var(--space-6)', display: 'flex', flexWrap: 'wrap', gap: 'var(--space-4)' }}>
            {m.dealsWithoutValue > 0 && <Link to={leadsLink('deal=no_value')} style={{ color: 'var(--color-info)' }}>{noValue(m.dealsWithoutValue, 'open')}</Link>}
            {m.wonWithoutValue > 0 && <Link to={leadsLink('deal=won')} style={{ color: 'var(--color-info)' }}>{noValue(m.wonWithoutValue, 'won')}</Link>}
          </p>
        )}
      </div>

      <div style={{ borderTop: '1px solid var(--border-light)' }} />

      {/* Pipeline by stage */}
      <div>
        <h2 className="type-h2" style={{ marginBottom: 'var(--space-8)' }}>Pipeline by stage</h2>
        <StageBarChart
          data={cards.map(({ label, value, to }) => ({ label, value, to }))}
          emptyMessage={m.activeDeals + m.wonCount > 0 ? 'No values yet' : active ? 'No deals match these filters' : 'No deals in the pipeline yet'}
          formatValue={v => formatCurrency(v, m.currency)}
        />
      </div>

      {/* Velocity Breakdown */}
      <div>
        <h2 className="type-h2" style={{ marginBottom: 'var(--space-8)' }}>Stage Velocity Breakdown</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 'var(--space-3)' }}>
          {cards.map((s, idx) => (
            <div key={s.label} role="group" aria-label={s.label} className="surface" style={{ padding: 'var(--space-6)', display: 'flex', flexDirection: 'column' }}>
              <div className="type-micro" style={{ marginBottom: 'var(--space-6)', color: 'var(--text-secondary)' }}>{idx + 1}. {s.label}</div>
              <div className="type-h1" style={{ marginBottom: 'var(--space-1)' }}>{days(s.days)}</div>
              <div className="type-ui" style={{ color: 'var(--text-tertiary)', marginBottom: 'var(--space-8)' }}>{s.caption}</div>

              <div style={{ marginTop: 'auto', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', borderTop: '1px solid var(--border-light)', paddingTop: 'var(--space-4)' }}>
                <div>
                  <div className="type-h2" style={{ fontSize: 16 }}>{formatNumber(s.count)}</div>
                  <div className="type-micro" style={{ color: 'var(--text-tertiary)' }}>Deals</div>
                </div>
                <div className="type-ui" style={{ fontWeight: 600 }}>{money(s.value, s.count, m.currency)}</div>
              </div>
            </div>
          ))}
        </div>
      </div>

    </div>
  );
}
