import { useState } from 'react';
import { toast } from '../notifications/notify';
import { AssigneeSelectModal } from './AssigneeSelectModal';
import { DeadlineDates } from './DeadlineDates';
import { DateFields } from './DateFields';
import { AskTwoDates, type Two } from './TwoDates';
import { processService, type ProcessAssignee } from '../../services/process.service';
import { NO_DATES, checkDates, toNewDates, type DraftDates } from '../../domain/deadline';
import { displayName } from '../../utils/crm';
import type { DeadlineView, OfficeCalendar } from '../../types';

/** Give one component to a person; one without dates gets them here. `cal` is absent while the firm has deadlines off. */
export function AssignComponentModal({ part, deadline, was, cal, draft: kept, onDraft, onClose, onStale, onDone }: {
  part: { selectionId: string; name: string; policyName: string; statusLabel: string; done: boolean; assignee: { id: string; name: string } | null };
  deadline?: DeadlineView | null;
  /** The dates saved already, where the two dates are all there is (`cal` absent). */
  was?: { actualDate: string; proposedDate: string | null } | null;
  cal?: OfficeCalendar;
  /** What was typed so far, when the page keeps it. */
  draft?: DraftDates;
  onDraft?: (v: DraftDates) => void;
  onClose: () => void;
  /** The save was refused: what is on screen may be old. The window stays open. */
  onStale?: () => void;
  /** `dates`: the first ones, when they were typed here. */
  onDone: (user: ProcessAssignee, dates?: DeadlineView) => void;
}) {
  const [own, setOwn] = useState(NO_DATES);
  const draft = kept ?? own, setDraft = onDraft ?? setOwn;
  const undated = !!cal && !deadline;
  const re = !!part.assignee && !undated;
  const { actualDate, proposedDate, source } = draft;
  const people = (two?: Two) => (
    <AssigneeSelectModal
      keep={!!two}
      title={re ? 'Reassign component' : 'Assign component'}
      subtitle={`${part.name} · ${part.policyName}`}
      note={re ? `Status (${part.statusLabel}) and requirement annotations are kept.` : undefined}
      pool="component"
      current={part.assignee}
      submitLabel={re ? 'Reassign' : 'Assign'}
      onSubmit={async id => {
        try {
          await processService.assignComponent(part.selectionId, id, ...(two ? [two] : undated ? [toNewDates(draft, cal)] : []));
        } catch (e) {
          onStale?.();
          throw e;
        }
      }}
      onClose={onClose}
      onDone={user => { toast.success(`${re ? 'Reassigned' : 'Assigned'} to ${displayName(user)}`); onDone(user, undated ? { actualDate, proposedDate: proposedDate || null, version: 1 } : undefined); }}
      dates={undated ? { cal, ready: checkDates(draft, cal).ready, items: [{ name: part.name, date: actualDate, source: source.trim(), proposed: proposedDate || null }] } : undefined}
    >
      {cal && (undated
        ? <DateFields value={draft} onChange={setDraft} cal={cal} />
        : (
          <div style={{ marginBottom: 14 }}>
            <DeadlineDates deadline={deadline} cal={cal} done={part.done} />
            <p className="dl-hint">The dates stay as they are. To move one, use Change dates and give the reason.</p>
          </div>
        ))}
    </AssigneeSelectModal>
  );
  return cal ? people() : <AskTwoDates title={re ? 'Reassign component' : 'Assign component'} about={`${part.name} · ${part.policyName}`} was={was} onClose={onClose}>{people}</AskTwoDates>;
}
