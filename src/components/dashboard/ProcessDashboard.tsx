import React from 'react';
import { useDashboardMetrics } from '../../hooks/useDashboardMetrics';
import { KpiCard } from './KpiCard';
import type { ProcessMetrics } from '../../hooks/useDashboardMetrics';

const KEYFRAMES = `
  @keyframes pd-fadeUp {
    from { opacity: 0; transform: translateY(24px); }
    to   { opacity: 1; transform: translateY(0); }
  }
`;

function anim(delay = 0, duration = 600): React.CSSProperties {
  return {
    animation: `pd-fadeUp ${duration}ms cubic-bezier(0.22, 1, 0.36, 1) ${delay}ms both`,
  };
}

export const ProcessDashboard: React.FC = () => {
  const { data: metrics, isLoading, error } = useDashboardMetrics<ProcessMetrics>();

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

      <div className="space-y-8">
        {/* Hero — July 22 editorial style */}
        <div style={anim(0)}>
          <h1 className="type-hero" style={{ marginBottom: 'var(--space-6)', maxWidth: 800 }}>
            Process operations overview.{' '}
            <span style={{ color: 'var(--color-info)' }}>
              {metrics.activeTasks} active tasks
            </span>{' '}
            in queue.
          </h1>

          <div style={{ display: 'flex', gap: 'var(--space-8)', ...anim(100, 500) }}>
            <div>
              <div className="type-micro" style={{ marginBottom: 'var(--space-1)' }}>Completion Rate</div>
              <div className="type-h2">{metrics.completionRate}%</div>
            </div>
            <div>
              <div className="type-micro" style={{ marginBottom: 'var(--space-1)' }}>Avg Processing</div>
              <div className="type-h2">{metrics.avgProcessingTime} {metrics.unit}</div>
            </div>
            <div>
              <div className="type-micro" style={{ marginBottom: 'var(--space-1)' }}>Pending Verifications</div>
              <div className="type-h2">{metrics.pendingVerifications}</div>
            </div>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { title: 'Active Tasks',         value: metrics.activeTasks,                                subtitle: 'In progress',    accent: 'blue'  as const },
            { title: 'Completion Rate',       value: `${metrics.completionRate}%`,                       accent: 'blue'  as const },
            { title: 'Avg Processing',        value: `${metrics.avgProcessingTime} ${metrics.unit}`,     accent: 'blue'  as const },
            { title: 'Pending Verifications', value: metrics.pendingVerifications,                        subtitle: 'High priority', accent: 'amber' as const },
          ].map((card, i) => (
            <div key={card.title} style={anim(220 + i * 60)}>
              <KpiCard {...card} />
            </div>
          ))}
        </div>
      </div>
    </>
  );
};

const DashboardSkeleton: React.FC = () => (
  <div className="space-y-8">
    <div className="h-32 animate-pulse rounded-2xl bg-[var(--bg-muted)]" />
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {[...Array(4)].map((_, i) => (
        <div key={i} className="h-32 animate-pulse rounded-2xl bg-[var(--bg-muted)]" />
      ))}
    </div>
  </div>
);

export default ProcessDashboard;
