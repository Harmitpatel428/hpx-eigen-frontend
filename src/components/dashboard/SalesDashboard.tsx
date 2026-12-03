import React from 'react';
import { useDashboardMetrics } from '../../hooks/useDashboardMetrics';
import { KpiCard } from './KpiCard';
import { LeadStageChart, useLeadStageCounts } from './LeadStageChart';
import { formatCurrency } from '../../utils/crm';
import { ArrowRight } from 'lucide-react';
import type { SalesMetrics } from '../../hooks/useDashboardMetrics';

const KEYFRAMES = `
  @keyframes sd-fadeUp {
    from { opacity: 0; transform: translateY(24px); }
    to   { opacity: 1; transform: translateY(0); }
  }
`;

function anim(delay = 0, duration = 600): React.CSSProperties {
  return {
    animation: `sd-fadeUp ${duration}ms cubic-bezier(0.22, 1, 0.36, 1) ${delay}ms both`,
  };
}

function fmtCompact(value: number): string {
  if (value >= 10_000_000) return `₹${(value / 10_000_000).toFixed(1)}Cr`;
  if (value >= 100_000)    return `₹${(value / 100_000).toFixed(1)}L`;
  return `₹${value.toLocaleString('en-IN')}`;
}

const PIPELINE_STAGES = ['PROSPECTING', 'QUALIFICATION', 'PROPOSAL', 'NEGOTIATION'] as const;

export const SalesDashboard: React.FC = () => {
  const { data: metrics, isLoading, error } = useDashboardMetrics<SalesMetrics>();

  // Start the chart's request NOW, not after `metrics` resolves. <LeadStageChart />
  // sits below the `isLoading` early return, so it could not mount until metrics
  // came back -- measured on production as stage-counts starting 6ms AFTER metrics
  // ended, serialising two independent queries (~590ms of dead wall time).
  // Same queryKey, so React Query dedupes: the chart's own call is a cache hit.
  // MUST stay above the early return below, or the serialisation comes back.
  useLeadStageCounts();

  // Per-stage pipeline comes from the metrics endpoint — no full opportunity fetch
  const stageMap = new Map((metrics?.pipelineByStage ?? []).map(s => [s.stage, s]));
  const totalPipelineVal = metrics?.pipelineValue ?? 0;
  const pipelineDeals = (metrics?.pipelineByStage ?? []).reduce((n, s) => n + s.count, 0);

  if (isLoading) return <DashboardSkeleton />;

  if (error) {
    return (
      <div className="rounded-2xl p-6" style={{ backgroundColor: 'var(--color-danger-tint)', color: 'var(--color-danger)' }}>
        <p className="font-medium">Failed to load dashboard</p>
        <p className="text-sm opacity-80">{error.message}</p>
      </div>
    );
  }

  if (!metrics) return null;

  return (
    <>
      <style>{KEYFRAMES}</style>

      <div>
        {/* ── Hero ──────────────────────────────────────────────── */}
        <div style={{ marginBottom: 'var(--space-24)', ...anim(0) }}>
          <h1 className="type-hero" style={{ marginBottom: 'var(--space-6)', maxWidth: 800 }}>
            Good morning. Your active pipeline is currently sitting at{' '}
            <span style={{ color: 'var(--color-success)' }}>
              {formatCurrency(metrics.pipelineValue, metrics.currency)}
            </span>
            .
          </h1>
        </div>

        {/* ── KPI Cards ─────────────────────────────────────────── */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" style={{ marginBottom: 'var(--space-16)', ...anim(200) }}>
          {/* Trend badges removed — they were hardcoded ('+4%', '-2 days', '+12%')
              with no prior-period data behind them (audit P-01). Re-add per-card
              `trend`/`trendValue` only once the metrics endpoint returns a real
              comparison window. */}
          {([
            { title: 'Win Rate',       value: `${metrics.winRate}%` },
            { title: 'Active Deals',   value: metrics.activeDeals,                                     subtitle: 'In pipeline' },
            { title: 'Avg Velocity',   value: `${metrics.avgVelocity} days` },
            { title: 'Pipeline Value', value: formatCurrency(metrics.pipelineValue, metrics.currency) },
          ] as const).map((card, i) => (
            <div key={card.title} style={anim(220 + i * 60)}>
              <KpiCard {...(card as any)} />
            </div>
          ))}
        </div>

        {/* ── Leads by stage ────────────────────────────────────── */}
        <div style={{ marginBottom: 'var(--space-16)', ...anim(440) }}>
          <LeadStageChart />
        </div>

        {/* ── Pipeline Momentum ─────────────────────────────────── */}
        <div style={anim(480)}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 'var(--space-6)' }}>
            <h2 className="type-title">Pipeline Momentum</h2>
            <button className="btn btn-ghost" style={{ padding: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
              View all <ArrowRight size={14} />
            </button>
          </div>

          {pipelineDeals === 0 ? (
            <div style={{ padding: 'var(--space-8)', textAlign: 'center', color: 'var(--text-tertiary)', fontSize: 14, border: '1px solid var(--border-light)', borderRadius: 16 }}>
              No deals in the pipeline yet
            </div>
          ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
            {PIPELINE_STAGES.map((stage, i) => {
              const entry = stageMap.get(stage);
              const deals = entry?.count ?? 0;
              const val   = entry?.value ?? 0;
              const pct   = totalPipelineVal > 0 ? (val / totalPipelineVal) * 100 : 0;

              return (
                <div
                  key={stage}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 'var(--space-6)',
                    padding: 'var(--space-4) 0',
                    borderBottom: '1px solid var(--border-light)',
                    ...anim(540 + i * 60, 500),
                  }}
                >
                  {/* Stage label */}
                  <div style={{ width: 150, flexShrink: 0 }}>
                    <div className="type-ui" style={{ color: 'var(--text-primary)' }}>
                      {stage.replace('_', ' ')}
                    </div>
                    <div className="type-micro" style={{ color: 'var(--text-tertiary)' }}>
                      {deals} {deals === 1 ? 'deal' : 'deals'}
                    </div>
                  </div>

                  {/* Animated bar */}
                  <div style={{ flex: 1, height: 4, backgroundColor: 'var(--bg-muted)', borderRadius: 'var(--radius-full)', overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${pct}%`,
                        height: '100%',
                        backgroundColor: 'var(--color-info)',
                        borderRadius: 'var(--radius-full)',
                        transition: `width 0.9s cubic-bezier(0.22, 1, 0.36, 1) ${600 + i * 80}ms`,
                      }}
                    />
                  </div>

                  {/* Value */}
                  <div style={{ width: 90, textAlign: 'right', flexShrink: 0 }}>
                    <div className="type-ui" style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                      {fmtCompact(val)}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          )}
        </div>
      </div>
    </>
  );
};

const DashboardSkeleton: React.FC = () => (
  <div className="space-y-8">
    <div className="h-36 animate-pulse rounded-2xl bg-[var(--bg-muted)]" />
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {[...Array(4)].map((_, i) => (
        <div key={i} className="h-32 animate-pulse rounded-2xl bg-[var(--bg-muted)]" />
      ))}
    </div>
    <div className="h-48 animate-pulse rounded-2xl bg-[var(--bg-muted)]" />
  </div>
);

export default SalesDashboard;
