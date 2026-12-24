import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/context/AuthContext';
import { ClientLine } from '../components/dashboard/ClientLine';
import { ClientPortalRow, DocumentationDashboard } from '../components/dashboard/DocumentationDashboard';
import { LeadStageCounts } from '../components/dashboard/LeadStageCounts';
import { NeedsAttention } from '../components/dashboard/NeedsAttention';
import { LoadError } from '../components/dashboard/OverviewSection';
import { ProcessDashboard } from '../components/dashboard/ProcessDashboard';
import { SalesDashboard } from '../components/dashboard/SalesDashboard';
import { daysLateText, dueText, plural, recordPath, useClientLine, type ClientLineData, type LineDept } from '../hooks/useClientLine';
import { useDashboardMetrics } from '../hooks/useDashboardMetrics';
import { formatCurrency } from '../utils/crm';

/**
 * Everything here shows when the user holds the permission its endpoint checks. Never choose by department:
 * its name says nothing about the role, and that mismatch is what used to answer 403 here.
 */
const LINE: { dept: LineDept; permission: string }[] = [
  { dept: 'Sales', permission: 'lead:view' }, { dept: 'Documentation', permission: 'doc:view' }, { dept: 'Process', permission: 'process:view' },
];

/** The first thing the page says: one true sentence about whoever comes first, and the way to them. */
interface Lead { sentence: React.ReactNode; detail?: string; to?: string; action?: string }

const DAY = 86_400_000;
const indianDay = (t: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(t);
const whenDue = (next: { due: string; dateOnly: boolean }) => {
  const day = indianDay(Date.parse(next.due));
  return day === indianDay(Date.now()) ? 'due today' : day === indianDay(Date.now() + DAY) ? 'due tomorrow' : `due on ${dueText(next)}`;
};

function lead(d: ClientLineData, canAdd: boolean): Lead {
  const first = d.overdue.items[0];
  if (first) {
    const more = d.overdue.total - 1;
    return {
      sentence: <>The <span className="whitespace-nowrap">follow-up</span> with {first.name} is <span className="is-late">{daysLateText(first.daysLate)}</span></>,
      detail: `Due ${dueText(first)}.${more > 0 ? ` ${more.toLocaleString('en-IN')} more ${more === 1 ? 'follow-up is' : 'follow-ups are'} overdue.` : ' No other follow-up is overdue.'}`,
      to: recordPath(first.dept, first.clientId, first.caseId), action: 'Open client',
    };
  }
  const next = d.nextUp ?? d.clients.filter(c => c.next).sort((a, b) => Date.parse(a.next!.due) - Date.parse(b.next!.due))[0];
  if (next) return {
    sentence: <>The next <span className="whitespace-nowrap">follow-up,</span> with {next.name}, is {whenDue(next.next!)}</>, detail: 'No follow-up is overdue',
    to: recordPath(next.dept, next.id, next.caseId), action: 'Open client',
  };
  if (d.total > 0) return { sentence: `No follow-up is planned for your ${plural(d.total, 'client')}`, detail: 'Open a client to plan the next step' };
  return { sentence: 'No clients in progress', ...(canAdd ? { detail: 'A client appears here once you add a lead', to: '/leads', action: 'Go to Sales' } : { detail: 'A client appears here once one is assigned to you' }) };
}

const Headline: React.FC<{ lead?: Lead }> = ({ lead: l }) => (
  <header className="overview-lead" aria-busy={!l}>
    <h1 className="overview-headline">{l?.sentence ?? <span className="sr-only">Overview is loading</span>}</h1>
    {l && (l.detail || l.to) && (
      <div className="overview-next">
        {l.to && <Link to={l.to} className="btn btn-primary">{l.action}</Link>}
        {l.detail && <p>{l.detail}</p>}
      </div>
    )}
  </header>
);

/** Sales figures without any client list: the sentence comes from the figures. */
const FiguresHeadline: React.FC = () => {
  const { data: m, isError } = useDashboardMetrics();
  if (isError) return <Headline lead={{ sentence: 'Overview' }} />;
  if (!m) return <Headline />;
  const deals = plural(m.activeDeals, 'open deal');
  const is = m.activeDeals === 1 ? 'is' : 'are';
  return <Headline lead={{
    sentence: m.activeDeals === 0 ? 'No open deals'
      : m.pipelineValue > 0 ? <>{deals} {is} worth <span className="is-money">{formatCurrency(m.pipelineValue, m.currency)}</span></>
        : `${deals}, ${m.activeDeals === 1 ? 'without a value' : 'none with a value yet'}`,
    detail: m.pipelineValue > 0 && m.dealsWithoutValue > 0 ? `${plural(m.dealsWithoutValue, 'more deal')} ${m.dealsWithoutValue === 1 ? 'has' : 'have'} no value` : undefined,
    to: '/leads?deal=open', action: 'See open deals',
  }} />;
};

export const OverviewPage: React.FC = () => {
  const { permissions } = useAuth();
  const departments = LINE.filter(l => permissions.can(l.permission)).map(l => l.dept);
  const hasLine = departments.length > 0;
  const canSales = permissions.can('opportunity:view'), canDocs = permissions.can('doc:view'), canProcess = permissions.can('process:view');
  const { query, data, done, markDone } = useClientLine(hasLine);

  if (!hasLine && !canSales) return (
    <div className="overview-page">
      <Headline lead={{ sentence: 'Nothing to show here yet' }} />
      <p className="type-body">Your role has no figures to show here yet. Ask your administrator to give it access to Sales, Documentation or Process.</p>
    </div>
  );

  return (
    <div className="overview-page">
      {!hasLine ? <FiguresHeadline /> : query.isError && !data ? (
        <>
          <Headline lead={{ sentence: 'Overview' }} />
          <LoadError what="your clients and overdue follow-ups" onRetry={() => { void query.refetch(); }} />
        </>
      ) : (
        <>
          <Headline lead={data && lead(data, permissions.can('lead:create'))} />
          <ClientLine data={data} departments={departments} stir={done} />
          {data && <NeedsAttention overdue={data.overdue} onDone={markDone} />}
        </>
      )}
      {/* Requested at once, shown once the list above has its height, so nothing jumps under the pointer. */}
      <div className="strips" hidden={hasLine && query.isPending}>
        {canSales && <SalesDashboard />}
        {/* Lead viewers without the Sales figures (e.g. Documentation Manager) still see their leads by stage. */}
        {!canSales && permissions.can('lead:view') && <LeadStageCounts />}
        {canDocs && <DocumentationDashboard />}
        {canProcess && <ProcessDashboard />}
        {canDocs && <ClientPortalRow />}
      </div>
    </div>
  );
};
