import { useRef, useState, type ReactNode } from 'react';
import { toast } from '../notifications/notify';
import { ProgressBar } from '../ui/ProgressBar';
import { AssigneeSelectModal } from './AssigneeSelectModal';
import { processService, type BulkAssignResult } from '../../services/process.service';
import { componentFraction } from '../../utils/componentProgress';
import { displayName } from '../../utils/crm';
import type { ComponentProcessStatus, DocCaseDocument, DocCasePolicyAssignment, SelectedPolicyComponent } from '../../types';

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
}

const STATUS: Record<ComponentProcessStatus, { label: string; bg: string; color: string }> = {
  NOT_STARTED: { label: 'Not started', bg: 'var(--color-neutral-tint)', color: 'var(--text-secondary)' },
  IN_PROGRESS: { label: 'In progress', bg: 'var(--color-info-tint)', color: 'var(--color-info)' },
  COMPLETED: { label: 'Completed', bg: 'var(--color-success-tint)', color: 'var(--color-success)' },
};

export function ComponentStatusChip({ status }: { status?: ComponentProcessStatus }) {
  const st = STATUS[status ?? 'NOT_STARTED'];
  return <span style={{ justifySelf: 'start', padding: '3px 8px', borderRadius: 'var(--radius-full)', fontSize: 11, fontWeight: 600, background: st.bg, color: st.color }}>{st.label}</span>;
}

// .list-row:hover sets margin and padding; pinning both here keeps the row's box identical on hover.
const ROW = { display: 'block', margin: '0 calc(var(--space-4) * -1)', padding: 'var(--space-2) var(--space-4)' } as const;

const CHECK = { width: 14, height: 14, margin: 0, flexShrink: 0, cursor: 'pointer', accentColor: 'var(--color-primary)' } as const;

const components = (n: number) => `${n} component${n === 1 ? '' : 's'}`;

const compact = { height: 24, padding: '0 10px', fontSize: 12 } as const;

