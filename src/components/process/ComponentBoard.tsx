/** Process > Cases, My components and Tracking: one line for each component, so none hides behind its company. */
import { useEffect, lazy, useRef, useState, type ReactNode } from 'react';
import { keepPreviousData, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { Search, X } from 'lucide-react';
import { Later } from '../../loading/Later';
import { DebouncedSearch } from '../DebouncedSearch';
import { EmptyState, NotLoaded } from '../EmptyState';
import { invalidateComponentData, type ProcessCounts, type ProcessSummary } from '../../services/process.service';
import { boardKeys, boardService, type Board, type BoardPart, type BoardSort, type BoardState, type OldLists, type OwnFilter } from '../../services/component-board.service';
import { plural } from '../../domain/due';
import { AssignComponentModal } from './panels';
import { LastDays, Unavailable } from './CaseBits';
import { BUCKETS, UUID_RE } from './caseStatus';
import { ComponentSections, LoadingSections, type Act } from './ComponentSections';
import { Pill, useStatusWindow } from './ComponentWork';
import { statusName } from './DueLine';
import { ALL, LABELS, isNarrowed, paramsOf, type Ask } from './ask';
import './component-board.css';

const FilterWindows = lazy(() => import('./FilterWindows').then(m => ({ default: m.FilterWindows })));
export type FilterWindow = { what: 'edit'; filter?: OwnFilter } | { what: 'arrange' };

/** While the next answer is on its way the lines of the same list stay, paler. */
export function useBoard(ask: Ask, mine: boolean, caseId: string | undefined, folded: readonly number[], enabled: boolean) {
  const params = paramsOf(ask, mine, caseId, folded);
  return useQuery<Board | OldLists>({
    queryKey: boardKeys.board(params), queryFn: () => boardService.board(params), staleTime: 15_000, enabled,
    placeholderData: (last, q) => { const was = q?.queryKey[1] as typeof params | undefined; return was?.mine === params.mine && was?.caseId === caseId ? keepPreviousData(last) : undefined; },
  });
}

export function ComponentBoard({ of: { data, isLoading, isPlaceholderData, error, refetch }, ask, onAsk, folded, onShow, mine = false, tracking, canAssign, cases, report, link, onOpenCase, onOpenComponent }: {
  of: UseQueryResult<Board | OldLists>; ask: Ask; onAsk: (a: Ask) => void; folded: readonly number[]; /** Other sections are folded, and the page to go to. */ onShow: (folded: number[], page: number) => void;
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

  const latest = useRef<Act>(() => {}), acted = useRef<(string | undefined)[]>(undefined);
  const lineOf = (id?: string) => (id ? top.current?.querySelector<HTMLElement>(`[data-id="${id}"]`) : null);
  latest.current = (what, r) => {
    acted.current = [r.selectionId, (lineOf(r.selectionId)?.nextElementSibling as HTMLElement | null)?.dataset.id];
    if (what === 'start') return; // its own button does it
    if (what === 'case') return onOpenCase ? onOpenCase(r.case.id) : r.selectionId && onOpenComponent(r.selectionId);
    if (!r.selectionId) return;
    if (what === 'open') onOpenComponent(r.selectionId);
    else if (what === 'assign') setAssigning(r);
    else openWindow(what, { selectionId: r.selectionId, about: [r.componentName, r.case.company, r.case.caseNumber].filter(Boolean).join(' · '), assigneeId: r.assignee?.id, deadline: r.deadline });
  };
  const [act] = useState<Act>(() => (...to: Parameters<Act>) => latest.current(...to));

  // Its button goes when the work is done: the keyboard then stays on the same line. Where that has moved out of sight, it goes on with the line that took its place, else from the top of the list.
  useEffect(() => {
    if (!acted.current || document.activeElement !== document.body) return;
    const inSight = (e?: HTMLElement | null) => { const r = e?.getBoundingClientRect(); return !!r && r.bottom >= 0 && r.top <= window.innerHeight; }, to = acted.current.map(lineOf).find(inSight);
    if (to) to.querySelector<HTMLElement>('.ct-part')!.focus(); else top.current?.focus({ preventScroll: true });
    acted.current = undefined;
  }, [board]);

  const undated = canAssign ? 'Needs dates' : 'Waiting for dates', label = (s: BoardState) => (s === 'undated' ? undated : LABELS[s]);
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
  else if (isLoading) list = <LoadingSections />;
  else if (!board) list = <NotLoaded what="components" error={error} again={() => void refetch()} />;
  else if (link && !board.counts.n) list = <Unavailable actionLabel="Show all my components" onAction={link.onClear} />;
  else if (!board.total && !isNarrowed(ask) && !board.counts.n) list = mine
    ? <EmptyState title="Nothing assigned to you yet">A component appears here as soon as a manager assigns it to you.</EmptyState>
    : <EmptyState title="No components yet">They appear here when Documentation hands a case over to Process.</EmptyState>;
  else {
    const on = [ask.bucket && `${BUCKETS.find(b => b.key === ask.bucket)!.label} cases`, ask.state && label(ask.state), own && `“${own.name}”`, ask.who && (ask.who.id ? ask.who.name : 'Nobody assigned'), ask.part?.name, ask.search.trim() && `search “${ask.search.trim()}”`].filter(Boolean).join(' + ');
    const called = link && board.rows[0]?.case;
    list = (
      <>
        {link && <button type="button" className="btn btn-secondary ct-chip" onClick={link.onClear} aria-label={`Show all cases (now: ${called?.caseNumber ?? called?.company ?? 'one case'})`}>Case {called?.caseNumber ?? called?.company ?? ''} <X size={12} aria-hidden="true" /></button>}
        <div className="ct-found" role="status">
          <span>{isPlaceholderData ? 'Loading…' : <><b>{plural(board.components, 'component')}</b> in <b>{plural(board.cases, 'case')}</b>{on && ` for ${on}`}</>}</span>
          {on && <button type="button" className="ct-link" onClick={clear}>Clear</button>}
          {own && <button type="button" className="ct-link" onClick={() => setFilters({ what: 'edit', filter: own })}>Edit this filter</button>}
        </div>
        {!board.total ? (!isPlaceholderData && (
          <EmptyState title="No component matches" action={on ? <button type="button" className="btn btn-secondary" onClick={clear}>Clear and show all</button> : undefined}>
            {on ? `Nothing fits ${on} now.` : 'No component is open now.'}{own && ' Components added later are matched too.'}
          </EmptyState>
        )) : (
          <ComponentSections board={board} box={top} mine={mine} canAssign={canAssign} sorted={ask.sort === 'urgent'} folded={folded} stale={isPlaceholderData}
            onShow={onShow} onPage={page => onAsk({ ...ask, page })} act={act} />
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
        <div className="sh-pills ct-line"><span className="ct-what">Cases</span>{BUCKETS.map(b => <Pill key={b.label} on={ask.bucket === b.key} label={b.key === 'overdue' ? 'Overdue cases' : b.label} count={b.key ? cases?.[b.key] : cases && cases.incoming + cases.processing + cases.completed + cases.returned} onClick={() => change({ bucket: ask.bucket === b.key ? undefined : b.key })} />)}</div>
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
