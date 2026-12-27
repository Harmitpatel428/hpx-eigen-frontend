import { api } from './api';
import type { Lead, LeadSource, LeadStage, LeadPriority, CustomFieldValue } from '../types';

export interface CreateLeadPayload {
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
  company?: string;
  source?: LeadSource;
  notes?: string;
  score?: number;
  stage?: LeadStage;
  followUpDate?: string | null;
  expectedValue?: number | string;
  priority?: LeadPriority;
  expectedCloseDate?: string;
  country?: string;
  state?: string;
  city?: string;
  area?: string;
  postalCode?: string;
  freeformAddress?: string;
  ownerId?: string;
  tagNames?: string[];
  customFieldValues?: Pick<CustomFieldValue, 'fieldId' | 'value'>[];
}

export interface UpdateLeadPayload {
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  company?: string;
  source?: LeadSource;
  notes?: string;
  score?: number;
  stage?: LeadStage;
  followUpDate?: string | null;
  expectedValue?: number | string;
  priority?: LeadPriority;
  expectedCloseDate?: string | null;
  country?: string;
  state?: string;
  city?: string;
  area?: string;
  postalCode?: string;
  freeformAddress?: string | null;
  ownerId?: string | null;
  tagNames?: string[];
  customFieldValues?: Pick<CustomFieldValue, 'fieldId' | 'value'>[];
}

/** Overview card filters — the server owns what each means (backend utils/deal.helper.ts). */
export type DealFilter = 'open' | 'no_value' | 'won' | 'lost' | 'closed';

export interface ImportLeadPayload {
  rows: CreateLeadPayload[];
  onDuplicates: 'skip' | 'overwrite';
}

export interface LeadsResponse {
  data: Lead[];
  total: number;
  page: number;
  pageSize: number;
}

export interface DuplicateLead {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  company: string | null;
  stage: string;
  status: string;
  ownerId: string | null;
  createdAt: string;
}

export interface AssignmentSummary {
  total: number;
  unassigned: number;
  assignedByMe: number;
  perOwner: { userId: string; firstName: string | null; lastName: string | null; count: number }[];
  roleGroups?: { roleId: string; roleName: string; users: { userId: string; firstName: string | null; lastName: string | null; email: string | null; count: number }[] }[];
}

/** Full-fidelity export rows from GET /leads/export */
export type LeadExportRow = Lead & {
  owner: { id: string; firstName: string | null; lastName: string | null; roleNames: string[] } | null;
  notesCount: number;
  notesText: string;
};

