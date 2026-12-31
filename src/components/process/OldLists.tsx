/** Today's lists of a firm without the work on components, or with the old deadline rules. Every other firm gets ComponentBoard, and never downloads this. */
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { ChevronRight, FileText, Search, X } from 'lucide-react';
import { DebouncedSearch } from '../DebouncedSearch';
import { EmptyState, LoadingRows, NotLoaded } from '../EmptyState';
import { ProgressBar } from '../ui/ProgressBar';
import { DeadlineDates, STATE_WORDS } from './DeadlineDates';
import { ComponentStatusChip } from './PolicyComponentList';
import { myNote } from './StaffDates';
import { AcceptButton, CaseBadge, LastDays, Unavailable } from './CaseBits';
import { BUCKETS, UUID_RE, assignedName, type CaseActions } from './caseStatus';
import { STATES, componentState, dmy } from '../../domain/deadline';
import { processKeys, processService, type ProcessCounts, type ProcessQueue, type ProcessSummary } from '../../services/process.service';
import { type Bucket } from '../../services/component-board.service';
import { extractApiError } from '../../utils/extractApiError';
import { fractionFromStatuses } from '../../utils/componentProgress';
import type { ComponentProcessStatus, DocCase, MyComponentRow, NearestDeadline } from '../../types';

const MICRO: CSSProperties = { fontSize: 11, color: 'var(--text-tertiary)' };
// top: -32 cancels <main>'s 32px top padding so the header pins flush under the TopBar, as on /documentation.
const LIST_HEADER: CSSProperties = {
  gap: 12, padding: '6px 12px', position: 'sticky', top: -32, zIndex: 2,
  background: 'var(--bg-app)', borderBottom: '1px solid var(--border-medium)',
};

type CompFilter = '' | ComponentProcessStatus | 'BLOCKED';
const COMP_PILLS: { key: CompFilter; label: string; color: string; bg: string }[] = [
  { key: '',            label: 'All',         color: 'var(--text-primary)', bg: 'var(--bg-muted)' },
  { key: 'NOT_STARTED', label: 'Not started', color: '#475569', bg: 'rgba(71,85,105,0.1)' },
  { key: 'IN_PROGRESS', label: 'In progress', color: '#2563eb', bg: 'rgba(37,99,235,0.1)' },
  { key: 'COMPLETED',   label: 'Completed',   color: '#059669', bg: 'rgba(5,150,105,0.1)' },
  { key: 'BLOCKED',     label: 'Blocked',     color: '#dc2626', bg: 'rgba(220,38,38,0.1)' },
];
const isBlocked = (r: MyComponentRow) => r.requirementStatuses.includes('BLOCKED');

