/** Process > Cases, My components and Tracking: one line for each component, so none hides behind its company. */
import { useEffect, lazy, memo, useRef, useState, type ReactNode } from 'react';
import { keepPreviousData, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { Search, X } from 'lucide-react';
import { Later } from '../../loading/Later';
import { DebouncedSearch } from '../DebouncedSearch';
import { EmptyState, LoadingRows, NotLoaded } from '../EmptyState';
import { invalidateComponentData, type ProcessCounts, type ProcessSummary } from '../../services/process.service';
import { boardKeys, boardService, type Board, type BoardCase, type BoardPart, type BoardSort, type BoardState, type OldLists, type OwnFilter } from '../../services/component-board.service';
import { plural } from '../../domain/due';
import { AssignComponentModal } from './panels';
import { LastDays, Unavailable } from './CaseBits';
import { BUCKETS, UUID_RE } from './caseStatus';
import { ActionButton, Pill, useStatusWindow } from './ComponentWork';
import { DueLine, StatusTags, stageLine, statusName } from './DueLine';
import { ALL, STATE_LABELS, isNarrowed, paramsOf, type Ask } from './ask';
import './component-board.css';

const FilterWindows = lazy(() => import('./FilterWindows').then(m => ({ default: m.FilterWindows })));
export type FilterWindow = { what: 'edit'; filter?: OwnFilter } | { what: 'arrange' };

/** While the next answer is on its way the lines of the same list stay, paler. */
export function useBoard(ask: Ask, mine: boolean, caseId: string | undefined, enabled: boolean) {
  const params = paramsOf(ask, mine, caseId);
  return useQuery<Board | OldLists>({
    queryKey: boardKeys.board(params), queryFn: () => boardService.board(params), staleTime: 15_000, enabled,
    placeholderData: (last, q) => { const was = q?.queryKey[1] as typeof params | undefined; return was?.mine === params.mine && was?.caseId === caseId ? keepPreviousData(last) : undefined; },
  });
}

const GROUPS = ['Overdue', 'Due in 7 days', 'Nobody assigned', 'Needs dates', 'Waiting for the case', 'On track', 'Completed', 'All components done, case still open'];
/** Why nobody can work on it yet. */
const WAITS: Record<string, string> = { PENDING_PROCESS_REVIEW: 'Case not accepted yet', RETURNED_TO_DOCUMENTATION: 'With Documentation' };
const works = (r: BoardPart) => r.case.status === 'TRANSFERRED_TO_PROCESS' && r.case.state === 'ACCEPTED' && r.processStatus !== 'COMPLETED';

/** ponytail: looks at this page's lines only, so a pair split over two pages stays bare; a flag from the server would end that. */
const twins = (rows: (BoardPart | BoardCase)[], r: BoardPart | BoardCase) => !!r.selectionId && rows.some(o => o !== r && o.selectionId && o.case.id === r.case.id && o.componentName === r.componentName);

type Act = (what: 'case' | 'open' | 'assign' | 'dates' | 'change', r: BoardPart | BoardCase) => void;

/** One line: what is missing is a button in its own place, and the status is its own button. Nothing is said twice. */
const Line = memo(function Line({ r, mine, canAssign, twin, act }: { r: BoardPart | BoardCase; mine: boolean; canAssign: boolean; /** Its case has another of the same name. */ twin: boolean; act: Act }) {
  const company = r.case.company || 'Company not set', part = r.selectionId !== undefined ? r : null, owner = r.selectionId === undefined && r.owner, on = !!part && works(part);
  const waits = WAITS[r.case.status] ?? (part && r.group === 4 ? 'Case not accepted yet' : undefined), name = `${part?.componentName ?? 'case'}, ${company}`, who = part?.assignee, has = !!who && !who.left;
  const button = (what: Parameters<Act>[0], label: string) => <button type="button" className="btn btn-secondary" aria-label={`${label}: ${name}`} onClick={() => act(what, r)}>{label}</button>;
  const changes = on && !!part?.canChangeStatus && (has || !canAssign || !!part.status), starts = on && !!who && !part!.canChangeStatus && part!.processStatus === 'NOT_STARTED';
  return (
    <div className="ct-row" data-testid="board-row" data-id={r.selectionId}>
      <div className="c-part">{part ? <><button type="button" className="cs-open ct-part" onClick={() => act('open', r)}>{part.componentName}</button>{twin && <span className="cs-small"> {part.policyName}</span>}</> : <span className="cs-small">No components on this case</span>}</div>
      <div className="c-co"><button type="button" className="cs-open ct-co" onClick={() => act('case', r)}>{company}</button></div>
      {!mine && (
        <div className="c-who">
          {!part ? owner && <span className="cs-small">Case owner: {owner.name}</span>
            : on && canAssign && !has ? <>{who && <div className="cs-small cs-late">{who.name} has left</div>}{button('assign', who ? 'Reassign' : 'Assign')}</>
            : on && canAssign ? <button type="button" className="ct-who" aria-label={`Reassign ${name}, now with ${who!.name}`} onClick={() => act('assign', r)}>{who!.name}</button>
            : who ? <>{who.name}{on && who.left && <span className="cs-small cs-late"> has left</span>}</> : on && <span className="ct-nobody">Nobody</span>}
        </div>
      )}
      <div className="c-due">
        {on && !part!.deadline && (canAssign || !has) ? has && button('dates', 'Set dates')
          : (part || waits || r.group === 6) && <DueLine show="cells" waits={waits} part={{ processStatus: part?.processStatus, deadline: part?.deadline, result: part?.result, closed: r.case.state === 'COMPLETED' }} setsDates={canAssign} />}
      </div>
      <div className="c-status">
        {part?.status ? <>{changes ? <button type="button" className="ct-who" aria-label={`Change status: ${name}, now ${part.status.name}`} onClick={() => act('change', r)}>{part.status.name}</button> : <span>{part.status.name}</span>}<StatusTags part={part} />{part.status.stage === 'CLAIM' && <span className="cs-small">{stageLine(part)}</span>}</>
          : changes ? <button type="button" className="ct-who ct-set" aria-label={`Choose status: ${name}`} onClick={() => act('change', r)}>Choose status</button>
          : starts ? <ActionButton selectionId={part!.selectionId} action="start" name={name} />
          : on && (who || !canAssign) && <span>{statusName(part!)}</span>}
        {part && part.papers.blocked > 0 && <span className="cs-tag" data-tone="bad">{plural(part.papers.blocked, 'paper')} blocked</span>}
        {mine && on && part!.usualNext && <span className="cs-small">Usual next: {part!.usualNext}</span>}
        {(r.group === 4 || r.group === 7) && !mine && button('case', 'Open case')}
      </div>
    </div>
  );
});

export function ComponentBoard({ of: { data, isLoading, isPlaceholderData, error, refetch }, ask, onAsk, mine = false, tracking, canAssign, cases, report, link, onOpenCase, onOpenComponent }: {
  of: UseQueryResult<Board | OldLists>; ask: Ask; onAsk: (a: Ask) => void;
  /** Only the reader's own. */ mine?: boolean;
  /** Under Tracking: no pills, and a way back to its figures. */ tracking?: () => void;
  canAssign: boolean; /** Of the whole queue, for the pills over cases. */ cases?: ProcessCounts; report?: ProcessSummary;
  /** ?caseId=: one case only. */ link?: { caseId: string; onClear: () => void };
  onOpenCase?: (caseId: string) => void; onOpenComponent: (selectionId: string) => void;
}) {
  const qc = useQueryClient(), [win, openWindow] = useStatusWindow(), top = useRef<HTMLDivElement>(null);
  const [assigning, setAssigning] = useState<BoardPart | null>(null), [filters, setFilters] = useState<FilterWindow | null>(null);
  const [typed, setTyped] = useState(0); // another number empties the search box
  const board = data && !data.oldLists ? data as Board : undefined, c = board?.counts;
  const change = (p: Partial<Ask>) => onAsk({ ...ask, page: 1, ...p });
  const clear = () => { setTyped(n => n + 1); if (tracking) tracking(); else onAsk({ ...ALL, sort: ask.sort }); };
  const search = (text: string) => { if (text !== ask.search) change({ search: text }); };

  const latest = useRef<Act>(() => {}), acted = useRef<string>(undefined);
  latest.current = (what, r) => {
    acted.current = r.selectionId;
    if (what === 'case') return onOpenCase ? onOpenCase(r.case.id) : r.selectionId && onOpenComponent(r.selectionId);
    if (!r.selectionId) return;
    if (what === 'open') onOpenComponent(r.selectionId);
    else if (what === 'assign') setAssigning(r);
    else openWindow(what, { selectionId: r.selectionId, about: [r.componentName, r.case.company, r.case.caseNumber].filter(Boolean).join(' · '), assigneeId: r.assignee?.id, deadline: r.deadline });
  };
  const [act] = useState<Act>(() => (...to: Parameters<Act>) => latest.current(...to));

  // Its button goes when the work is done: the keyboard then stays on the same line, or at the top of the list where the line has left the page.
  useEffect(() => {
    if (!acted.current || document.activeElement !== document.body) return;
    (top.current?.querySelector<HTMLElement>(`[data-id="${acted.current}"] .ct-part`) ?? top.current)?.focus({ preventScroll: true }); acted.current = undefined;
  }, [board]);

  const undated = canAssign ? 'Needs dates' : 'Waiting for dates', label = (s: BoardState) => (s === 'undated' ? undated : STATE_LABELS[s]);
  const own = board?.filters.find(f => f.id === ask.filterId);
  const statePill = (s: BoardState | undefined, n?: number, text = s && label(s)) => <Pill key={s ?? ''} on={ask.state === s} label={text!} count={n} late={s === 'late'} onClick={() => change({ state: ask.state === s ? undefined : s })} />;
  const shown: (BoardState | undefined)[] = mine ? [undefined, 'late', 'today', 'week', 'undated', 'blocked', 'done'] : ['late', 'nobody', 'undated'];
  const statePills = <div className="sh-pills ct-line"><span className="ct-what">Components</span>{shown.map(s => (s ? statePill(s, c?.[s as keyof typeof c]) : statePill(undefined, c?.notOver, 'All open')))}{ask.state && !shown.includes(ask.state) && statePill(ask.state)}</div>;
  const filterPills = (
    <div className="sh-pills ct-line"><span className="ct-what">My filters</span>
      {board?.filters.map(f => <Pill key={f.id} on={ask.filterId === f.id} label={f.name} count={f.count} onClick={() => change({ filterId: ask.filterId === f.id ? undefined : f.id })} />)}
      <button type="button" className="stage-pill ct-new" onClick={() => setFilters({ what: 'edit' })}>+ New filter</button>
      {!!board?.filters.length && <button type="button" className="ct-link" onClick={() => setFilters({ what: 'arrange' })}>Edit filters</button>}
    </div>
  );
  // Deleted in another window: the list then shows what is asked for without it.
  const gone = !!board && !isPlaceholderData && !!ask.filterId && !own;
  useEffect(() => { if (gone) onAsk({ ...ask, filterId: undefined, page: 1 }); }); // runs once: the new question has no filter
  const what = mine ? 'company or component' : 'company, component or person';

  let list: ReactNode;
  if (link && !UUID_RE.test(link.caseId)) list = <Unavailable actionLabel="Show all my components" onAction={link.onClear} />;
  else if (isLoading) list = <LoadingRows rows={8} height={52} />;
  else if (!board) list = <NotLoaded what="components" error={error} again={() => void refetch()} />;
  else if (link && !board.counts.n) list = <Unavailable actionLabel="Show all my components" onAction={link.onClear} />;
  else if (!board.total && !isNarrowed(ask) && !board.counts.n) list = mine
    ? <EmptyState title="Nothing assigned to you yet">A component appears here as soon as a manager assigns it to you.</EmptyState>
    : <EmptyState title="No components yet">They appear here when Documentation hands a case over to Process.</EmptyState>;
  else {
    const on = [ask.bucket && `${BUCKETS.find(b => b.key === ask.bucket)!.label} cases`, ask.state && label(ask.state), own && `“${own.name}”`, ask.who && (ask.who.id ? ask.who.name : 'Nobody assigned'), ask.part?.name, ask.search.trim() && `search “${ask.search.trim()}”`].filter(Boolean).join(' + ');
    const from = (board.page - 1) * board.pageSize, called = link && board.rows[0]?.case;
    list = (
      <>
        {link && <button type="button" className="btn btn-secondary ct-chip" onClick={link.onClear} aria-label={`Show all cases (now: ${called?.caseNumber ?? called?.company ?? 'one case'})`}>Case {called?.caseNumber ?? called?.company ?? ''} <X size={12} aria-hidden="true" /></button>}
        <div className="ct-found" role="status">
          <span>{isPlaceholderData ? 'Loading…' : <><b>{plural(board.components, 'component')}</b> in <b>{plural(board.cases, 'case')}</b>{on && ` for ${on}`}</>}</span>
          {on && <button type="button" className="ct-link" onClick={clear}>Clear</button>}
          {own && <button type="button" className="ct-link" onClick={() => setFilters({ what: 'edit', filter: own })}>Edit this filter</button>}
        </div>
        {!board.rows.length ? (!isPlaceholderData && (
          <EmptyState title="No component matches" action={on ? <button type="button" className="btn btn-secondary" onClick={clear}>Clear and show all</button> : undefined}>
            {on ? `Nothing fits ${on} now.` : 'No component is open now.'}{own && ' Components added later are matched too.'}
          </EmptyState>
        )) : (
          <div className={`ct-box${mine ? ' mine' : ''}`} ref={top} role="region" aria-label="Components" tabIndex={-1} aria-busy={isPlaceholderData}>
            <div className="ct-head" aria-hidden="true"><span>Component</span><span>Company</span>{!mine && <span>Person</span>}<span>Time left</span><span>Status</span></div>
            {board.rows.map((r, i) => (
              <div key={r.selectionId ?? r.case.id}>
                {ask.sort === 'urgent' && r.group !== board.rows[i - 1]?.group && <h2 className={`ct-group${r.group ? '' : ' late'}`}>{r.group === 3 ? undated : GROUPS[r.group]}<span>{board.groups[r.group]}</span></h2>}
                <Line r={r} mine={mine} canAssign={canAssign} twin={twins(board.rows, r)} act={act} />
              </div>
            ))}
            <div className="ct-foot">Rows {from + 1} to {from + board.rows.length} of {board.total}
              {board.total > board.pageSize && [['Previous', -1, board.page > 1], ['Next', 1, from + board.pageSize < board.total]].map(([text, by, can]) => (
                <button key={text as string} type="button" className="btn btn-secondary" disabled={!can || isPlaceholderData} onClick={() => { onAsk({ ...ask, page: board.page + (by as number) }); top.current?.scrollIntoView?.({ block: 'start' }); top.current?.focus({ preventScroll: true }); }}>{text}</button>
              ))}
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <>
      {tracking && <p className="ct-back"><button type="button" className="btn btn-secondary" autoFocus onClick={clear}>‹ Back to tracking</button></p>}
      <div className="sh-tools ct-tools">
        <div className="sh-search"><Search size={14} /><DebouncedSearch key={typed} label={`Search ${what}`} placeholder={`Search ${what}…`} initial={ask.search} onSearch={search} /></div>
        <label>Sort
          <select className="input" value={ask.sort} onChange={e => change({ sort: e.target.value as BoardSort })}>
            <option value="urgent">Most urgent first</option><option value="company">Company</option>{!mine && <option value="person">Person</option>}
          </select>
        </label>
      </div>
      {!tracking && (mine ? <>{statePills}{filterPills}</> : <>
        <div className="sh-pills ct-line"><span className="ct-what">Cases</span>{BUCKETS.map(b => <Pill key={b.label} on={ask.bucket === b.key} label={b.label} count={b.key ? cases?.[b.key] : cases && cases.incoming + cases.processing + cases.completed + cases.returned} onClick={() => change({ bucket: ask.bucket === b.key ? undefined : b.key })} />)}</div>
        <div className="ct-two">{statePills}{filterPills}</div>
        <LastDays of={report} />
      </>)}
      {list}
      {win}
      {assigning && (
        <Later><AssignComponentModal part={{ selectionId: assigning.selectionId, name: assigning.componentName, policyName: `${assigning.policyName} · ${assigning.case.company ?? assigning.case.caseNumber ?? ''}`, statusLabel: statusName(assigning), done: false, assignee: assigning.assignee }}
          was={assigning.deadline} onClose={() => setAssigning(null)} onStale={() => void invalidateComponentData(qc)} onDone={() => { setAssigning(null); void invalidateComponentData(qc); }} /></Later>
      )}
      {filters && board && (
        <Later><FilterWindows open={filters} filters={board.filters} mine={mine} onOpen={setFilters} onClose={() => setFilters(null)} onSaved={id => change({ filterId: id })} onDeleted={id => { if (ask.filterId === id) change({ filterId: undefined }); }} /></Later>
      )}
    </>
  );
}
