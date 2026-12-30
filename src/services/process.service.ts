import type { Two as TwoDates } from '../components/process/TwoDates';
import type { QueryClient } from '@tanstack/react-query';
import { api } from './api';
import type { ActivityCounts } from './lead-activity.service';
import type { DocCase, ProcessReturnReason, MyComponentRow, ComponentDetail, ComponentWriteResult, NewDates, DeadlineView, DeadlineHistoryLine, DeadlineList, DeadlineListName, HoldView, OfficeCalendar, ClosingFacts, StatusChoices, StatusFields } from '../types';

function unwrap<T>(res: { data: { data?: T; success?: boolean } & T }): T {
  const d = res.data;
  return ('data' in d && d.data !== undefined) ? (d.data as T) : (d as unknown as T);
}

export interface ProcessCounts {
  incoming: number;
  processing: number;
  completed: number;
  returned: number;
  overdue: number;
}

export interface ProcessQueue {
  cases: DocCase[];
  // `overdue` added alongside the original three so the queue response and the
  // /dashboard counts share one shape (same frozen contract).
  counts: ProcessCounts;
  deadlines?: true; // only while the firm has them switched on
}

// Phase 2b — Process operational reporting (/process/reports/summary), view-all/self scoped.
export interface ProcessSummary {
  window: { from: string; to: string };
  timeInProcess: { avgDays: number; medianDays: number; sampleCount: number };
  completedInWindow: number;
  blockedRequirements: number;
  blockedCases: number;
  overdueCases: number;
  stageCycleTime: { stageKey: string; medianDays: number | null; recentMedianDays: number | null; sampleCount: number }[];
}

export interface ProcessCaseParams {
  // Semantic bucket matching the counts keys (incoming | processing | returned | overdue),
  // NOT a DocCaseStatus enum value. Shared vocabulary with the backend contract.
  status?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}

// Active tenant users eligible to be assigned Process cases (hold the process:assignable marker).
export interface ProcessAssignee {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string;
}

// A case's Process activity feed (follow-ups / log). Physically separate from DocActivity.
export interface ProcessActivity {
  id: string;
  type: string;
  state: 'PENDING' | 'COMPLETED' | 'CANCELLED';
  subject: string;
  scheduledAt: string | null;
  completedAt: string | null;
  createdAt: string;
  metadata?: Record<string, unknown> | null;
  actor?: { firstName: string | null; lastName: string | null } | null;
}

// Dept-wide feed row (Phase 2c) — the per-case shape plus its case identity for the shared ActivitiesView.
export interface ProcessActivityRow extends ProcessActivity {
  case?: { id: string; caseNumber: string | null; lead?: { company: string | null; firstName: string | null; lastName: string | null } | null } | null;
}

// React Query keys — one place so the page and its mutations can't drift.
export interface BulkAssignResult { caseId: string; assignedTo: string; changed: number; unchanged: number }

export const processKeys = {
  cases: (params: ProcessCaseParams = {}) => ['process-cases', params] as const,
  case: (id: string) => ['process-case', id] as const,
  dashboard: () => ['process-dashboard'] as const,
  reports: () => ['process-reports'] as const,
  assignees: (pool: 'owner' | 'component' = 'owner') => ['process-assignees', pool] as const,
  myComponents: () => ['process-my-components'] as const,
  component: (id: string) => ['process-component', id] as const,
  componentHistory: (id: string) => ['process-component-history', id] as const,
  statuses: (id: string) => ['process-statuses', id] as const,
  componentCounts: () => ['process-component-counts'] as const,
  closing: (id: string, number: string) => ['process-closing', id, number] as const,
  deadlines: (list: DeadlineListName, page: number) => ['process-deadlines', list, page] as const,
  calendar: () => ['process-calendar'] as const,
  activities: (caseId: string) => ['process-activities', caseId] as const,
  activitiesGlobal: (filter: string) => ['process-activities-global', filter] as const,
};

// Every view of component data (Process case/queue, component detail, My components, Doc case):
// one helper so a component write anywhere refreshes all of them.
export function invalidateComponentData(qc: QueryClient) {
  return Promise.all([['process-case'], ['process-cases'], ['process-component'], ['process-component-history'], ['process-closing'], ['process-deadlines'], ['process-statuses'], processKeys.componentCounts(), processKeys.myComponents(), ['doc-case']]
    .map(queryKey => qc.invalidateQueries({ queryKey })));
}

