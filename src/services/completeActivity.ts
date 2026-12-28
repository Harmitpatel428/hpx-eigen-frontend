import { documentationService } from './documentation.service';
import { leadActivityService } from './lead-activity.service';
import { leadNotesService } from './lead-notes.service';
import { processService } from './process.service';
import { toast } from '../components/notifications/notify';
import { extractApiError } from '../utils/extractApiError';
import type { LineDept } from '../hooks/useClientLine';

type At = { id: string | null; leadId?: string };
type Opts = { note?: string; nextFollowUp?: string };

function send(dept: LineDept, at: At, opts?: Opts): Promise<unknown> {
  if (dept === 'Documentation') return documentationService.completeActivity(at.id!, opts);
  if (dept === 'Process') return processService.completeActivity(at.id!, opts);
  if (at.id) return leadActivityService.markComplete(at.id, opts);
  // A follow-up date with no open task behind it. There is nothing to complete, so planning the next one finishes it.
  const { note, nextFollowUp } = opts!;
  return leadActivityService.create({ leadId: at.leadId!, type: 'FOLLOW_UP_SCHEDULED', subject: 'Follow-up scheduled', scheduledAt: nextFollowUp })
    .then(() => note && saveNote(at.leadId!, note));
}

/** To the lead's notes, where the server puts a completed task's note. The follow-up is saved by now, so only the note is tried again. */
function saveNote(leadId: string, content: string): Promise<unknown> {
  return leadNotesService.create(leadId, { content }).catch(e => {
    toast.error(`The follow-up is saved, but not your note: “${content}”. ${extractApiError(e).message}`, { action: { label: 'Try again', onClick: () => void saveNote(leadId, content) } });
  });
}

const saving = new Map<string, Promise<unknown>>();

/**
 * The one way an activity is finished: the three Activities lists, a Process case and Needs attention all come here.
 * The server checks the permission and that the user may see the record. A second press while the first is being
 * saved (a double click arrives before the button is drawn as disabled) gets the first one's answer.
 */
export function completeActivity(dept: LineDept, at: At, opts?: Opts): Promise<unknown> {
  const key = `${dept}:${at.id ?? at.leadId}`;
  const sent = saving.get(key) ?? send(dept, at, opts).finally(() => saving.delete(key));
  saving.set(key, sent);
  return sent;
}
