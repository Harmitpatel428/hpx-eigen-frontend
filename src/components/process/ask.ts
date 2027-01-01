/** What a list of components is asked for, and how it says so in words. */
import type { BoardParams, BoardState, Bucket, BoardSort } from '../../services/component-board.service';
import { BUCKETS } from './caseStatus';

export interface Ask { bucket?: Bucket; state?: BoardState; filterId?: string; /** id null: nobody. */ who?: { id: string | null; name: string }; part?: { id: string; name: string }; search: string; sort: BoardSort; page: number }
export const ALL: Ask = { search: '', sort: 'urgent', page: 1 };
export const PAGE_SIZE = 50;

export const STATE_LABELS: Record<BoardState, string> = {
  open: 'Open', late: 'Overdue', today: 'Due today', week: 'Due in 7 days', undated: 'Needs dates', nobody: 'Unassigned', blocked: 'Blocked', done: 'Completed', recent: 'Completed, last 30 days', 'not-started': 'Not started', 'in-progress': 'In progress',
};
/** In Process a filter has the name of its section. The Overview keeps its own word. */
export const LABELS = { ...STATE_LABELS, nobody: 'Nobody assigned' };
/** ?status= of the Overview links and of links saved earlier. */
const FROM_LINK: Record<string, BoardState> = { 'late-components': 'late', 'needs-dates': 'undated', OVERDUE: 'late', TODAY: 'today', WEEK: 'week', NO_DATES: 'undated', BLOCKED: 'blocked', COMPLETED: 'done', NOT_STARTED: 'not-started', IN_PROGRESS: 'in-progress' };
export const bucketOf = (v: string | null) => BUCKETS.find(b => b.key && b.key === v)?.key;
/** An unknown value means no filter. */
export const stateOf = (v: string | null): BoardState | undefined => (v === null ? undefined : Object.hasOwn(STATE_LABELS, v) ? v as BoardState : Object.hasOwn(FROM_LINK, v) ? FROM_LINK[v] : undefined);

export const paramsOf = ({ who, part, bucket, state, filterId, search, sort, page }: Ask, mine: boolean, caseId?: string, folded: readonly number[] = []): BoardParams => ({
  ...(mine && { mine: 1 as const }), bucket, state, filterId, person: who && (who.id ?? 'none'), componentId: part?.id, caseId, search: search.trim() || undefined, sort, page, pageSize: PAGE_SIZE, ...(sort === 'urgent' && folded.length && { folded: [...folded].sort().join() }),
});
export const isNarrowed = (a: Ask) => !!(a.bucket || a.state || a.filterId || a.who || a.part || a.search.trim());
