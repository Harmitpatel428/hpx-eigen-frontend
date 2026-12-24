import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/context/AuthContext';
import { ClientLine } from '../components/dashboard/ClientLine';
import { ClientPortalRow, DocumentationDashboard } from '../components/dashboard/DocumentationDashboard';
import { LeadStageCounts } from '../components/dashboard/LeadStageCounts';
import { NeedsAttention } from '../components/dashboard/NeedsAttention';
import { LoadError } from '../components/dashboard/OverviewSection';
import { ProcessDashboard } from '../components/dashboard/ProcessDashboard';
import { SalesDashboard } from '../components/dashboard/SalesDashboard';
import { greeting } from '../domain/greeting';
import { dueText, hasValue, plural, recordPath, useClientLine, type ClientLineData, type LineDept, type LineView } from '../hooks/useClientLine';
import { useDashboardMetrics } from '../hooks/useDashboardMetrics';
import { formatCurrency } from '../utils/crm';

/**
 * Everything here shows when the user holds the permission its endpoint checks. Never choose by department:
 * its name says nothing about the role, and that mismatch is what used to answer 403 here.
 */
const LINE: { dept: LineDept; permission: string }[] = [
  { dept: 'Sales', permission: 'lead:view' }, { dept: 'Documentation', permission: 'doc:view' }, { dept: 'Process', permission: 'process:view' },
];

/** Who comes first: one true sentence, and the way to them. */
interface First { sentence?: React.ReactNode; detail?: string; to?: string; action?: string }
type Metrics = Pick<ReturnType<typeof useDashboardMetrics>, 'data' | 'isPending'>;
interface Views { view: LineView; onView?: (v: LineView) => void }

