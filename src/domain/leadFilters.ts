import type { LeadSource, LeadPriority } from '../types';

/** The Leads filters, shared by the Leads and Pipeline pages. Values match the backend enums. '' = no constraint. */
export interface LeadFilters {
  source: LeadSource | '';
  priority: LeadPriority | '';
  /** '' = all · 'UNASSIGNED' · `user:<id>` · `role:<id>` */
  assignee: string;
}

export const LEAD_FILTER_KEYS = ['source', 'priority', 'assignee'] as const;

export const SOURCE_FILTER_OPTIONS: { value: LeadSource; label: string }[] = [
  { value: 'WEBSITE', label: 'Website' },
  { value: 'REFERRAL', label: 'Referral' },
  { value: 'COLD_CALL', label: 'Cold Call' },
  { value: 'EMAIL_CAMPAIGN', label: 'Email Campaign' },
  { value: 'SOCIAL_MEDIA', label: 'Social Media' },
  { value: 'TRADE_SHOW', label: 'Trade Show' },
  { value: 'OTHER', label: 'Other' },
];
export const PRIORITY_FILTER_OPTIONS: { value: LeadPriority; label: string }[] = [
  { value: 'CRITICAL', label: 'Critical' },
  { value: 'HIGH', label: 'High' },
  { value: 'MEDIUM', label: 'Medium' },
  { value: 'LOW', label: 'Low' },
];

/** Filters from the address bar. Unknown values are dropped, and so is an assignee the user has no control to clear. */
export function readLeadFilters(params: URLSearchParams, canAssign: boolean): LeadFilters {
  const assignee = params.get('assignee') ?? '';
  return {
    source: SOURCE_FILTER_OPTIONS.find(o => o.value === params.get('source'))?.value ?? '',
    priority: PRIORITY_FILTER_OPTIONS.find(o => o.value === params.get('priority'))?.value ?? '',
    assignee: canAssign && /^(UNASSIGNED|(user|role):[0-9a-f-]{36})$/i.test(assignee) ? assignee : '',
  };
}

/** The assignee filter as the API takes it. */
export function assigneeQuery(assignee: string): { ownerId?: string; roleId?: string } {
  if (assignee.startsWith('user:')) return { ownerId: assignee.slice(5) };
  if (assignee === 'UNASSIGNED')    return { ownerId: 'UNASSIGNED' };
  if (assignee.startsWith('role:')) return { roleId: assignee.slice(5) };
  return {};
}
