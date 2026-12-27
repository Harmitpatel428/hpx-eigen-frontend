import { api } from './api';

export type GlobalFilter = 'DUE_TODAY' | 'UPCOMING' | 'OVERDUE' | 'MINE';

export interface LeadActivityItem {
  id: string;
  tenantId: string;
  leadId: string;
  actorUserId: string | null;
  type: string;
  state: 'PENDING' | 'COMPLETED' | 'CANCELLED';
  subject: string;
  metadata: Record<string, unknown>;
  scheduledAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  lead: { id: string; firstName: string; lastName: string; stage: string; company: string | null } | null;
  actor: { id: string; firstName: string; lastName: string } | null;
  // Bucket lists (DUE_TODAY / UPCOMING / OVERDUE): a FOLLOW_UP row per lead, which is task-less
  // (openTask false, id `followup:<leadId>`) when the lead has no open follow-up task.
  kind?: 'FOLLOW_UP' | 'TASK';
  openTask?: boolean;
  overdue?: boolean;
}

export interface LeadActivityPage {
  data: LeadActivityItem[];
  total: number;
  page: number;
  pageSize: number;
}

/** What is in each list. `upcoming`: whether there is any. `mine`: not on Documentation, which has no such list. */
export interface ActivityCounts { overdue: number; dueToday: number; upcoming: boolean; mine?: number; mineOverdue?: boolean }

export const leadActivityService = {
  async counts(assignee?: { ownerId?: string; roleId?: string }): Promise<ActivityCounts | undefined> {
    const { data } = await api.get<{ data: ActivityCounts }>('/api/v1/lead-activities/counts', { params: assignee });
    return data.data;
  },

  async findAll(
    filter: GlobalFilter = 'DUE_TODAY', page = 1, pageSize = 50,
    assignee?: { ownerId?: string; roleId?: string },
  ): Promise<LeadActivityPage> {
    const params = new URLSearchParams({ filter, page: String(page), pageSize: String(pageSize) });
    if (assignee?.ownerId) params.set('ownerId', assignee.ownerId);
    if (assignee?.roleId) params.set('roleId', assignee.roleId);
    const { data } = await api.get<LeadActivityPage>(`/api/v1/lead-activities?${params}`);
    return data;
  },

  async create(input: {
    leadId: string;
    type: string;
    subject: string;
    scheduledAt?: string;
    metadata?: Record<string, unknown>;
  }): Promise<LeadActivityItem> {
    const { data } = await api.post<{ data: LeadActivityItem }>('/api/v1/lead-activities', input);
    return data.data;
  },

  async markComplete(id: string, opts?: { note?: string; nextFollowUp?: string }): Promise<LeadActivityItem> {
    const { data } = await api.patch<{ data: LeadActivityItem }>(`/api/v1/lead-activities/${id}/complete`, opts ?? {});
    return data.data;
  },

  async bulkComplete(ids: string[]): Promise<{ count: number }> {
    const { data } = await api.post<{ count: number }>('/api/v1/lead-activities/bulk-complete', { ids });
    return data;
  },
};
