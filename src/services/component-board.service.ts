/** The components of Process, one line each, and a person's own filters over them. Apart from process.service, which Documentation downloads too. */
import { api } from './api';
import { unwrap, type ProcessCounts } from './process.service';
import type { ComponentProcessStatus, DeadlineView, StatusFields } from '../types';

export type Bucket = keyof ProcessCounts;
/** Where a component stands. The list and every figure mean the same by it. */
export type BoardState = 'open' | 'late' | 'today' | 'week' | 'undated' | 'nobody' | 'blocked' | 'done' | 'recent' | 'not-started' | 'in-progress';
export type BoardSort = 'urgent' | 'company' | 'person' | 'newest';
export interface BoardParams { mine?: 1; bucket?: Bucket; state?: BoardState; filterId?: string; /** An id, or 'none' for nobody. */ person?: string; componentId?: string; caseId?: string; search?: string; sort?: BoardSort; page?: number; pageSize?: number; /** Groups to count but not list, as in '4,6'. */ folded?: string }
interface Named { id: string; name: string; /** Can no longer be given components. */ left?: true }
interface BoardLine { /** 0 overdue, 1 due in 7 days, 2 nobody, 3 without dates, 4 waits for the case, 5 on track, 6 over, 7 over while its case, with nothing left to do, is not completed. */ group: number; case: { id: string; caseNumber: string | null; company: string | null; contact: string; status: string; state: string } }
/** A case without components has a line too, with the owner of the case. */
export type BoardCase = BoardLine & { selectionId?: undefined; owner: Named | null };
export type BoardPart = BoardLine & StatusFields & { selectionId: string; componentId: string; componentName: string; policyName: string; processStatus: ComponentProcessStatus; assignee: Named | null; papers: { received: number; blocked: number; total: number }; deadline: DeadlineView | null };
export type BoardCounts = Record<'n' | 'notOver' | 'waiting' | 'open' | 'late' | 'today' | 'week' | 'undated' | 'nobody' | 'blocked' | 'done' | 'recent', number>;
export interface FilterRule { name: string; words: string[]; /** Ids of components of the firm's policies. */ picks: string[] }
export type OwnFilter = FilterRule & { id: string; count: number };
export interface Board { oldLists?: undefined; rows: (BoardPart | BoardCase)[]; total: number; components: number; cases: number; groups: Record<string, number>; page: number; pageSize: number; /** The groups left out of the lines and pages, where it was asked. */ folded?: number[]; counts: BoardCounts; filters: OwnFilter[] }
/** The firm has no work on components, or still the old deadline rules. */
export interface OldLists { oldLists: true }
export interface Tracking { oldLists?: undefined; total: BoardCounts; people: (BoardCounts & { /** null: nobody. */ key: string | null; name: string; left?: true })[]; components: (BoardCounts & { key: string; name: string; note: string })[] }

export const boardKeys = {
  board: (params: BoardParams) => ['process-board', params] as const,
  tracking: () => ['process-tracking'] as const,
  filterNames: () => ['process-filter-names'] as const,
};

export const boardService = {
  async board(params: BoardParams): Promise<Board | OldLists> {
    return unwrap(await api.get('/api/v1/process/components', { params }));
  },
  async tracking(): Promise<Tracking | OldLists> {
    return unwrap(await api.get('/api/v1/process/components/tracking'));
  },
  async filterNames(): Promise<{ id: string; name: string; policyName: string }[]> {
    return unwrap(await api.get('/api/v1/process/filters/names'));
  },
  async tryFilter(rule: FilterRule, mine: boolean): Promise<{ components: number; cases: number; names: string[] }> {
    return unwrap(await api.post('/api/v1/process/filters/try', { ...rule, mine }));
  },
  async saveFilter(id: string | undefined, rule: FilterRule): Promise<FilterRule & { id: string }> {
    return unwrap(await (id ? api.patch(`/api/v1/process/filters/${id}`, rule) : api.post('/api/v1/process/filters', rule)));
  },
  async deleteFilter(id: string): Promise<void> {
    await api.delete(`/api/v1/process/filters/${id}`);
  },
  async orderFilters(ids: string[]): Promise<void> {
    await api.put('/api/v1/process/filters/order', { ids });
  },
};
