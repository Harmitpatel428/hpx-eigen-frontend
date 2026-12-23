import React, { Suspense } from 'react';
import { useAuth } from '../auth/context/AuthContext';
import { greeting } from '../domain/greeting';
import { NeedsAttention } from '../components/dashboard/NeedsAttention';

const SalesDashboard = React.lazy(() => import('../components/dashboard/SalesDashboard'));
const DocumentationDashboard = React.lazy(() => import('../components/dashboard/DocumentationDashboard'));
const ProcessDashboard = React.lazy(() => import('../components/dashboard/ProcessDashboard'));
const LeadStageChart = React.lazy(() => import('../components/dashboard/LeadStageChart'));

/**
 * A section shows when the user holds the permission its endpoint checks. Never choose by department:
 * its name says nothing about the role, and that mismatch is what used to answer 403 here.
 */
const SECTIONS = [
  { permission: 'opportunity:view', Section: SalesDashboard },
  { permission: 'doc:view', Section: DocumentationDashboard },
  { permission: 'process:view', Section: ProcessDashboard },
];

export const OverviewPage: React.FC = () => {
  const { permissions } = useAuth();
  const hello = greeting();
  const sections = SECTIONS.filter(s => permissions.can(s.permission));
  const canLeads = permissions.can('lead:view');
  // Lead viewers without the Sales section (e.g. Documentation Manager) still see their leads by stage.
  const leadsOnly = canLeads && !permissions.can('opportunity:view');

  return (
    <div className="overview-page max-w-[1400px]">
      <Suspense fallback={<div className="h-32 animate-pulse rounded-2xl bg-[var(--bg-muted)]" />}>
        {sections.map(({ permission, Section }, i) => (
          <Section key={permission} {...(i === 0 ? { greeting: hello, attention: <NeedsAttention /> } : {})} />
        ))}
        {sections.length === 0 && (
          <>
            <h1 className="overview-headline">{hello}.</h1>
            {canLeads
              ? <NeedsAttention />
              : <p className="type-body">Your role has no figures to show here yet. Ask your administrator to give it access to Sales, Documentation or Process.</p>}
          </>
        )}
        {leadsOnly && <LeadStageChart />}
      </Suspense>
    </div>
  );
};