const DAY = 86_400_000;
const indianDay = (t: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(t);
const whenDue = (next: { due: string; dateOnly: boolean }) => {
  const day = indianDay(Date.parse(next.due));
  return day === indianDay(Date.now()) ? 'due today' : day === indianDay(Date.now() + DAY) ? 'due tomorrow' : `due on ${dueText(next)}`;
};

/** A coloured figure in the sentence. Where the line can show it, pressing it does. */
const Fact: React.FC<Views & { shows: LineView; children: React.ReactNode }> = ({ shows, view, onView, children }) => {
  const tone = shows === 'value' ? 'is-money' : 'is-late';
  return onView
    ? <button type="button" className={`fact ${tone}`} aria-pressed={view === shows} title={shows === 'value' ? 'Show where it sits on the line' : 'Show who is waiting on the line'} onClick={() => onView(shows)}>{children}</button>
    : <span className={`fact ${tone}`}>{children}</span>;
};

function whoFirst(d: ClientLineData, views: Views, canAdd: boolean): First {
  const first = d.overdue.items[0];
  if (first) {
    const more = d.overdue.total - 1;
    return {
      sentence: <>{first.name} has waited <Fact shows="waiting" {...views}>{plural(first.daysLate, 'day')}</Fact>.</>,
      detail: `The follow-up was due ${dueText(first)}.${more > 0 ? ` ${more.toLocaleString('en-IN')} more ${more === 1 ? 'is' : 'are'} overdue.` : ' No other is overdue.'}`,
      to: recordPath(first.dept, first.clientId, first.caseId), action: 'Open client',
    };
  }
  const next = d.nextUp ?? d.clients.filter(c => c.next).sort((a, b) => Date.parse(a.next!.due) - Date.parse(b.next!.due))[0];
  if (next) return {
    sentence: `${next.name} is next, ${whenDue(next.next!)}.`, detail: 'No follow-up is overdue',
    to: recordPath(next.dept, next.id, next.caseId), action: 'Open client',
  };
  if (d.total > 0) return { sentence: `No follow-up is planned for your ${plural(d.total, 'client')}.`, detail: 'Open a client to plan the next step' };
  return canAdd ? { detail: 'A client appears here once you add a lead', to: '/leads', action: 'Go to Sales' } : { detail: 'A client appears here once one is assigned to you' };
}

/** Never ₹0 for a missing value: deals without one are counted instead. */
const PipelineSentence: React.FC<Views & { metrics: Metrics }> = ({ metrics: { data: m, isPending }, ...views }) => {
  // While it loads the sentence already takes its room, unseen, so nothing under it moves when it arrives.
  if (!m) return isPending ? <span className="invisible"> Your active pipeline is currently sitting at ₹10,00,000.</span> : null;
  if (m.activeDeals === 0) return <> Your active pipeline is empty.</>;
  return <> Your active pipeline is currently sitting at {m.pipelineValue > 0 ? <Fact shows="value" {...views}>{formatCurrency(m.pipelineValue, m.currency)}</Fact> : plural(m.activeDeals, 'deal')}.</>;
};

/** What the total alone does not say: how much of it is waiting, and what it leaves out. */
const PipelineNote: React.FC<{ metrics: Metrics; late: number }> = ({ metrics: { data: m }, late }) => {
  if (!m || m.activeDeals === 0) return null;
  if (m.pipelineValue === 0) return <p>{m.activeDeals === 1 ? 'The deal has' : `The ${m.activeDeals.toLocaleString('en-IN')} deals have`} no value yet. <Link to="/leads?deal=no_value">Add {m.activeDeals === 1 ? 'one' : 'values'}</Link></p>;
  return late > 0 ? <p><span className="is-money">{formatCurrency(late, m.currency)}</span> of the pipeline is with late clients.</p> : null;
};

interface HeadlineProps extends Views { first?: First; valueLate?: number }
const Headline: React.FC<HeadlineProps & { metrics?: Metrics }> = ({ first, metrics, valueLate = 0, ...views }) => (
  <header className={metrics ? 'overview-lead has-pipeline' : 'overview-lead'} aria-busy={!first}>
    <h1 className="overview-headline">
      <span>{greeting()}.{metrics && <PipelineSentence metrics={metrics} {...views} />}</span>
      {first?.sentence && <span>{first.sentence}</span>}
    </h1>
    {first && (
      <div className="overview-next">
        {first.to && <Link to={first.to} className="btn btn-primary">{first.action}</Link>}
        {first.detail && <p>{first.detail}</p>}
        {metrics && <PipelineNote metrics={metrics} late={valueLate} />}
      </div>
    )}
  </header>
);
/** With the pipeline figures: one request for the sentence and its note. */
const PipelineHeadline: React.FC<HeadlineProps> = props => <Headline {...props} metrics={useDashboardMetrics()} />;

/** The sentence and the line it describes. The chosen view lives here, so changing it leaves the rest of the page alone. */
const Lead: React.FC<{ data?: ClientLineData; departments: LineDept[]; done: unknown; pipeline: boolean; canAdd: boolean }> = ({ data, departments, done, pipeline, canAdd }) => {
  const [chosen, setView] = useState<LineView>('waiting');
  const canSwitch = hasValue(data);
  const view = canSwitch ? chosen : 'waiting';
  const views = { view, onView: canSwitch ? setView : undefined };
  const stir = useMemo(() => [done, view], [done, view]);
  const Top = pipeline ? PipelineHeadline : Headline;
  return (
    <>
      <Top {...views} valueLate={data?.valueLate} first={data && whoFirst(data, views, canAdd)} />
      <ClientLine data={data} departments={departments} view={view} onView={setView} stir={stir} />
    </>
  );
};

export const OverviewPage: React.FC = () => {
  const { permissions } = useAuth();
  const departments = LINE.filter(l => permissions.can(l.permission)).map(l => l.dept);
  const hasLine = departments.length > 0;
  const canSales = permissions.can('opportunity:view'), canDocs = permissions.can('doc:view'), canProcess = permissions.can('process:view');
  const { query, data, done, markDone } = useClientLine(hasLine);

  if (!hasLine && !canSales) return (
    <div className="overview-page">
      <Headline view="waiting" first={{}} />
      <p className="type-body">Your role has no figures to show here yet. Ask your administrator to give it access to Sales, Documentation or Process.</p>
    </div>
  );

  return (
    <div className="overview-page">
      {!hasLine ? <PipelineHeadline view="waiting" first={{ to: '/leads?deal=open', action: 'See open deals' }} /> : query.isError && !data ? (
        <>
          {canSales ? <PipelineHeadline view="waiting" first={{}} /> : <Headline view="waiting" first={{}} />}
          <LoadError what="your clients and overdue follow-ups" onRetry={() => { void query.refetch(); }} />
        </>
      ) : (
        <>
          <Lead data={data} departments={departments} done={done} pipeline={canSales} canAdd={permissions.can('lead:create')} />
          {data && <NeedsAttention data={data} onDone={markDone} />}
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
