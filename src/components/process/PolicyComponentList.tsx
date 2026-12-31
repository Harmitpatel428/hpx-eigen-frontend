import { lazy, useEffect, useRef, useState, type ReactNode } from 'react';
import { toast } from '../notifications/notify';
import { ProgressBar } from '../ui/ProgressBar';
import { AskTwoDates, DatesLine, type Two } from './TwoDates';
import { COMPONENT_STATUS } from './componentStatus';
import { processService, type BulkAssignResult } from '../../services/process.service';
import { DeadlineDates } from './DeadlineDates';
import { DateRow } from './DateFields';
import { ClosingWindow, type ClosingStep } from './ClosingWindow';
import { Later } from '../../loading/Later';
import { NO_DATES, STATES, componentState, isOver, untilWords, readyInList, toNewDates, type DraftDates } from '../../domain/deadline';
import { componentFraction } from '../../utils/componentProgress';
import { displayName } from '../../utils/crm';
import type { CaseDeadlines, ClosingView, ComponentProcessStatus, DocCaseDocument, DocCasePolicyAssignment, HoldView, SelectedPolicyComponent } from '../../types';

/** The windows to choose a person: fetched once the list stands, so the page does not wait for them. */
const loadAssign = () => Promise.all([import('./AssignComponentModal'), import('./AssigneeSelectModal')]);
const AssignComponentModal = lazy(() => loadAssign().then(([m]) => ({ default: m.AssignComponentModal })));
const AssigneeSelectModal = lazy(() => loadAssign().then(([, m]) => ({ default: m.AssigneeSelectModal })));

// Only firms on the old deadline rules open these two.
const ChangeDatesModal = lazy(() => import('./ChangeDatesModal').then(m => ({ default: m.ChangeDatesModal })));
const ComponentHistoryModal = lazy(() => import('./ComponentHistoryModal').then(m => ({ default: m.ComponentHistoryModal })));

type Phase = 'doc' | 'pending' | 'window' | 'frozen';

interface Props {
  assignments: DocCasePolicyAssignment[];
  documents: DocCaseDocument[];
  phase: Phase;
  showBlocked: boolean;
  canAssign: boolean;
  /** Turns on multi-select + bulk assign (Process case view only). */
  caseId?: string;
  expandable?: boolean;
  renderExpanded?: (sel: SelectedPolicyComponent) => ReactNode;
  onAssigned: () => void;
  /** The two dates of each component. Absent while the firm has deadlines switched off: then the list is as it was. */
  deadlines?: CaseDeadlines | null;
  /** The two dates alone, by component. */
  componentDates?: Record<string, { actualDate: string; proposedDate: string | null }>;
  /** Under each component: its status, how urgent it is, and what can be done. Then the plain dates line is not needed. */
  renderStatus?: (sel: SelectedPolicyComponent, blocked: number) => ReactNode;
  /** Managers only; the server refuses everyone else. */
  canSeeHistory?: boolean;
}

export function ComponentStatusChip({ status, closing: c }: { status?: ComponentProcessStatus; closing?: ClosingView | null }) {
  const st = COMPONENT_STATUS[c?.stopped ? 'STOPPED' : c?.filed && status !== 'COMPLETED' ? 'FILED' : status ?? 'NOT_STARTED'];
  return <span style={{ justifySelf: 'start', padding: '3px 8px', borderRadius: 'var(--radius-full)', fontSize: 11, fontWeight: 600, background: st.bg, color: st.color }}>{st.label}</span>;
}

// .list-row:hover sets margin and padding; pinning both here keeps the row's box identical on hover.
const ROW = { display: 'block', margin: '0 calc(var(--space-4) * -1)', padding: 'var(--space-2) var(--space-4)' } as const;

const CHECK = { width: 14, height: 14, margin: 0, flexShrink: 0, cursor: 'pointer', accentColor: 'var(--color-primary)' } as const;

const components = (n: number) => `${n} component${n === 1 ? '' : 's'}`;

/** Who has to act, when that is not plain from the name above it. */
function HolderNote({ holder: h, closing: c }: { holder?: HoldView; closing?: ClosingView }) {
  if (!h) return null;
  if (c?.stopAsked) return <small className="dl-note dl-warn">{c.stopAsked.byName ?? 'Somebody who has left'} asks to stop it</small>;
  if (!h.byAssignee) return h.holderName ? <small className="dl-note">Held by {h.holderName}</small> : null;
  return h.accepted || !h.answerBy ? null : <small className="dl-note dl-warn">Not accepted yet, asked {untilWords(h.answerBy)}</small>;
}

