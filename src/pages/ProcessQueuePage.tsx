import React, { lazy, useEffect, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useDueLink } from '../components/activities/dueLink';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '../components/notifications/notify';
import { useAuth } from '../auth/context/AuthContext';
import { ContextPanel } from '../components/layout/ContextPanel';
import { DepartmentHeader } from '../components/layout/DepartmentHeader';
import { useActivityCounts } from '../components/activities/useActivityCounts';
import { EmptyState, LoadingRows } from '../components/EmptyState';
import type { DetailTab } from '../components/process/ProcessPanels';
import { useCaseEngineSettings } from '../hooks/useCaseFields';
import { Later } from '../loading/Later';
import { OpenComponentsModal } from '../components/process/OpenComponentsModal';
import { ComponentBoard, useBoard } from '../components/process/ComponentBoard';
import { ALL, bucketOf, isNarrowed, stateOf, type Ask } from '../components/process/ask';
import { useFolded } from '../components/process/sections';
import type { By, Show } from '../components/process/ProcessTracking';
import { ComponentPanel, OldCases, OldMine, ProcessCaseDetailPanel, ReturnToDocumentationDialog, loadPanels } from '../components/process/panels';
import { UUID_RE, type CaseActions } from '../components/process/caseStatus';
import { plural, todayInIndia } from '../domain/due';
import { ProcessActivitiesPanel } from '../components/process/ProcessActivitiesPanel';
import { processService, processKeys, invalidateComponentData } from '../services/process.service';
import type { BoardCounts } from '../services/component-board.service';
import { extractApiError } from '../utils/extractApiError';
import type { OpenComponent, DocCase, ProcessReturnReason } from '../types';

/** Fetched when they are first shown. */
const ProcessTracking = lazy(() => import('../components/process/ProcessTracking').then(m => ({ default: m.ProcessTracking })));
const DeadlinesPanel = lazy(() => import('../components/process/DeadlinesPanel').then(m => ({ default: m.DeadlinesPanel })));

type ProcessView = 'cases' | 'tracking' | 'deadlines' | 'components' | 'activities';
const TAB_NAMES: Record<ProcessView, string> = { cases: 'Cases', tracking: 'Tracking', deadlines: 'Deadlines', components: 'My components', activities: 'Activities' };
/** Remembered for the next visit, so that a firm with the old lists asks for them at once. Wrong, it costs one question more. */
const OLD_LISTS = 'hpx-process-old-lists';