export const processService = {
  // Carries the header counts alongside the list so the Process queue (process:view)
  // needs no doc:view-gated dashboard call.
  async listIncoming(): Promise<ProcessQueue> {
    return unwrap(await api.get('/api/v1/process/cases'));
  },

  async listCases(params: ProcessCaseParams = {}): Promise<ProcessQueue> {
    return unwrap(await api.get('/api/v1/process/cases', { params }));
  },

  async getCase(caseId: string): Promise<DocCase> {
    return unwrap(await api.get(`/api/v1/process/cases/${caseId}`));
  },

  async getDashboard(): Promise<ProcessCounts> {
    return unwrap(await api.get('/api/v1/process/dashboard'));
  },

  async getReportsSummary(): Promise<ProcessSummary> {
    return unwrap(await api.get('/api/v1/process/reports/summary'));
  },

  async accept(caseId: string): Promise<DocCase> {
    return unwrap(await api.post(`/api/v1/process/cases/${caseId}/accept`));
  },

  // Manager-only (process:case:complete). Case stays TRANSFERRED_TO_PROCESS; only marks Process done.
  async complete(caseId: string): Promise<DocCase> {
    return unwrap(await api.post(`/api/v1/process/cases/${caseId}/complete`));
  },

  // Scoped to Process-role holders (process:assignable marker); already active-filtered server-side.
  async listAssignees(pool: 'owner' | 'component' = 'owner'): Promise<ProcessAssignee[]> {
    return unwrap(await api.get('/api/v1/process/assignees', { params: { pool } }));
  },

  async listMyComponents(): Promise<MyComponentRow[]> {
    return unwrap(await api.get('/api/v1/process/components/mine'));
  },

  async getComponent(selectionId: string): Promise<ComponentDetail> {
    return unwrap(await api.get(`/api/v1/process/components/${selectionId}`));
  },

  /** `dates` only for a component that has none yet, in a firm with deadlines switched on. */
  async assignComponent(selectionId: string, assigneeUserId: string, dates?: NewDates | TwoDates, /** Only the dates change; these are the ones the page showed. */ onlyDates?: { actualDate: string | null; proposedDate: string | null }): Promise<ComponentWriteResult> {
    return unwrap(await api.post(`/api/v1/process/components/${selectionId}/assign`, { assigneeUserId, dates, ...(onlyDates && { onlyDates }) }));
  },

  // All or nothing: a rejection (422) assigns none of them.
  async bulkAssignComponents(caseId: string, selectionIds: string[], assigneeUserId: string, dates?: ((NewDates | TwoDates) & { selectionId: string })[]): Promise<BulkAssignResult> {
    return unwrap(await api.post(`/api/v1/process/cases/${caseId}/components/bulk-assign`, { selectionIds, assigneeUserId, dates }));
  },

  /** The first dates by themselves, while Process has not accepted the case and nobody can be chosen for the work. */
  async firstDates(selectionId: string, dates: NewDates): Promise<HoldView & { deadline: DeadlineView }> {
    return unwrap(await api.post(`/api/v1/process/components/${selectionId}/deadline`, dates));
  },

  async changeDates(selectionId: string, body: { version: number; reason: string; actualDate?: string; proposedDate: string | null }): Promise<DeadlineView> {
    return unwrap(await api.patch(`/api/v1/process/components/${selectionId}/deadline`, body));
  },

  // Answers to "what happens with this one?". Each returns who holds it now.
  async acceptComponent(selectionId: string): Promise<HoldView> {
    return unwrap(await api.post(`/api/v1/process/components/${selectionId}/accept`));
  },
  async nextStep(selectionId: string, text: string, day: string): Promise<HoldView> {
    return unwrap(await api.post(`/api/v1/process/components/${selectionId}/next-step`, { text, day }));
  },
  async askMoreDays(selectionId: string, day: string, reason: string): Promise<HoldView> {
    return unwrap(await api.post(`/api/v1/process/components/${selectionId}/more-days`, { day, reason }));
  },
  async refuseMoreDays(selectionId: string, reason: string): Promise<HoldView> {
    return unwrap(await api.post(`/api/v1/process/components/${selectionId}/more-days/refuse`, { reason }));
  },

  // The end of a component: filed and checked by somebody else, or stopped with a second person.
  async closing(selectionId: string, number: string): Promise<ClosingFacts> {
    return unwrap(await api.get(`/api/v1/process/components/${selectionId}/closing`, { params: number ? { number } : {} }));
  },
  async filingUploadUrl(selectionId: string, file: { fileName: string; contentType: string; fileSizeBytes: number }): Promise<{ uploadUrl: string; uploadId: string }> {
    return unwrap(await api.post(`/api/v1/process/components/${selectionId}/filing/upload-url`, file));
  },
  async enterFiling(selectionId: string, body: { number: string; filedOn: string; uploadId: string; fileName: string }): Promise<{ filingId: string; holderName: string | null }> {
    return unwrap(await api.post(`/api/v1/process/components/${selectionId}/filing`, body));
  },
  async newRound(selectionId: string, body: NewDates & { round: number }): Promise<{ round: number; holderName: string | null }> {
    return unwrap(await api.post(`/api/v1/process/components/${selectionId}/round`, body));
  },
  async checkFiling(selectionId: string, body: { filingId: string; right: boolean; wrong?: string }): Promise<{ right: boolean; holderName: string | null }> {
    return unwrap(await api.post(`/api/v1/process/components/${selectionId}/filing/check`, body));
  },
  async askToStop(selectionId: string, reason: string): Promise<{ stopId: string; answererName: string | null }> {
    return unwrap(await api.post(`/api/v1/process/components/${selectionId}/stop`, { reason }));
  },
  async answerStop(selectionId: string, body: { stopId: string; agree: boolean; refusal?: string }): Promise<{ stopped: boolean }> {
    return unwrap(await api.post(`/api/v1/process/components/${selectionId}/stop/answer`, body));
  },

  async deadlineList(list: DeadlineListName, page: number): Promise<DeadlineList> {
    return unwrap(await api.get('/api/v1/process/deadlines', { params: { list, page } }));
  },
  async closeDeadlineList(day: string, total: number): Promise<DeadlineList> {
    return unwrap(await api.post('/api/v1/process/deadlines/close', { day, total }));
  },
  /** Office days, holidays and safety days; null while the firm has deadlines off. */
  async officeCalendar(): Promise<OfficeCalendar | null> {
    return unwrap(await api.get('/api/v1/process/calendar'));
  },

  async componentHistory(selectionId: string): Promise<DeadlineHistoryLine[]> {
    return unwrap(await api.get(`/api/v1/process/components/${selectionId}/history`));
  },

  // The firm's own statuses.
  async statusChoices(selectionId: string): Promise<StatusChoices> {
    return unwrap(await api.get(`/api/v1/process/components/${selectionId}/statuses`));
  },
  /** `leadsTo` is where the window said it ends. The server refuses when that is no longer so. */
  async changeStatus(selectionId: string, body: { statusId: string; leadsTo: string; version: number; completes?: boolean; end?: 'NEXT' | 'FINAL' }): Promise<StatusFields> {
    return unwrap(await api.post(`/api/v1/process/components/${selectionId}/status`, body));
  },
  async reverseCycle(selectionId: string, body: { version: number; reason: string }): Promise<StatusFields> {
    return unwrap(await api.post(`/api/v1/process/components/${selectionId}/status/reverse`, body));
  },
  async componentCounts(): Promise<{ lateCases: number; needDates: number; late: number }> {
    return unwrap(await api.get('/api/v1/process/component-counts'));
  },

  async componentAction(selectionId: string, action: 'start' | 'complete' | 'reopen', version?: number): Promise<ComponentWriteResult> {
    return unwrap(await api.post(`/api/v1/process/components/${selectionId}/${action}`, version === undefined ? undefined : { version }));
  },

  async assignCase(caseId: string, assigneeUserId: string): Promise<DocCase> {
    return unwrap(await api.post(`/api/v1/process/cases/${caseId}/assign`, { assigneeUserId }));
  },

  async returnToDocumentation(caseId: string, reasonCode: ProcessReturnReason, note: string): Promise<DocCase> {
    return unwrap(await api.post(`/api/v1/process/cases/${caseId}/return`, { reasonCode, note }));
  },

  async listCaseActivities(caseId: string): Promise<ProcessActivity[]> {
    return unwrap(await api.get(`/api/v1/process/cases/${caseId}/activities`));
  },

  // Phase 2c — department-wide feed for the /process Activities toggle (view-all/self scoped server-side).
  async listGlobalActivities(filter: string, pageSize?: number): Promise<{ data: ProcessActivityRow[]; total: number }> {
    return unwrap(await api.get('/api/v1/process/activities', { params: { filter, pageSize } }));
  },

  async activityCounts(): Promise<ActivityCounts> {
    return unwrap(await api.get('/api/v1/process/activities/counts'));
  },

  async createCaseActivity(caseId: string, input: { type: string; subject: string; scheduledAt?: string }): Promise<ProcessActivity> {
    return unwrap(await api.post(`/api/v1/process/cases/${caseId}/activities`, input));
  },

  async completeActivity(id: string, opts: { nextFollowUp?: string; note?: string } = {}): Promise<ProcessActivity> {
    return unwrap(await api.patch(`/api/v1/process/activities/${id}/complete`, opts));
  },

  // Phase 1d — set a Process status on a requirement (writes only processRequirementStatus).
  async annotateRequirement(caseId: string, reqId: string, processRequirementStatus: string | null): Promise<unknown> {
    return unwrap(await api.patch(`/api/v1/process/cases/${caseId}/requirements/${reqId}`, { processRequirementStatus }));
  },
};