const compact = { height: 24, padding: '0 10px', fontSize: 12 } as const;

export function PolicyComponentList({ assignments, documents, phase, showBlocked, canAssign, caseId, expandable, renderExpanded, onAssigned, deadlines, componentDates, renderStatus, canSeeHistory }: Props) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [assigning, setAssigning] = useState<{ sel: SelectedPolicyComponent; policyName: string } | null>(null);

  useEffect(() => { if (canAssign) void loadAssign().catch(() => {}); }, [canAssign]);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  const bulkResult = useRef<(BulkAssignResult & { dated: number }) | null>(null);
  const [changing, setChanging] = useState<SelectedPolicyComponent | null>(null);
  const [ending, setEnding] = useState<{ what: ClosingStep; sel: SelectedPolicyComponent } | null>(null);
  const [historyOf, setHistoryOf] = useState<SelectedPolicyComponent | null>(null);
  const [drafts, setDrafts] = useState<Record<string, DraftDates>>({});
  const draft = (id: string) => drafts[id] ?? NO_DATES;
  const setDraft = (id: string) => (v: DraftDates) => setDrafts(all => ({ ...all, [id]: v }));

  const detailed = phase === 'window' || phase === 'frozen';
  const closingOf = (sel: SelectedPolicyComponent) => deadlines?.closing?.[sel.selectionId];
  const stateOf = (sel: SelectedPolicyComponent, cal: CaseDeadlines) => componentState(cal.bySelection[sel.selectionId], cal, sel.processStatus === 'COMPLETED', closingOf(sel));
  /** The check or the answer that waits for this reader. */
  const turnOf = (sel: SelectedPolicyComponent): ClosingStep | null => {
    const c = closingOf(sel);
    return c?.stopAsked?.myTurn ? 'agree' : c?.filed && !c.filed.mine && !c.checkedByName && !isOver(stateOf(sel, deadlines!)) && deadlines!.holders?.[sel.selectionId]?.holding ? 'check' : null;
  };
  const showAction = phase === 'window' && (canAssign || assignments.some(pa => pa.components.some(turnOf)));
  /** A new government date can be given to what is over, also on a case Process has completed. */
  const newDate = (sel: SelectedPolicyComponent) => canAssign && (phase === 'window' || phase === 'frozen') && !!closingOf(sel)?.round;
  const showNew = assignments.some(pa => pa.components.some(newDate));
  /** Filed or over: nobody is chosen for it any more. With deadlines off everything is as it was. */
  const settled = (sel: SelectedPolicyComponent) => !!deadlines && (isOver(stateOf(sel, deadlines)) || !!closingOf(sel)?.filed);
  // Selection only ever means rows that are on screen and assignable right now.
  const selected = showAction && caseId ? assignments.flatMap(pa => pa.components).filter(sel => picked.has(sel.selectionId) && !settled(sel)) : [];
  const reassigned = selected.filter(sel => sel.assignee).length;
  const pick = (sels: SelectedPolicyComponent[], on: boolean) => {
    const next = new Set(selected.map(sel => sel.selectionId));
    sels.forEach(sel => on ? next.add(sel.selectionId) : next.delete(sel.selectionId));
    setPicked(next);
    setBulkOpen(false); // a refresh can empty the selection under an open picker; don't let it reopen by itself
  };
  const clear = () => { setPicked(new Set()); setBulkOpen(false); };
  const undated = (sel: SelectedPolicyComponent) => !!deadlines && !deadlines.bySelection[sel.selectionId];
  /** Riskiest first, completed last; without deadlines the order stays. */
  const inOrder = (sels: SelectedPolicyComponent[]) => {
    if (!deadlines || !detailed) return sels;
    const risk = (sel: SelectedPolicyComponent) => STATES.indexOf(stateOf(sel, deadlines));
    const day = (sel: SelectedPolicyComponent) => deadlines.bySelection[sel.selectionId]?.actualDate ?? '';
    return [...sels].sort((a, b) => risk(a) - risk(b) || day(a).localeCompare(day(b)));
  };
  /** For components that have no dates yet: whether what is typed can be saved, and what the last look says. */
  const newDates = (sels: SelectedPolicyComponent[], ready: (v: DraftDates, cal: CaseDeadlines) => boolean) => {
    const list = sels.filter(undated);
    if (!deadlines || !list.length) return undefined;
    return {
      cal: deadlines, ready: list.every(sel => ready(draft(sel.selectionId), deadlines)),
      items: list.map(sel => {
        const { actualDate, proposedDate, source } = draft(sel.selectionId);
        return { name: sel.component.name, date: actualDate, source: source.trim(), proposed: proposedDate || null };
      }),
    };
  };
  const cols = ['minmax(0,1.6fr)'];
  if (detailed) cols.push('minmax(0,1fr)', ...(renderStatus ? [] : ['110px']), '140px');
  if (detailed && showBlocked) cols.push('56px');
  if (showAction || showNew) cols.push(...(deadlines ? ['104px', '80px'] : ['88px']));

  const assigneeName = (sel: SelectedPolicyComponent) =>
    sel.assignee ? displayName({ firstName: sel.assignee.firstName, lastName: sel.assignee.lastName, email: sel.assignee.emailHandle, id: sel.assignee.id }) : null;

  return (
    <>
      {assignments.map((pa, i) => (
        <div key={pa.id} style={i > 0 ? { marginTop: 'var(--space-4)', paddingTop: 'var(--space-4)', borderTop: '1px solid var(--border-light)' } : undefined}>
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            {showAction && canAssign && caseId && pa.components.length > 0 && (() => {
              const free = pa.components.filter(sel => !settled(sel)), n = free.filter(sel => picked.has(sel.selectionId)).length;
              const all = n > 0 && n === free.length;
              return <input type="checkbox" style={CHECK} aria-label={`Select all in ${pa.caseType.name}`} checked={all} disabled={!free.length}
                ref={el => { if (el) el.indeterminate = n > 0 && !all; }} onChange={() => pick(free, !all)} />;
            })()}
            {pa.caseType.name}
            {pa.isPrimary && <span style={{ fontSize: 'var(--text-micro)', fontWeight: 600, color: 'var(--text-tertiary)', border: '1px solid var(--border-medium)', borderRadius: 'var(--radius-full)', padding: '0 8px' }}>Primary</span>}
          </div>
          {pa.components.length === 0 ? (
            <div style={{ marginTop: 4, fontSize: 'var(--text-micro)', color: 'var(--text-tertiary)' }}>No components selected</div>
          ) : (
            <ul style={{ listStyle: 'none', margin: 'var(--space-2) 0 0', padding: 0 }}>
              {inOrder(pa.components).map(sel => {
                const name = sel.component.name;
                const closing = closingOf(sel), turn = turnOf(sel), choose = canAssign && !settled(sel) && !turn;
                const again = sel.assignee && !undated(sel);
                const name$ = assigneeName(sel);
                const { received, total, blocked } = componentFraction(documents, sel.selectionId);
                const open = expandable && expandedId === sel.selectionId;
                const panelId = `component-panel-${sel.selectionId}`;
                return (
                  <li key={sel.selectionId} className="list-row" style={ROW}>
                    <div className="sm-wrap" style={{ display: 'grid', gridTemplateColumns: cols.join(' '), alignItems: 'center', columnGap: 'var(--space-4)' }}>
                      <div className={showAction ? 'sm-name sm-name--action' : 'sm-name'} style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                        {showAction && canAssign && caseId && (
                          <input type="checkbox" style={CHECK} aria-label={`Select ${name}`}
                            checked={picked.has(sel.selectionId) && !settled(sel)} disabled={settled(sel)} onChange={e => pick([sel], e.target.checked)} />
                        )}
                        <span role="img" aria-label={sel.component.isMandatory ? 'Mandatory' : 'Optional'}
                          style={{ width: 6, height: 6, borderRadius: '50%', flexShrink: 0, background: sel.component.isMandatory ? 'var(--color-danger)' : 'var(--text-tertiary)' }} />
                        {expandable ? (
                          <button type="button" className="sm-text" aria-expanded={!!open} aria-controls={open ? panelId : undefined}
                            onClick={() => setExpandedId(open ? null : sel.selectionId)}
                            style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: 13, color: 'var(--text-primary)', textAlign: 'left', ...(renderStatus ? { overflowWrap: 'anywhere' as const } : { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' as const }) }}>
                            {name}
                          </button>
                        ) : (
                          <span className="sm-text" style={{ fontSize: 13, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</span>
                        )}
                      </div>
                      {detailed && (
                        <>
                          <div className="sm-line" style={{ fontSize: 12, minWidth: 0, color: name$ ? 'var(--text-secondary)' : 'var(--text-tertiary)' }}>
                            {name$ ?? 'Unassigned'}
                            {sel.assignee?.eligible === false && <span style={{ fontSize: 11, color: 'var(--color-warning)', marginLeft: 6 }}>Not eligible</span>}
                            {deadlines && sel.processStatus !== 'COMPLETED' && <HolderNote holder={deadlines.holders?.[sel.selectionId]} closing={closing} />}
                          </div>
                          {!renderStatus && <div className="sm-after"><ComponentStatusChip status={sel.processStatus} closing={closing} /></div>}
                          {total === 0 ? (
                            <span className="sm-after" style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>No requirements</span>
                          ) : (
                            <div className="sm-after sm-grow"><ProgressBar pct={Math.round((received / total) * 100)} ready={received === total}
                              label={`${received}/${total}`} ariaValueText={`${received} of ${total} requirements received`} /></div>
                          )}
                          {showBlocked && (
                            <span className="sm-after" role={blocked > 0 ? 'img' : undefined} aria-label={blocked > 0 ? `${blocked} blocked` : undefined} style={{ fontSize: 12, fontWeight: 600, color: 'var(--color-danger)' }}>
                              {blocked > 0 ? `⚠ ${blocked}` : null}
                            </span>
                          )}
                        </>
                      )}
                      {showAction && turn && (
                        <button type="button" className="btn btn-primary dl-change" style={{ ...compact, gridColumn: '-3 / -1', justifySelf: 'end' }} aria-label={`${turn === 'check' ? 'Check filing' : 'Answer request'}: ${name}`} onClick={() => setEnding({ what: turn, sel })}>{turn === 'check' ? 'Check filing' : 'Answer request'}</button>
                      )}
                      {newDate(sel) && (
                        <button type="button" className="btn btn-ghost dl-change" style={{ ...compact, gridColumn: '-3 / -1', justifySelf: 'end' }} aria-label={`New date: ${name}`} onClick={() => setEnding({ what: 'round', sel })}>New date</button>
                      )}
                      {showAction && deadlines && !undated(sel) && choose && (
                        <button type="button" className="btn btn-ghost dl-change" style={compact} aria-label={`Change dates of ${name}`} onClick={() => setChanging(sel)}>Change dates</button>
                      )}
                      {showAction && choose && (
                        <button type="button" className={`btn ${again ? 'btn-ghost' : 'btn-primary'}`} style={deadlines ? { ...compact, gridColumn: -2 } : compact}
                          aria-label={`${again ? 'Reassign' : 'Assign'} ${name}`}
                          onClick={() => setAssigning({ sel, policyName: pa.caseType.name })}>
                          {again ? 'Reassign' : 'Assign'}
                        </button>
                      )}
                      {deadlines && detailed && <DeadlineDates deadline={deadlines.bySelection[sel.selectionId]} cal={deadlines} done={sel.processStatus === 'COMPLETED'} closing={closing} />}
                      {!renderStatus && <DatesLine dates={componentDates?.[sel.selectionId]} />}
                    </div>
                    {detailed && renderStatus?.(sel, blocked)}
                    {open && renderExpanded && (
                      <div id={panelId}>
                        {deadlines && canSeeHistory && (
                          <button type="button" className="btn btn-secondary" style={{ ...compact, marginTop: 'var(--space-2)' }} aria-label={`History of ${name}`} onClick={() => setHistoryOf(sel)}>History</button>
                        )}
                        {renderExpanded(sel)}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ))}
      {/* Last in flow and sticky, so it appears without moving any row. */}
      {selected.length > 0 && (
        <div role="group" aria-label="Selected components"
          style={{ position: 'sticky', bottom: 0, marginTop: 'var(--space-4)', padding: 'var(--space-2) var(--space-4)', display: 'flex', alignItems: 'center', gap: 'var(--space-2)', background: 'var(--bg-app)', border: '1px solid var(--border-medium)', borderRadius: 'var(--radius-md)' }}>
          <span aria-live="polite" style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', marginRight: 'auto' }}>{selected.length} selected</span>
          <button type="button" className="btn btn-ghost" style={compact} onClick={clear}>Clear</button>
          <button type="button" className="btn btn-primary" style={compact} onClick={() => setBulkOpen(true)}>Assign to…</button>
        </div>
      )}
      {caseId && bulkOpen && selected.length > 0 && (() => {
        const people = (two?: Two) => (
        <Later><AssigneeSelectModal
          title="Assign components"
          subtitle={components(selected.length)}
          note={reassigned > 0 ? `${reassigned} of ${selected.length} already ${reassigned === 1 ? 'has an assignee' : 'have assignees'} and will be reassigned. Status and requirement annotations are kept.` : undefined}
          pool="component"
          submitLabel={`Assign ${components(selected.length)}`}
          onSubmit={async id => {
            try {
              const dates = deadlines ? selected.filter(undated).map(sel => ({ selectionId: sel.selectionId, ...toNewDates(draft(sel.selectionId), deadlines) }))
                : selected.map(sel => ({ selectionId: sel.selectionId, ...two! }));
              const result = await processService.bulkAssignComponents(caseId, selected.map(sel => sel.selectionId), id, ...(dates.length ? [dates] : []));
              bulkResult.current = { ...result, dated: deadlines ? dates.length : 0 };
            } catch (e) {
              onAssigned(); // our copy of the case is stale: refresh it, the picker stays open
              throw e;
            }
          }}
          onClose={() => setBulkOpen(false)}
          onDone={user => {
            const { changed = 0, dated = 0 } = bulkResult.current ?? {};
            const saved = `Dates saved for ${components(dated)}`;
            if (changed > 0) toast.success(`${components(changed)} assigned to ${displayName(user)}${dated > changed ? `. ${saved}` : ''}`);
            else if (dated > 0) toast.success(saved);
            else toast.info(`Already assigned to ${displayName(user)}. Nothing changed.`);
            clear();
            onAssigned();
          }}
          dates={newDates(selected, readyInList)}
          keep={!!two}
          size={deadlines ? 'lg' : 'sm'}
        >
          {deadlines && (
            <div style={{ marginBottom: 14 }}>
              <p className="dl-hint">One person, but each component keeps its own dates.</p>
              {selected.map(sel => undated(sel)
                ? <DateRow key={sel.selectionId} name={sel.component.name} value={draft(sel.selectionId)} onChange={setDraft(sel.selectionId)} cal={deadlines} />
                : <div key={sel.selectionId} style={{ padding: '10px 0', borderBottom: '1px solid var(--border-light)', fontSize: 13 }}><b style={{ fontWeight: 600 }}>{sel.component.name}</b><DeadlineDates deadline={deadlines.bySelection[sel.selectionId]} cal={deadlines} /></div>)}
            </div>
          )}
        </AssigneeSelectModal></Later>
        );
        return deadlines ? people() : <AskTwoDates title={`Dates for ${components(selected.length)}`} onClose={() => setBulkOpen(false)}>{people}</AskTwoDates>;
      })()}
      {changing && deadlines?.bySelection[changing.selectionId] && (
        <Later><ChangeDatesModal selectionId={changing.selectionId} name={changing.component.name} deadline={deadlines.bySelection[changing.selectionId]} cal={deadlines} ask={deadlines.holders?.[changing.selectionId]?.ask}
          onStop={closingOf(changing)?.stopAsked ? undefined : () => { setChanging(null); setEnding({ what: 'stop', sel: changing }); }}
          onClose={() => setChanging(null)} onStale={onAssigned} onDone={() => { setChanging(null); onAssigned(); }} /></Later>
      )}
      {ending && deadlines && (
        <ClosingWindow what={ending.what} cal={deadlines} onClose={() => setEnding(null)} onStale={onAssigned} onDone={() => { setEnding(null); onAssigned(); }}
          part={{ selectionId: ending.sel.selectionId, name: ending.sel.component.name, deadline: deadlines.bySelection[ending.sel.selectionId], closing: closingOf(ending.sel), does: assigneeName(ending.sel), reopens: phase === 'frozen', ...componentFraction(documents, ending.sel.selectionId) }} />
      )}
      {historyOf && deadlines && (
        <Later><ComponentHistoryModal selectionId={historyOf.selectionId} name={historyOf.component.name} onClose={() => setHistoryOf(null)}
          now={{ deadline: deadlines.bySelection[historyOf.selectionId], cal: deadlines, holder: deadlines.holders?.[historyOf.selectionId], assigneeName: assigneeName(historyOf), done: historyOf.processStatus === 'COMPLETED', closing: closingOf(historyOf) }} /></Later>
      )}
      {assigning && (
        <Later><AssignComponentModal deadline={deadlines?.bySelection[assigning.sel.selectionId]} cal={deadlines ?? undefined} was={componentDates?.[assigning.sel.selectionId]}
          part={{ selectionId: assigning.sel.selectionId, name: assigning.sel.component.name, policyName: assigning.policyName, statusLabel: COMPONENT_STATUS[assigning.sel.processStatus ?? 'NOT_STARTED'].label,
            done: assigning.sel.processStatus === 'COMPLETED', assignee: assigning.sel.assignee ? { id: assigning.sel.assignee.id, name: assigneeName(assigning.sel)! } : null }}
          draft={draft(assigning.sel.selectionId)} onDraft={setDraft(assigning.sel.selectionId)}
          onClose={() => setAssigning(null)} onStale={deadlines ? onAssigned : undefined} // somebody may have dated it meanwhile
          onDone={() => { setAssigning(null); onAssigned(); }} /></Later>
      )}
    </>
  );
}