export function PolicyComponentList({ assignments, documents, phase, showBlocked, canAssign, caseId, expandable, renderExpanded, onAssigned }: Props) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [assigning, setAssigning] = useState<{ sel: SelectedPolicyComponent; policyName: string } | null>(null);

  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  const bulkResult = useRef<BulkAssignResult | null>(null);

  const detailed = phase === 'window' || phase === 'frozen';
  const showAction = phase === 'window' && canAssign;
  // Selection only ever means rows that are on screen and assignable right now.
  const selected = showAction && caseId ? assignments.flatMap(pa => pa.components).filter(sel => picked.has(sel.selectionId)) : [];
  const reassigned = selected.filter(sel => sel.assignee).length;
  const pick = (sels: SelectedPolicyComponent[], on: boolean) => {
    const next = new Set(selected.map(sel => sel.selectionId));
    sels.forEach(sel => on ? next.add(sel.selectionId) : next.delete(sel.selectionId));
    setPicked(next);
    setBulkOpen(false); // a refresh can empty the selection under an open picker; don't let it reopen by itself
  };
  const clear = () => { setPicked(new Set()); setBulkOpen(false); };
  const cols = ['minmax(0,1.6fr)'];
  if (detailed) cols.push('minmax(0,1fr)', '110px', '140px');
  if (detailed && showBlocked) cols.push('56px');
  if (showAction) cols.push('88px');

  const assigneeName = (sel: SelectedPolicyComponent) =>
    sel.assignee ? displayName({ firstName: sel.assignee.firstName, lastName: sel.assignee.lastName, email: sel.assignee.emailHandle, id: sel.assignee.id }) : null;

  return (
    <>
      {assignments.map((pa, i) => (
        <div key={pa.id} style={i > 0 ? { marginTop: 'var(--space-4)', paddingTop: 'var(--space-4)', borderTop: '1px solid var(--border-light)' } : undefined}>
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            {showAction && caseId && pa.components.length > 0 && (() => {
              const n = pa.components.filter(sel => picked.has(sel.selectionId)).length;
              const all = n === pa.components.length;
              return <input type="checkbox" style={CHECK} aria-label={`Select all in ${pa.caseType.name}`} checked={all}
                ref={el => { if (el) el.indeterminate = n > 0 && !all; }} onChange={() => pick(pa.components, !all)} />;
            })()}
            {pa.caseType.name}
            {pa.isPrimary && <span style={{ fontSize: 'var(--text-micro)', fontWeight: 600, color: 'var(--text-tertiary)', border: '1px solid var(--border-medium)', borderRadius: 'var(--radius-full)', padding: '0 8px' }}>Primary</span>}
          </div>
          {pa.components.length === 0 ? (
            <div style={{ marginTop: 4, fontSize: 'var(--text-micro)', color: 'var(--text-tertiary)' }}>No components selected</div>
          ) : (
            <ul style={{ listStyle: 'none', margin: 'var(--space-2) 0 0', padding: 0 }}>
              {pa.components.map(sel => {
                const name = sel.component.name;
                const name$ = assigneeName(sel);
                const { received, total, blocked } = componentFraction(documents, sel.selectionId);
                const open = expandable && expandedId === sel.selectionId;
                const panelId = `component-panel-${sel.selectionId}`;
                return (
                  <li key={sel.selectionId} className="list-row" style={ROW}>
                    <div className="sm-wrap" style={{ display: 'grid', gridTemplateColumns: cols.join(' '), alignItems: 'center', columnGap: 'var(--space-4)' }}>
                      <div className={showAction ? 'sm-name sm-name--action' : 'sm-name'} style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                        {showAction && caseId && (
                          <input type="checkbox" style={CHECK} aria-label={`Select ${name}`}
                            checked={picked.has(sel.selectionId)} onChange={e => pick([sel], e.target.checked)} />
                        )}
                        <span role="img" aria-label={sel.component.isMandatory ? 'Mandatory' : 'Optional'}
                          style={{ width: 6, height: 6, borderRadius: '50%', flexShrink: 0, background: sel.component.isMandatory ? 'var(--color-danger)' : 'var(--text-tertiary)' }} />
                        {expandable ? (
                          <button type="button" className="sm-text" aria-expanded={!!open} aria-controls={open ? panelId : undefined}
                            onClick={() => setExpandedId(open ? null : sel.selectionId)}
                            style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: 13, color: 'var(--text-primary)', textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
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
                          </div>
                          <div className="sm-after"><ComponentStatusChip status={sel.processStatus} /></div>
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
                      {showAction && (
                        <button type="button" className={`btn ${sel.assignee ? 'btn-ghost' : 'btn-primary'}`} style={compact}
                          aria-label={`${sel.assignee ? 'Reassign' : 'Assign'} ${name}`}
                          onClick={() => setAssigning({ sel, policyName: pa.caseType.name })}>
                          {sel.assignee ? 'Reassign' : 'Assign'}
                        </button>
                      )}
                    </div>
                    {open && renderExpanded && <div id={panelId}>{renderExpanded(sel)}</div>}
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
      {caseId && bulkOpen && selected.length > 0 && (
        <AssigneeSelectModal
          title="Assign components"
          subtitle={components(selected.length)}
          note={reassigned > 0 ? `${reassigned} of ${selected.length} already ${reassigned === 1 ? 'has an assignee' : 'have assignees'} and will be reassigned. Status and requirement annotations are kept.` : undefined}
          pool="component"
          submitLabel={`Assign ${components(selected.length)}`}
          onSubmit={async id => {
            try {
              bulkResult.current = await processService.bulkAssignComponents(caseId, selected.map(sel => sel.selectionId), id);
            } catch (e) {
              onAssigned(); // our copy of the case is stale: refresh it, the picker stays open
              throw e;
            }
          }}
          onClose={() => setBulkOpen(false)}
          onDone={user => {
            const changed = bulkResult.current?.changed ?? 0;
            if (changed > 0) toast.success(`${components(changed)} assigned to ${displayName(user)}`);
            else toast.info(`Already assigned to ${displayName(user)}. Nothing changed.`);
            clear();
            onAssigned();
          }}
        />
      )}
      {assigning && (() => {
        const { sel, policyName } = assigning;
        const re = !!sel.assignee;
        return (
          <AssigneeSelectModal
            title={re ? 'Reassign component' : 'Assign component'}
            subtitle={`${sel.component.name} · ${policyName}`}
            note={re ? `Status (${STATUS[sel.processStatus ?? 'NOT_STARTED'].label}) and requirement annotations are kept.` : undefined}
            pool="component"
            current={sel.assignee ? { id: sel.assignee.id, name: assigneeName(sel)! } : null}
            submitLabel={re ? 'Reassign' : 'Assign'}
            onSubmit={id => processService.assignComponent(sel.selectionId, id)}
            onClose={() => setAssigning(null)}
            onDone={user => {
              toast.success(`${re ? 'Reassigned' : 'Assigned'} to ${displayName(user)}`);
              setAssigning(null);
              onAssigned();
            }}
          />
        );
      })()}
    </>
  );
}