// ─── Page ─────────────────────────────────────────────────────────────────────
export const ProcessQueuePage: React.FC = () => {
  const { permissions, user } = useAuth();
  const qc = useQueryClient();
  const [returning, setReturning] = useState<DocCase | null>(null);
  const viewAll = permissions.can('process:case:view-all'), canAssign = permissions.can('process:assign');
  const [params, setParams] = useSearchParams();
  const [chosenView, setView] = useState<ProcessView>(() => (params.get('view') === 'tracking' ? 'tracking' : 'cases'));
  const [openOn, setOpenOn] = useState<string>(); // the list the Activities tab opens on; undefined = the remembered one
  const [buttonSlot, setButtonSlot] = useState<HTMLElement | null>(null); // Activities puts its Schedule button here
  useDueLink(() => { setOpenOn(undefined); setView('activities'); });
  const engineQ = useCaseEngineSettings();
  const engineOff = !engineQ.isLoading && !engineQ.data?.caseOperationsEngineEnabled;
  const componentId = params.get('component');
  const { state: here } = useLocation(); // whose number was pressed under Tracking; it stays with the page's place in the history
  const dropParam = (key: string) => setParams(prev => { const n = new URLSearchParams(prev); n.delete(key); return n; }, { replace: true, state: here });
  const closeComponent = () => dropParam('component');
  const openComponent = (id: string) => setParams(prev => { const n = new URLSearchParams(prev); n.set('component', id); return n; }, { state: here });
  // Each tab keeps what it was asked for. ?status= and ?state= come from the Overview; an unknown value means no filter.
  const [asks, setAsks] = useState<Record<'cases' | 'tracking' | 'components', Ask>>(() => {
    const status = params.get('status'), asked = { ...ALL, state: stateOf(status) };
    return { cases: { ...asked, bucket: bucketOf(status) }, components: asked, tracking: { ...ALL, ...(here as { show?: Show } | null)?.show, state: stateOf(params.get('state')) } };
  });
  // The list behind a number of Tracking is a place of its own: Back returns to the figures, and a reload keeps it.
  const [by, setBy] = useState<By>('people'), [back, setBack] = useState(false);
  const place = JSON.stringify([params.get('view'), params.get('state'), (here as { show?: Show } | null)?.show]), [was, setWas] = useState(place);
  if (place !== was) {
    const [to, state, show] = JSON.parse(place) as [string | null, string | null, Show | undefined];
    setWas(place); setBack(!state && !!JSON.parse(was)[1]); setAsks(a => ({ ...a, tracking: { ...ALL, ...show, state: stateOf(state) } }));
    if (to === 'tracking') setView('tracking');
  }
  const goTracking = (show?: Show, replace = false) => setParams(prev => { const n = new URLSearchParams(prev); n.set('view', 'tracking'); if (show?.state) n.set('state', show.state); else n.delete('state'); return n; }, { replace, state: show && { show } });
  const goTo = (v: ProcessView) => { // the address follows the tab
    setView(v);
    if (v === 'tracking') goTracking(undefined, true);
    else if (params.has('view')) setParams(prev => { const n = new URLSearchParams(prev); n.delete('view'); n.delete('state'); return n; }, { replace: true });
  };
  const [openCase, setOpenCase] = useState<{ id: string; tab?: DetailTab; link: number } | null>(null);
  const setSelectedCaseId = (id: string | null, tab?: DetailTab) => setOpenCase(prev => id === null ? null : { id, tab, link: prev?.link ?? 0 });

  // ?caseId= (bulk-assign notification). Case viewers get the case itself, opened on Components;
  // everyone else keeps the param as a filter over their own components.
  const linkedCaseId = params.get('caseId');
  useEffect(() => {
    if (linkedCaseId === null) return;
    if (!viewAll) { void qc.invalidateQueries({ queryKey: ['process-board'] }); return; } // it usually announces a new assignment, which a list kept from before would not have
    // `link` remounts the panel, so following the link again returns to Components.
    setOpenCase(prev => ({ id: UUID_RE.test(linkedCaseId) ? linkedCaseId : '', tab: 'components', link: (prev?.link ?? 0) + 1 }));
    setParams(prev => { const n = new URLSearchParams(prev); n.delete('caseId'); return n; }, { replace: true });
  }, [viewAll, linkedCaseId, setParams, qc]);

  const wanted: ProcessView = viewAll ? chosenView : 'components';
  const list = wanted === 'components' ? 'components' : wanted === 'tracking' && asks.tracking.state ? 'tracking' : 'cases';
  const narrowed = !viewAll && linkedCaseId !== null, linkOk = !narrowed || UUID_RE.test(linkedCaseId);
  // Folded sections are remembered on the whole list only: a filter, a search or a number of Tracking opens with everything it finds.
  const { page: _page, sort: _sort, ...question } = asks[list];
  const [folded, setFolded] = useFolded(user?.id, list, isNarrowed(asks[list]) || narrowed ? JSON.stringify([list, question, linkedCaseId]) : undefined);
  const boardQ = useBoard(asks[list], list === 'components', narrowed && linkOk ? linkedCaseId : undefined, folded, !engineOff && linkOk);
  const board = boardQ.data && !boardQ.data.oldLists ? boardQ.data : undefined;
  const old = engineOff || !!boardQ.data?.oldLists;
  const [wasOld] = useState(() => localStorage.getItem(OLD_LISTS) === '1'), answered = old || !!board;
  useEffect(() => { if (answered) { if (old) localStorage.setItem(OLD_LISTS, '1'); else localStorage.removeItem(OLD_LISTS); } }, [answered, old]);
  const view: ProcessView = old && wanted === 'tracking' ? 'cases' : wanted;

  const oldAsk = { status: asks.cases.bucket, search: asks.cases.search || undefined };
  const queueQ = useQuery({
    queryKey: processKeys.cases(oldAsk), queryFn: () => processService.listCases({ ...oldAsk, pageSize: 50 }), staleTime: 15_000, enabled: viewAll && (old || (wasOld && !board)),
  });
  // Remembered, so that the tab does not come and go while another search loads.
  const [deadlinesOn, setDeadlinesOn] = useState(false);
  if (queueQ.data && !!queueQ.data.deadlines !== deadlinesOn) setDeadlinesOn(!!queueQ.data.deadlines);
  const isLoading = old ? queueQ.isLoading : boardQ.isLoading;
  const { data: check } = useQuery({ // after the list, so the list never waits for it
    queryKey: processKeys.deadlines('decide', 1), queryFn: () => processService.deadlineList('decide', 1), staleTime: 15_000, enabled: viewAll && deadlinesOn && !isLoading,
  });
  useEffect(() => { if (!isLoading) void loadPanels().catch(() => {}); }, [isLoading]); // the windows, before somebody presses
  const toDecide = check ? check.counts.decide - check.decided : 0;

  // KPI tiles + pill badges from the dedicated dashboard endpoint (single source).
  const { data: dash, isError: dashError } = useQuery({
    queryKey: processKeys.dashboard(),
    queryFn: () => processService.getDashboard(),
    staleTime: 30_000,
    enabled: viewAll,
  });
  const counts = dashError ? undefined : dash;
  const total = counts && counts.incoming + counts.processing + counts.completed + counts.returned;
  const work = useActivityCounts('process-activities-global', processService.activityCounts, viewAll && !isLoading); // after the list, so the list never waits for them
  // Staff with the old deadline rules: the sentence is about the same list as below.
  const { data: own, isError: ownFailed } = useQuery({
    queryKey: processKeys.myComponents(), queryFn: () => processService.listMyComponents(), staleTime: 15_000, enabled: !viewAll && old && !engineOff,
  });
  const { data: ownCal } = useQuery({ queryKey: processKeys.calendar(), queryFn: () => processService.officeCalendar(), staleTime: 300_000, enabled: !!own?.length });
  const ownBlocked = own?.filter(r => r.requirementStatuses.includes('BLOCKED')).length ?? 0;
  const ownLate = own?.filter(r => r.processStatus !== 'COMPLETED' && !r.closing?.filed && !r.closing?.stopped && !r.case.frozen && r.deadline && r.deadline.actualDate < (ownCal?.today ?? todayInIndia())).length ?? 0;
  const known = (n: number | undefined, failed: boolean, what: string) => n !== undefined ? `${n} ${what}${n !== 1 ? 's' : ''}` : failed ? 'Not loaded' : 'Loading…';

  // Phase 2b — operational metrics (last 30 days), same view-all/self scope as the queue.
  const { data: report } = useQuery({
    queryKey: processKeys.reports(),
    queryFn: () => processService.getReportsSummary(),
    staleTime: 60_000,
    enabled: viewAll,
  });

  const invalidate = () => {
    void invalidateComponentData(qc);
    qc.invalidateQueries({ queryKey: processKeys.dashboard() });
    qc.invalidateQueries({ queryKey: processKeys.reports() });
  };

  const acceptMut = useMutation({
    mutationFn: (id: string) => processService.accept(id),
    onSuccess: () => { toast.success('Case accepted'); invalidate(); },
    onError: (err) => { toast.error(extractApiError(err).message); invalidate(); },
  });

  const returnMut = useMutation({
    mutationFn: (v: { id: string; reasonCode: ProcessReturnReason; note: string }) =>
      processService.returnToDocumentation(v.id, v.reasonCode, v.note),
    onSuccess: () => { toast.success('Case returned to Documentation'); setReturning(null); invalidate(); },
    onError: (err) => { toast.error(extractApiError(err).message); invalidate(); },
  });

  const [stillOpen, setStillOpen] = useState<OpenComponent[] | null>(null);
  const completeMut = useMutation({
    mutationFn: (v: { id: string; done?: () => void }) => processService.complete(v.id),
    onSuccess: (_, v) => { toast.success('Case marked complete'); v.done?.(); invalidate(); },
    onError: (err) => { const { message, details } = extractApiError(err); if (details?.open?.length) setStillOpen(details.open); else toast.error(message); invalidate(); },
  });

  const can: CaseActions = {
    accept: permissions.can('process:accept') && viewAll, return: permissions.can('process:return'), complete: permissions.can('process:case:complete'),
    busy: acceptMut.isPending || completeMut.isPending, onAccept: id => acceptMut.mutate(id), onReturn: setReturning, onComplete: (id, done) => completeMut.mutate({ id, done }),
  };
  const windows = (
    <>
      {stillOpen && <OpenComponentsModal open={stillOpen} onClose={() => setStillOpen(null)} />}
      {returning && (
        <Later><ReturnToDocumentationDialog
          docCase={returning}
          submitting={returnMut.isPending}
          onClose={() => setReturning(null)}
          onConfirm={(reasonCode, note) => returnMut.mutate({ id: returning.id, reasonCode, note })}
        /></Later>
      )}
    </>
  );
  const tabs = (['cases', 'tracking', 'deadlines', 'components', 'activities'] as const).filter(v => (v === 'tracking' ? !old && !(wasOld && !board) : v !== 'deadlines' || deadlinesOn)).map(v => [v, TAB_NAMES[v]] as const);
  // Of the whole firm, so that the sentence stays the same on every tab.
  const [whole, setWhole] = useState<BoardCounts>();
  if (viewAll && board && list !== 'components' && board.counts !== whole) setWhole(board.counts);
  const n = viewAll ? whole : board?.counts, late = !!n?.late && <span key="parts-late" className="sh-late">{n.late} overdue</span>;
  const sections = { folded, onShow: (next: number[], page: number) => { setFolded(next); setAsks(was => ({ ...was, [list]: { ...was[list], page } })); } };
  const setAsk = (key: keyof typeof asks) => (a: Ask) => setAsks(was => ({ ...was, [key]: a }));

  return (
    <div className="dept-page sh-two process-page">
      <DepartmentHeader title="Process" tabs={viewAll ? tabs : []} dots={toDecide ? { deadlines: 'needs a decision' } : undefined} view={view} onView={(v, openOn) => { setOpenOn(openOn); goTo(v); }}
        slotRef={setButtonSlot} work={work} taskWord="task"
        hideWork={view === 'deadlines' || view === 'tracking'}
        facts={view === 'deadlines' ? check ? [
          <span key="decide">{toDecide} {toDecide === 1 ? 'needs' : 'need'} a decision today</span>,
          <span key="past" className={check.counts.late ? 'sh-late' : undefined}>{check.counts.late} past the Actual Date</span>,
          <span key="undated">{check.counts.undated} undated</span>,
        ] : ['Loading…'] : view === 'tracking' ? [
          <span key="open">{known(n?.open, boardQ.isError, 'open component')}</span>, n && <span key="parts-late" className={n.late ? 'sh-late' : undefined}>{n.late} overdue</span>, n && <span key="week">{n.week} due in 7 days</span>,
        ] : !linkOk ? [] : !viewAll && !old && !engineOff ? [
          <span key="open">{known(n?.notOver, boardQ.isError, 'open component')}</span>, late, !!n?.today && <span key="due-today">{n.today} due today</span>,
        ] : viewAll ? [
          <span key="cases">{known(total, dashError, 'case')}</span>,
          counts && <span key="incoming">{counts.incoming} incoming</span>,
          !old && n && <span key="parts">{plural(n.n, 'component')}</span>, !old && late,
          !!check?.counts.late && <button key="past" type="button" className="sh-late dl-link" onClick={() => setView('deadlines')}>{check.counts.late} component{check.counts.late === 1 ? '' : 's'} past the Actual Date</button>,
        ] : engineOff ? [] : [
          <span key="own">{known(own?.length, ownFailed, 'component')}</span>,
          own && <span key="blocked" className={ownBlocked ? 'sh-late' : undefined}>{ownBlocked} blocked</span>,
          ownLate > 0 && <span key="past" className="sh-late">{ownLate} past the Actual Date</span>,
        ]} />

      {view === 'activities' ? <ProcessActivitiesPanel onOpenCase={setSelectedCaseId} compact={{ counts: work, buttonSlot, openOn }} />
      : view === 'deadlines' ? <Later wait={<LoadingRows rows={4} />}><DeadlinesPanel canAssign={permissions.can('process:assign')} documentation={permissions.can('doc:case:view-all')} onOpenCase={setSelectedCaseId} /></Later>
      : view === 'components' ? (
        engineOff
          ? <EmptyState title="Component work isn't enabled for this organization" />
          : old ? <Later wait={<LoadingRows rows={5} />}><OldMine caseId={viewAll ? null : linkedCaseId} onClearCase={() => dropParam('caseId')} onOpen={openComponent} /></Later>
          : <ComponentBoard key="mine" mine of={boardQ} ask={asks.components} onAsk={setAsk('components')} {...sections} canAssign={canAssign} link={narrowed ? { caseId: linkedCaseId, onClear: () => dropParam('caseId') } : undefined}
              onOpenCase={viewAll ? id => setSelectedCaseId(id, 'components') : undefined} onOpenComponent={openComponent} />
      ) : old ? (
        <Later wait={<LoadingRows rows={8} height={34} />}><OldCases queue={queueQ} counts={counts} report={report} bucket={asks.cases.bucket} search={asks.cases.search} onOpen={id => setSelectedCaseId(id)} can={can}
          onBucket={bucket => setAsks(was => ({ ...was, cases: { ...was.cases, bucket } }))} onSearch={search => setAsks(was => (was.cases.search === search ? was : { ...was, cases: { ...was.cases, search } }))} /></Later>
      ) : view === 'tracking' && !asks.tracking.state ? (
        <Later wait={<LoadingRows rows={6} height={44} />}><ProcessTracking by={by} onBy={setBy} back={back} onShow={goTracking} /></Later>
      ) : (
        <ComponentBoard key={view} of={boardQ} ask={asks[list]} onAsk={setAsk(list)} {...sections} tracking={view === 'tracking' ? () => goTracking() : undefined} canAssign={canAssign} cases={counts} report={report}
          onOpenCase={id => setSelectedCaseId(id, 'components')} onOpenComponent={openComponent} />
      )}

      {/* Component panel (row click or ?component= deep link) */}
      <ContextPanel isOpen={!!componentId} onClose={closeComponent} width={1040} hideCloseButton ariaLabel="Component">
        {componentId && (
          <Later wait={<LoadingRows rows={4} />}><ComponentPanel selectionId={componentId} viewAll={viewAll} canAssign={permissions.can('process:assign')} engineOff={engineOff} onClose={closeComponent}
            onOpenCase={id => { closeComponent(); setSelectedCaseId(id); }} /></Later>
        )}
      </ContextPanel>

      {/* Detail panel */}
      <ContextPanel isOpen={!!openCase} onClose={() => setSelectedCaseId(null)} width={1040} hideCloseButton ariaLabel="Process case">
        {openCase && <Later wait={<LoadingRows rows={6} />}><ProcessCaseDetailPanel key={openCase.link} caseId={openCase.id} initialTab={openCase.tab} onClose={() => setSelectedCaseId(null)}
          onOpenComponent={id => { setSelectedCaseId(null); openComponent(id); }} can={old ? undefined : can} /></Later>}
        {openCase && windows}
      </ContextPanel>

      {!openCase && windows}
    </div>
  );
};