export const leadService = {
  async findAll(filters?: {
    status?: string;
    source?: string;
    stage?: string;
    priority?: string;
    search?: string;
    ownerId?: string;
    roleId?: string;
    deal?: DealFilter;
    page?: number;
    pageSize?: number;
  }): Promise<LeadsResponse> {
    const params = new URLSearchParams();
    if (filters?.status && filters.status !== 'ALL') params.set('status', filters.status);
    if (filters?.source && filters.source !== 'ALL') params.set('source', filters.source);
    if (filters?.stage) params.set('stage', filters.stage);
    if (filters?.priority) params.set('priority', filters.priority);
    if (filters?.search) params.set('search', filters.search);
    if (filters?.ownerId) params.set('ownerId', filters.ownerId);
    if (filters?.roleId) params.set('roleId', filters.roleId);
    if (filters?.deal) params.set('deal', filters.deal);
    if (filters?.page) params.set('page', String(filters.page));
    if (filters?.pageSize) params.set('pageSize', String(filters.pageSize));

    const { data } = await api.get<any>('/api/v1/leads', { params });
    if (data && typeof data === 'object' && Array.isArray(data.data)) {
      return data as LeadsResponse;
    }
    const arr = Array.isArray(data) ? data : [];
    return { data: arr, total: arr.length, page: 1, pageSize: arr.length };
  },

  async stageCounts(filters?: { ownerId?: string; roleId?: string; source?: string; priority?: string; search?: string; deal?: DealFilter }): Promise<Record<string, number>> {
    const params = new URLSearchParams();
    if (filters?.ownerId) params.set('ownerId', filters.ownerId);
    if (filters?.roleId) params.set('roleId', filters.roleId);
    if (filters?.source) params.set('source', filters.source);
    if (filters?.priority) params.set('priority', filters.priority);
    if (filters?.search) params.set('search', filters.search);
    if (filters?.deal) params.set('deal', filters.deal);
    const qs = params.toString();
    const { data } = await api.get<any>(`/api/v1/leads/stage-counts${qs ? `?${qs}` : ''}`);
    return data?.data ?? {};
  },

  /**
   * Full-fidelity export — server returns every stored field plus owner,
   * tags and aggregated LeadNote text. Filters mirror findAll; pass ids for
   * export-selected.
   */
  async exportLeads(filters?: {
    search?: string;
    stage?: string;
    source?: string;
    priority?: string;
    ownerId?: string;
    roleId?: string;
    deal?: DealFilter;
    ids?: string[];
  }): Promise<LeadExportRow[]> {
    if (filters?.ids) {
      const { data } = await api.get<any>('/api/v1/leads/export', { params: { ids: filters.ids.join(',') } });
      return data?.data ?? [];
    }
    const params = new URLSearchParams();
    if (filters?.search) params.set('search', filters.search);
    if (filters?.stage) params.set('stage', filters.stage);
    if (filters?.source) params.set('source', filters.source);
    if (filters?.priority) params.set('priority', filters.priority);
    if (filters?.ownerId) params.set('ownerId', filters.ownerId);
    if (filters?.roleId) params.set('roleId', filters.roleId);
    if (filters?.deal) params.set('deal', filters.deal);
    const { data } = await api.get<any>(`/api/v1/leads/export${params.size ? `?${params}` : ''}`);
    return data?.data ?? [];
  },

  /** Assignment distribution within the caller's scope (server-computed source of truth) */
  async assignmentSummary(): Promise<AssignmentSummary> {
    const { data } = await api.get<any>('/api/v1/leads/assignment-summary');
    return data?.data ?? { total: 0, unassigned: 0, assignedByMe: 0, perOwner: [], roleGroups: [] };
  },

  async create(input: CreateLeadPayload): Promise<Lead> {
    const { data } = await api.post<any>('/api/v1/leads', input);
    return data?.data || data;
  },

  async update(id: string, input: UpdateLeadPayload): Promise<Lead> {
    const { data } = await api.put<any>(`/api/v1/leads/${id}`, input);
    return data?.data || data;
  },

  async softDelete(id: string): Promise<void> {
    await api.delete(`/api/v1/leads/${id}`);
  },

  async importBatch(
    rows: CreateLeadPayload[],
    onProgress?: (done: number, total: number) => void,
    onDuplicates: 'skip' | 'overwrite' = 'skip',
  ): Promise<{
    imported: number;
    skipped: number;
    errors: { row: number; message: string }[];
    /** Rows skipped as already existing; inFile = repeats an earlier row of the same file. Row = position in `rows` (1-based). */
    duplicates: { row: number; inFile?: boolean }[];
  }> {
    // Every row goes in one request, and the server puts no limit on it.
    const { data } = await api.post<any>('/api/v1/leads/import', { rows, onDuplicates }, { timeout: 120_000 });
    const result = data?.data ?? data;
    onProgress?.(rows.length, rows.length);
    return {
      imported: result.imported ?? 0,
      skipped: result.skipped ?? 0,
      errors: result.errors ?? [],
      duplicates: result.duplicates ?? [],
    };
  },

  async bulkDelete(ids: string[]): Promise<{ count: number }> {
    const { data } = await api.post<any>('/api/v1/leads/bulk-delete', { ids });
    return data?.data || data;
  },

  async listDeleted(page = 1, pageSize = 50): Promise<LeadsResponse> {
    const { data } = await api.get<any>('/api/v1/leads/deleted', { params: { page, pageSize } });
    if (data && typeof data === 'object' && Array.isArray(data.data)) {
      return data as LeadsResponse;
    }
    const arr = Array.isArray(data) ? data : [];
    return { data: arr, total: arr.length, page: 1, pageSize: arr.length };
  },

  async restoreLead(id: string): Promise<void> {
    await api.post(`/api/v1/leads/${id}/restore`);
  },

  async bulkRestore(ids: string[]): Promise<{ count: number }> {
    const { data } = await api.post<any>('/api/v1/leads/bulk-restore', { ids });
    return data?.data || data;
  },

  async permanentDelete(id: string): Promise<void> {
    await api.delete(`/api/v1/leads/${id}/permanent`);
  },

  async bulkPermanentDelete(ids: string[]): Promise<{ count: number }> {
    const { data } = await api.post<any>('/api/v1/leads/bulk-permanent-delete', { ids });
    return data?.data || data;
  },

  async previewAutoAssign(payload: { leadIds: string[]; departmentId: string }): Promise<{
    employees: Array<{ id: string; firstName: string | null; lastName: string | null; currentWorkload: number; delta: number }>;
    totalLeads: number;
  }> {
    const { data } = await api.post<any>('/api/v1/leads/bulk-assign/preview', payload);
    return data?.data ?? data;
  },

  async getDocumentationAssignees(): Promise<{
    departmentId: string | null;
    users: Array<{ id: string; firstName: string | null; lastName: string | null; email: string }>;
  }> {
    const { data } = await api.get<any>('/api/v1/leads/bulk-assign/documentation-assignees');
    return data?.data ?? data;
  },

  async bulkAssign(payload: {
    leadIds: string[];
    mode: 'MANUAL' | 'AUTO';
    userId?: string;
    departmentId?: string;
  }): Promise<{ count: number }> {
    const { data } = await api.post<any>('/api/v1/leads/bulk-assign', payload);
    return data?.data ?? data;
  },

  async checkDuplicates(params: {
    email?: string;
    phone?: string;
    company?: string;
    firstName?: string;
    lastName?: string;
    excludeId?: string;
  }): Promise<DuplicateLead[]> {
    const query = new URLSearchParams();
    if (params.email) query.set('email', params.email);
    if (params.phone) query.set('phone', params.phone);
    if (params.company) query.set('company', params.company);
    if (params.firstName) query.set('firstName', params.firstName);
    if (params.lastName) query.set('lastName', params.lastName);
    if (params.excludeId) query.set('excludeId', params.excludeId);

    const { data } = await api.get<any>(`/api/v1/leads/check-duplicates?${query}`);
    return data?.data ?? [];
  },

  /** caseId: read in the context of a Documentation case the caller can see (case view). */
  async findById(id: string, caseId?: string): Promise<Lead> {
    const { data } = await api.get<Lead>(`/api/v1/leads/${id}`, caseId ? { params: { caseId } } : undefined);
    return data;
  },
};