// caseId (from a ?caseId= link) only narrows rows the server already scoped to this user.
export function OldMine({ caseId, onClearCase, onOpen }: { caseId: string | null; onClearCase: () => void; onOpen: (selectionId: string) => void }) {
  const qc = useQueryClient();
  const [params] = useSearchParams();
  // ?status= comes from the Overview cards.
  const [filter, setFilter] = useState<CompFilter>(() => COMP_PILLS.find(p => p.key === params.get('status'))?.key ?? '');
  const [search, setSearch] = useState('');
  const { data, isLoading, isFetching, isError, error } = useQuery({
    queryKey: processKeys.myComponents(),
    queryFn: () => processService.listMyComponents(),
    staleTime: 15_000,
  });
  const { data: cal, error: noCal } = useQuery({ queryKey: processKeys.calendar(), queryFn: () => processService.officeCalendar(), staleTime: 300_000 });
  // The link usually announces a new assignment, which a cached list wouldn't have yet.
  useEffect(() => { if (caseId) void qc.invalidateQueries({ queryKey: processKeys.myComponents() }); }, [caseId, qc]);
  const all = useMemo(() => {
    const mine = (data ?? []).filter(r => caseId === null || r.case.id === caseId);
    if (!cal) return mine;
    // The riskiest first, finished ones last.
    const risk = (r: MyComponentRow) => r.case.frozen ? STATES.length : STATES.indexOf(componentState(r.deadline, cal, r.processStatus === 'COMPLETED', r.closing));
    return mine.sort((a, b) => risk(a) - risk(b) || (a.deadline?.actualDate ?? '').localeCompare(b.deadline?.actualDate ?? ''));
  }, [data, caseId, cal]);

  const count = (k: CompFilter) => k === '' ? all.length : k === 'BLOCKED' ? all.filter(isBlocked).length : all.filter(r => r.processStatus === k).length;
  const q = search.trim().toLowerCase();
  const rows = all.filter(r =>
    (filter === '' || (filter === 'BLOCKED' ? isBlocked(r) : r.processStatus === filter)) &&
    (!q || [r.case.company, r.case.caseNumber, r.policyName, r.componentName].some(v => v?.toLowerCase().includes(q))));

  // Shown in place of the rows; the search box and the pills stay where they are.
  const instead = isLoading || (all.length > 0 && !cal && !noCal) ? <LoadingRows rows={5} />
    : isError || (all.length > 0 && !cal) ? <p role="alert" style={{ fontSize: 13, color: 'var(--color-danger)', padding: '20px 12px' }}>Could not load your components: {extractApiError(error ?? noCal).message}</p>
    : all.length > 0 ? null
    : caseId === null ? <EmptyState title="Nothing assigned to you yet" />
    : isFetching && UUID_RE.test(caseId) ? <LoadingRows rows={5} />
    : <Unavailable actionLabel="Show all my components" onAction={onClearCase} />;
  const caseLabel = all[0]?.case.caseNumber ?? all[0]?.case.company ?? 'one case';

  return (
    <>
      <div className="sh-tools">
        <div className="sh-search">
          <Search size={14} />
          <input className="input" placeholder="Search components…" value={search} onChange={e => setSearch(e.target.value)} aria-label="Search components" />
        </div>
      </div>
      <div className="sh-pills">
        {COMP_PILLS.map(p => {
          const active = filter === p.key;
          const n = count(p.key);
          return (
            <button key={p.key} type="button" aria-pressed={active} onClick={() => setFilter(active ? '' : p.key)}
              className={`stage-pill${active ? ' stage-pill--active' : ''}`}
              style={active ? { color: p.color, background: p.bg, borderColor: p.color } : undefined}>
              <span className="stage-pill-dot" style={active ? { background: p.color, opacity: 1 } : undefined} />
              {p.label}
              {data && <span className="stage-pill-count">{n}</span>}
            </button>
          );
        })}
      </div>
      {instead ?? <>
      {caseId !== null && (
        <button type="button" className="btn btn-secondary" onClick={onClearCase} aria-label={`Show all cases (now: ${caseLabel})`}
          style={{ height: 24, padding: '0 10px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6, margin: '4px 12px 8px' }}>
          Case {caseLabel} <X size={12} aria-hidden="true" />
        </button>
      )}
      <div className="sm-hide dl-mine-grid" style={{ display: 'grid', ...LIST_HEADER }}>
        {['Case', 'Policy · Component', 'Status', 'Received', ''].map((h, i) => (
          <div key={i} style={{ fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.02em', color: 'var(--text-tertiary)' }}>{h}</div>
        ))}
      </div>
      {cal && rows.map(r => {
        const { received, total, blocked } = fractionFromStatuses(r.requirementStatuses);
        const ellipsis = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } as const;
        const note = myNote(r.holder, r.closing), called = `${r.componentName}, ${r.case.company || r.case.caseNumber || ''}`;
        return (
          <div key={r.selectionId} className="dense-row dl-mine" onClick={() => onOpen(r.selectionId)}>
            <div className="dl-mine-top dl-mine-grid">
              <div className="dl-mine-text" style={{ minWidth: 0 }}>
                <div title={r.case.company ?? undefined} style={{ fontWeight: 600, fontSize: 13, color: 'var(--text-primary)', ...ellipsis }}>{r.case.company || 'Company not set'}</div>
                {r.case.caseNumber && <div style={{ fontFamily: 'monospace', fontSize: 11, color: 'var(--text-tertiary)', ...ellipsis }}>{r.case.caseNumber}</div>}
              </div>
              <div className="dl-mine-text" style={{ minWidth: 0 }}>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', ...ellipsis }}>{r.policyName}</div>
                <button type="button" className="dl-mine-name" onClick={e => { e.stopPropagation(); onOpen(r.selectionId); }}>{r.componentName}</button>
              </div>
              <div><ComponentStatusChip status={r.processStatus} closing={r.closing} /></div>
              <div className="dl-mine-prog">
                {total === 0 ? <span style={MICRO}>No requirements</span>
                  : <ProgressBar pct={Math.round((received / total) * 100)} ready={received === total} label={`${received}/${total}`} ariaValueText={`${received} of ${total} requirements received`} />}
                {r.case.frozen && <div style={MICRO}>Case complete</div>}
              </div>
              <div className="dl-mine-act">
                {blocked > 0 && <span role="img" aria-label={`${blocked} blocked`} style={{ fontSize: 12, fontWeight: 600, color: 'var(--color-danger)' }}>⚠ {blocked}</span>}
                {r.holder && !r.holder.accepted && <AcceptButton small selectionId={r.selectionId} label={`I have it: ${called}`} />}
                <ChevronRight size={14} style={{ color: 'var(--text-tertiary)' }} />
              </div>
            </div>
            <DeadlineDates deadline={r.deadline} cal={cal} done={r.processStatus === 'COMPLETED' || r.case.frozen} closing={r.closing} />
                        {note && <p className="dl-mine-note">{note}</p>}
          </div>
        );
      })}
      </>}
    </>
  );
}

function initials(first: string, last: string) {
  return `${first[0] ?? ''}${last[0] ?? ''}`.toUpperCase();
}
function Avatar({ first, last }: { first: string; last: string }) {
  return (
    <div style={{
      width: 22, height: 22, borderRadius: 4, flexShrink: 0,
      background: 'linear-gradient(135deg,#1e293b 0%,#334155 100%)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontSize: 9, fontWeight: 700, color: '#fff', letterSpacing: '0.02em',
    }}>
      {initials(first, last)}
    </div>
  );
}

const CASE_GRID = 'minmax(200px,1.8fr) minmax(130px,1fr) minmax(120px,1fr) 160px';
const CASE_GRID_NEAREST = 'minmax(200px,1.8fr) minmax(130px,.8fr) minmax(110px,.8fr) minmax(190px,1.4fr) 160px';

/** How the nearest open component stands, then the date that matters next, always by name. */
function Nearest({ near: n }: { near: NearestDeadline | null }) {
  if (!n) return <div className="dl-near" data-testid="nearest"><span>No open component</span></div>;
  const [label, tone] = STATE_WORDS[n.state];
  const date = !n.actualDate ? 'No Actual Date' : n.proposedDate && (n.state === 'NOT_DUE' || n.state === 'DUE_SOON') ? `Proposed Date ${dmy(n.proposedDate)}` : `Actual Date ${dmy(n.actualDate)}`;
  return <div className="dl-near" data-testid="nearest"><div><b className={`dl-${tone}`}>{label}</b> · {n.componentName}</div><span>{date}{n.more > 0 && ` · ${n.more} more open`}</span></div>;
}

function CaseRow({ docCase, onOpen, actions }: { docCase: DocCase; onOpen: () => void; actions: ReactNode }) {
  return (
    <div className="dense-row sm-wrap" onClick={onOpen}
      style={{
        display: 'grid', gridTemplateColumns: docCase.nearest !== undefined ? CASE_GRID_NEAREST : CASE_GRID, alignItems: 'center', gap: 12,
        cursor: 'pointer', padding: '8px 12px', borderBottom: '1px solid var(--border-light)',
      }}>
      <div className="sm-name" style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
        <Avatar first={docCase.lead.firstName} last={docCase.lead.lastName} />
        <div style={{ minWidth: 0 }}>
          <div title={docCase.lead.company ?? undefined} style={{ fontWeight: 600, fontSize: 13, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {docCase.lead.company || 'Company not set'}
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-tertiary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {docCase.lead.firstName} {docCase.lead.lastName}{docCase.caseNumber ? ` · ${docCase.caseNumber}` : ''}
          </div>
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center' }}><CaseBadge status={docCase.status} /></div>
      <div style={{ fontSize: 12, color: 'var(--text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
        {assignedName(docCase)}
      </div>
      {docCase.nearest !== undefined && <Nearest near={docCase.nearest} />}
      <div onClick={e => e.stopPropagation()} style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 6, marginLeft: 'auto' }}>
        {actions}
        <ChevronRight size={14} style={{ color: 'var(--text-tertiary)', flexShrink: 0 }} />
      </div>
    </div>
  );
}

/** Accept, Return and Complete, on the row of the case. */
function RowActions({ of: c, can }: { of: DocCase; can: CaseActions }) {
  // A Process-completed case keeps status TRANSFERRED_TO_PROCESS; show its state, not actions.
  if (c.processHandoffState === 'COMPLETED') {
    return (
      <span style={{
        display: 'inline-block', padding: '2px 6px', borderRadius: 3, fontSize: 10, fontWeight: 600,
        background: 'rgba(5,150,105,0.1)', color: '#059669', textTransform: 'uppercase', letterSpacing: '0.02em',
      }}>
        Process complete
      </span>
    );
  }
  // Accept/Return are only valid while the case is still pending Process review (server precondition);
  // once accepted (TRANSFERRED_TO_PROCESS), the Manager-only Complete action applies instead.
  const pending = c.status === 'PENDING_PROCESS_REVIEW';
  const acceptedOwned = c.status === 'TRANSFERRED_TO_PROCESS' && c.processHandoffState === 'ACCEPTED';
  if (!pending && !acceptedOwned) return null;
  return (
    <>
      {can.accept && pending && (
        <button type="button" className="btn btn-primary" style={{ height: 24, paddingInline: 10, fontSize: 12 }}
          disabled={can.busy} onClick={() => can.onAccept(c.id)}>
          Accept
        </button>
      )}
      {can.return && pending && (
        <button type="button" className="btn btn-ghost" style={{ height: 24, paddingInline: 10, fontSize: 12 }}
          onClick={() => can.onReturn(c)}>
          Return
        </button>
      )}
      {can.complete && acceptedOwned && (
        <button type="button" className="btn btn-primary" style={{ height: 24, paddingInline: 10, fontSize: 12 }}
          disabled={can.busy} onClick={() => can.onComplete(c.id)}>
          Complete
        </button>
      )}
    </>
  );
}

export function OldCases({ queue: { data: queue, isLoading, isError, error, refetch }, counts, report, bucket, search, onBucket, onSearch, onOpen, can }: {
  queue: UseQueryResult<ProcessQueue>; counts?: ProcessCounts; report?: ProcessSummary; bucket?: Bucket; search: string; onBucket: (b?: Bucket) => void; onSearch: (text: string) => void; onOpen: (caseId: string) => void; can: CaseActions;
}) {
  const cases = queue?.cases ?? [], nearest = !!queue?.deadlines;
  return (
    <>
      <div className="sh-tools">
        <div className="sh-search">
          <Search size={14} />
          <DebouncedSearch label="Search process cases" placeholder="Search cases…" initial={search} onSearch={onSearch} />
        </div>
      </div>
      <div className="sh-pills">
        {BUCKETS.map(pill => {
          const active = bucket === pill.key, count = pill.key && counts?.[pill.key];
          return (
            <button key={pill.label} type="button" aria-pressed={active} onClick={() => onBucket(active ? undefined : pill.key)} className={`stage-pill${active ? ' stage-pill--active' : ''}`}
              style={active ? { color: pill.color, background: pill.bg, borderColor: pill.color } : undefined}>
              <span className="stage-pill-dot" style={active ? { background: pill.color, opacity: 1 } : undefined} />
              {pill.key ? pill.label : 'All Cases'}
              {count !== undefined && <span className="stage-pill-count">{count}</span>}
            </button>
          );
        })}
      </div>
      <LastDays of={report} />
      <div className="sm-hide" style={{ display: 'grid', gridTemplateColumns: nearest ? CASE_GRID_NEAREST : CASE_GRID, ...LIST_HEADER }}>
        {['Lead', 'Status', 'Assigned', ...(nearest ? ['Nearest deadline'] : []), ''].map((h, i, all) => (
          <div key={i} style={{ fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.02em', color: 'var(--text-tertiary)', textAlign: i === all.length - 1 ? 'right' : 'left' }}>{h}</div>
        ))}
      </div>
      {isLoading ? <LoadingRows rows={8} height={34} />
        : isError && !queue ? <NotLoaded what="cases" error={error} again={() => void refetch()} />
        : cases.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '60px 0', color: 'var(--text-tertiary)' }}>
            <FileText size={40} style={{ margin: '0 auto 12px', opacity: 0.3 }} />
            <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 6 }}>No cases</div>
            <div style={{ fontSize: 13 }}>{search ? 'No cases match your search' : 'Cases handed over by Documentation appear here'}</div>
          </div>
        ) : cases.map(c => <CaseRow key={c.id} docCase={c} onOpen={() => onOpen(c.id)} actions={<RowActions of={c} can={can} />} />)}
    </>
  );
}
