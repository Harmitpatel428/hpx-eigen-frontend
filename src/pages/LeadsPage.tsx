import { useState, useCallback, useEffect, useMemo, useRef, type CSSProperties } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Search, Plus, ListFilter, ArrowDownToLine, ArrowUpFromLine,
  X, Trash2,
  Building2, Calendar, MapPin,
  Copy, Check, UserCheck, ChevronDown, Users,
} from 'lucide-react';
import type { Lead, LeadStage, LeadSource, LeadPriority, CustomFieldDef } from '../types';
import { LEAD_STAGE_LABELS as STAGE_LABELS } from '../domain/leadStage';
import { effectiveStageForSearch } from '../domain/leadsQuery';
import { leadService } from '../services/lead.service';
import { leadContactsService, LeadContact } from '../services/lead-contacts.service';
import { customFieldService } from '../services/custom-field.service';
import { crmSettingsService } from '../services/crm-settings.service';
import { toast } from '../components/notifications/notify';
import { useAuth } from '../auth/context/AuthContext';
import { saveOriginalTokensForImpersonation } from '../components/layout/ImpersonationBanner';
import { tokenStorage } from '../auth/storage/tokenStorage';
import { api } from '../services/api';
import { ContextPanel } from '../components/layout/ContextPanel';
import { LeadModal } from '../components/leads/LeadModal';
import { LeadDetailPanel } from '../components/leads/LeadDetailPanel';
import { LeadImportWizard } from '../components/leads/LeadImportWizard';
import { LeadAssignModal } from '../components/leads/LeadAssignModal';
import { DeleteConfirm } from '../components/leads/DeleteConfirm';
import { StageFilterPills, STAGE_COLORS } from '../components/leads/StageFilterPills';
import { ActivitiesPage } from './ActivitiesPage';
import { WaitingAuthorityBadge } from '../components/leads/WaitingAuthorityBadge';
import { exportCSV } from '../utils/csv';
import { mergeLeadOwner, displayName, formatDateDMY } from '../utils/crm';
import { loadColourfulFilters, loadStageFilter, saveStageFilter } from '../utils/salesDashboardPrefs';
import type { AssignmentSummary, DealFilter } from '../services/lead.service';
import { normaliseCaseIdInput, isValidCaseId } from '../domain/caseId';

// ============================================================================
// HELPERS
// ============================================================================

// STAGE_LABELS now single-sourced from domain/leadStage (audit S-07).

// Advanced-filter options for the Filters panel (audit S-03). Values match the
// backend LeadSource / LeadPriority enums; the list query sends them through.
const SOURCE_FILTER_OPTIONS: { value: LeadSource; label: string }[] = [
  { value: 'WEBSITE', label: 'Website' },
  { value: 'REFERRAL', label: 'Referral' },
  { value: 'COLD_CALL', label: 'Cold Call' },
  { value: 'EMAIL_CAMPAIGN', label: 'Email Campaign' },
  { value: 'SOCIAL_MEDIA', label: 'Social Media' },
  { value: 'TRADE_SHOW', label: 'Trade Show' },
  { value: 'OTHER', label: 'Other' },
];
const PRIORITY_FILTER_OPTIONS: { value: LeadPriority; label: string }[] = [
  { value: 'CRITICAL', label: 'Critical' },
  { value: 'HIGH', label: 'High' },
  { value: 'MEDIUM', label: 'Medium' },
  { value: 'LOW', label: 'Low' },
];


// ?deal= and ?stage= come from the Overview cards and bars.
const DEAL_FILTER_LABELS: Record<DealFilter, string> = {
  open: 'Open deals',
  no_value: 'Open deals with no value',
  won: 'Won in the last 90 days',
  lost: 'Lost in the last 90 days',
  closed: 'Closed in the last 90 days',
};

// ============================================================================
// MAIN PAGE
// ============================================================================

// Owns the raw search text + 400ms debounce locally so each keystroke re-renders
// only this input, not the whole LeadsPage (and its full row list). Only the
// debounced value is lifted to the page.
function LeadSearchInput({ onDebouncedChange }: { onDebouncedChange: (v: string) => void }) {
  const [value, setValue] = useState('');
  useEffect(() => {
    const t = setTimeout(() => onDebouncedChange(value), 400);
    return () => clearTimeout(t);
  }, [value, onDebouncedChange]);
  return (
    <input
      className="input"
      placeholder="Search leads…"
      value={value}
      onChange={e => setValue(e.target.value)}
      style={{ paddingLeft: 30, width: '100%', height: 28, fontSize: 13, backgroundColor: 'transparent', border: '1px solid var(--border-medium)', borderRadius: 'var(--radius-sm)' }}
    />
  );
}

export function LeadsPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [caseIdInput, setCaseIdInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);
  const [modal, setModal]               = useState<{ mode: 'create' | 'edit'; lead?: Lead } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Lead | null>(null);
  const [showImportWizard, setShowImportWizard] = useState(false);
  const [selectedIds, setSelectedIds]   = useState<Set<string>>(new Set());
  const [bulkDeleteConfirm, setBulkDeleteConfirm] = useState(false);
  const [showAssignModal, setShowAssignModal] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const dealParam = searchParams.get('deal') ?? '';
  const dealFilter = Object.keys(DEAL_FILTER_LABELS).includes(dealParam) ? (dealParam as DealFilter) : undefined;
  // Session-scoped: defaults to NEW, survives refresh, cleared on logout (see AuthContext).
  // A link's ?stage= wins; a deal link without one means every stage.
  const [selectedStage, setSelectedStageState] = useState<LeadStage | ''>(() => {
    const linked = searchParams.get('stage') ?? '';
    if (Object.keys(STAGE_LABELS).includes(linked)) return linked as LeadStage;
    return dealFilter ? '' : loadStageFilter();
  });
  const dropParam = useCallback((key: string) => setSearchParams(prev => {
    const n = new URLSearchParams(prev); n.delete(key); return n;
  }, { replace: true }), [setSearchParams]);
  const setSelectedStage = useCallback((stage: LeadStage | '') => {
    saveStageFilter(stage);
    setSelectedStageState(stage);
    dropParam('stage'); // the pill now decides, not the link
  }, [dropParam]);
  const [colourfulFilters] = useState(loadColourfulFilters);
  const [assignmentFilter, setAssignmentFilter] = useState<'all' | 'assigned' | 'unassigned'>('all');
  // Role/assignee dropdown: '' = All · 'UNASSIGNED' · `user:<id>` · `role:<id>`
  const [assigneeFilter, setAssigneeFilter] = useState('');
  const [showAssigneeDropdown, setShowAssigneeDropdown] = useState(false);
  // Advanced filters (Filters panel — audit S-03). '' = no constraint.
  const [showFilters, setShowFilters] = useState(false);
  const [sourceFilter, setSourceFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const activeFilterCount = (sourceFilter ? 1 : 0) + (priorityFilter ? 1 : 0);
  const [page, setPage] = useState(1);
  const [allLeads, setAllLeads] = useState<Lead[]>([]);
  // A running search spans ALL stages (see effectiveStageForSearch). This does not
  // mutate the persisted selectedStage, so the intentional "New" default (S-01) and
  // its persistence are untouched — the stage constraint is only dropped from the
  // query while searching.
  const effectiveStage = effectiveStageForSearch(selectedStage, debouncedSearch);
  const filterKey = `${debouncedSearch}||${effectiveStage}||${assigneeFilter}||${sourceFilter}||${priorityFilter}||${dealFilter ?? ''}`;
  const prevFilterKey = useRef(filterKey);

  const assigneeParams = useMemo(() => {
    if (assigneeFilter.startsWith('user:')) return { ownerId: assigneeFilter.slice(5) };
    if (assigneeFilter === 'UNASSIGNED')    return { ownerId: 'UNASSIGNED' };
    if (assigneeFilter.startsWith('role:')) return { roleId: assigneeFilter.slice(5) };
    return {};
  }, [assigneeFilter]);

  const { data: leadsResponse, isLoading, isFetching } = useQuery({
    queryKey: ['leads', { search: debouncedSearch, stage: effectiveStage, page, assignee: assigneeFilter, source: sourceFilter, priority: priorityFilter, deal: dealFilter }],
    queryFn: () => leadService.findAll({ search: debouncedSearch || undefined, stage: effectiveStage || undefined, source: sourceFilter || undefined, priority: priorityFilter || undefined, deal: dealFilter, pageSize: 100, page, ...assigneeParams }),
    staleTime: 30_000,
  });

  useEffect(() => {
    if (prevFilterKey.current !== filterKey) {
      prevFilterKey.current = filterKey;
      setPage(1);
      setAllLeads([]);
    }
  }, [filterKey]);

  useEffect(() => {
    if (!leadsResponse?.data) return;
    if (leadsResponse.page === 1) {
      setAllLeads(leadsResponse.data);
    } else {
      setAllLeads(prev => [...prev, ...leadsResponse.data]);
    }
  }, [leadsResponse]);

  const stageCountFilters = useMemo(() => ({
    ...assigneeParams,
    source: sourceFilter || undefined,
    priority: priorityFilter || undefined,
    search: debouncedSearch || undefined,
    deal: dealFilter,
  }), [assigneeParams, sourceFilter, priorityFilter, debouncedSearch, dealFilter]);
  const { data: stageCounts = {} } = useQuery<Record<string, number>>({
    queryKey: ['lead-stage-counts', stageCountFilters],
    queryFn: () => leadService.stageCounts(stageCountFilters),
    staleTime: 30_000,
  });

  const { permissions } = useAuth();
  const canAssign = permissions.can('lead:assign');
  const { data: assignmentSummary } = useQuery<AssignmentSummary>({
    queryKey: ['lead-assignment-summary'],
    queryFn: () => leadService.assignmentSummary(),
    enabled: canAssign,
    staleTime: 30_000,
  });

  const assigneeLabel = (() => {
    if (!assigneeFilter) return 'Role / Assignee';
    if (assigneeFilter === 'UNASSIGNED') return 'Unassigned';
    for (const g of assignmentSummary?.roleGroups ?? []) {
      if (assigneeFilter === `role:${g.roleId}`) return `All ${g.roleName}`;
      for (const u of g.users) {
        if (assigneeFilter === `user:${u.userId}`) return displayName({ ...u, id: u.userId });
      }
    }
    return 'Role / Assignee';
  })();

  const { data: crmSettings } = useQuery({
    queryKey: ['crm-settings'],
    queryFn: () => crmSettingsService.get(),
    staleTime: 5 * 60 * 1000,
  });
  const companyFirst = crmSettings?.leadHeaderPreference === 'company';
  const canImpersonate = permissions.can('user:impersonate') && !!crmSettings?.allowImpersonation;
  const [impersonatingId, setImpersonatingId] = useState<string | null>(null);

  const handleImpersonate = useCallback(async (ownerId: string) => {
    if (impersonatingId) return;
    setImpersonatingId(ownerId);
    try {
      const res = await api.post('/api/v1/sessions/impersonate', { targetUserId: ownerId });
      saveOriginalTokensForImpersonation();
      tokenStorage.set({
        accessToken: res.data.accessToken,
        sessionId: res.data.impersonationSessionId,
        userId: res.data.impersonatedUser.id,
      });
      window.location.reload();
    } catch (err: any) {
      toast.error(err?.response?.data?.error?.message ?? 'Failed to start impersonation.');
      setImpersonatingId(null);
    }
  }, [impersonatingId]);

  const { data: fieldDefs = [] } = useQuery<CustomFieldDef[]>({
    queryKey: ['custom-fields'],
    queryFn: () => customFieldService.list(),
    staleTime: 60_000,
  });

  const leads: Lead[] = useMemo(() => {
    if (assignmentFilter === 'assigned')   return allLeads.filter(l => !!l.owner);
    if (assignmentFilter === 'unassigned') return allLeads.filter(l => !l.owner);
    return allLeads;
  }, [allLeads, assignmentFilter]);
  const totalCount = leadsResponse?.total ?? allLeads.length;
  const hasMore    = allLeads.length > 0 && allLeads.length < totalCount;
  // Header summary reads the dataset, not the active filter (audit S-04):
  // "total" = every lead the user can see (sum of stage counts), "new" = leads
  // in the NEW *stage* (not the NEW lifecycle status, which is almost always all).
  // stageCounts is scope-filtered but tab/search-independent, so both stay stable.
  const stageCountTotal = Object.values(stageCounts).reduce((s, n) => s + n, 0);
  const hasActiveFilters = !!(assigneeFilter || sourceFilter || priorityFilter || debouncedSearch || dealFilter);
  const datasetTotal = hasActiveFilters ? totalCount : (stageCountTotal || totalCount);
  const newStageCount = stageCounts['NEW'] ?? 0;

  const deleteMutation = useMutation({
    mutationFn: (id: string) => leadService.softDelete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['leads'] });
      queryClient.invalidateQueries({ queryKey: ['leads-deleted'] });
      queryClient.invalidateQueries({ queryKey: ['lead-stage-counts'] });
      queryClient.invalidateQueries({ queryKey: ['lead-assignment-summary'] });
      queryClient.invalidateQueries({ queryKey: ['lead-activities'] });
      toast.success('Lead moved to Recycle Bin');
      setDeleteTarget(null);
      setSelectedLead(null);
    },
    onError: (err: any) => {
      // Keep the confirm dialog open — the lead was not deleted.
      // Surface HTTP status when the server sent no structured message, so
      // 403/404/500 from prod are diagnosable from the toast alone.
      toast.error(err?.response?.data?.error?.message ?? err?.response?.data?.message ?? `Failed to delete lead${err?.response?.status ? ` (HTTP ${err.response.status})` : ''}.`);
    },
  });

  const handleModalSuccess = useCallback((updated?: Lead | null) => {
    queryClient.invalidateQueries({ queryKey: ['leads'] });
    queryClient.invalidateQueries({ queryKey: ['lead-stage-counts'] });
    queryClient.invalidateQueries({ queryKey: ['lead-assignment-summary'] });
    queryClient.invalidateQueries({ queryKey: ['lead-activities'] });
    setModal(null);
    // Sync the open detail panel with the saved server state
    if (updated) {
      setSelectedLead(prev => prev ? mergeLeadOwner(prev, updated) : prev);
      queryClient.invalidateQueries({ queryKey: ['lead-contacts', updated.id] });
    }
  }, [queryClient]);

  const handleDeleteConfirm = useCallback(() => {
    if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
  }, [deleteTarget, deleteMutation]);

  const handleClosePanel = useCallback(() => setSelectedLead(null), []);

  const fmtExportDate = (v: string | null | undefined, utc = false): string => formatDateDMY(v, { utc });

  // Export pulls full-fidelity rows from GET /leads/export (server-side), so
  // every stored field is included regardless of pagination or page filters.
  const [exporting, setExporting] = useState(false);

  const exportViaServer = useCallback(async (ids?: string[], filename = 'leads-export') => {
    setExporting(true);
    try {
      const source = await leadService.exportLeads(
        ids
          ? { ids }
          // Match the list: a search spans all stages, so export what the user sees.
          : { search: debouncedSearch || undefined, stage: (debouncedSearch ? undefined : selectedStage) || undefined, source: sourceFilter || undefined, priority: priorityFilter || undefined, deal: dealFilter, ...assigneeParams }
      );
      if (source.length === 0) {
        toast.info('No leads match the current selection.');
        return;
      }
      const STATIC_HEADERS = [
        'First Name','Last Name','Email','Phone','Company',
        'Source','Status','Stage','Priority',
        'Score','Expected Value','Expected Close Date','Follow-Up Date',
        'Country','State','City','Area','Postal Code','Full Address',
        'Owner ID','Owner Name','Owner Role','Assigned By (Manager ID)','Tags',
        'Notes','Notes Count','Created Date','Updated Date',
      ];
      const cfHeaders = fieldDefs.map(f => f.name);
      const rows = source.map(l => {
        const stored: Array<{ fieldId: string; value: string | null }> =
          Array.isArray((l as any).customFieldValues) ? (l as any).customFieldValues : [];
        const tagStr = Array.isArray((l as any).tags) ? (l as any).tags.map((t: any) => t.name).join(', ') : '';
        // Real notes live in LeadNote (notesText); legacy scalar kept first so no stored data drops
        const noteStr = [(l as any).notes ?? '', (l as any).notesText ?? ''].filter(Boolean).join('\n');
        const ownerLabel = (l as any).owner
          ? [(l as any).owner.firstName, (l as any).owner.lastName].filter(Boolean).join(' ')
          : '';
        const row: Record<string, unknown> = {
          'First Name': l.firstName, 'Last Name': l.lastName,
          'Email': l.email ?? '', 'Phone': l.phone ?? '', 'Company': l.company ?? '',
          'Source': l.source ?? '', 'Status': l.status ?? '', 'Stage': l.stage ?? '',
          'Priority': l.priority ?? '',
          'Score': l.score ?? '', 'Expected Value': l.expectedValue ?? '',
          'Expected Close Date': fmtExportDate(l.expectedCloseDate, true),
          'Follow-Up Date': fmtExportDate(l.followUpDate, true),
          'Country': l.country ?? '', 'State': l.state ?? '', 'City': l.city ?? '',
          'Area': l.area ?? '', 'Postal Code': l.postalCode ?? '',
          'Full Address': (l as any).freeformAddress ?? '',
          'Owner ID': l.ownerId ?? '', 'Owner Name': ownerLabel,
          'Owner Role': ((l as any).owner?.roleNames ?? []).join(', '),
          'Assigned By (Manager ID)': (l as any).managerId ?? '',
          'Tags': tagStr,
          'Notes': noteStr,
          'Notes Count': (l as any).notesCount ?? 0,
          'Created Date': fmtExportDate(l.createdAt),
          'Updated Date': fmtExportDate(l.updatedAt),
          // Every associated number except the primary (which stays in `Phone`).
          // Export-only column — deliberately NOT a csv.ts import alias, so a
          // round-trip import auto-skips it. Kept as the final column.
          'Additional Numbers': Array.isArray((l as any).allPhones) ? (l as any).allPhones.join('; ') : '',
        };
        fieldDefs.forEach(f => {
          const v = stored.find(sv => sv.fieldId === f.id);
          row[f.name] = v?.value ?? '';
        });
        return row;
      });
      // `Additional Numbers` is appended AFTER the custom-field headers so every
      // existing column keeps its exact position (import-compat preserved).
      exportCSV(filename, [...STATIC_HEADERS, ...cfHeaders, 'Additional Numbers'], rows);
      toast.success(`Exported ${rows.length} lead${rows.length !== 1 ? 's' : ''}`);
    } catch (err: any) {
      toast.error(err?.response?.data?.error?.message ?? 'Export failed.');
    } finally {
      setExporting(false);
    }
  }, [debouncedSearch, selectedStage, sourceFilter, priorityFilter, assigneeParams, fieldDefs]);

  const handleExport = useCallback(() => { void exportViaServer(undefined, 'leads-export'); }, [exportViaServer]);

  const handleExportSelected = useCallback(() => {
    const ids = leads.filter(l => selectedIds.has(l.id)).map(l => l.id);
    if (ids.length === 0) return;
    void exportViaServer(ids, 'leads-selected-export');
  }, [leads, selectedIds, exportViaServer]);

  const bulkDeleteMutation = useMutation({
    mutationFn: (ids: string[]) => leadService.bulkDelete(ids),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['leads'] });
      queryClient.invalidateQueries({ queryKey: ['leads-deleted'] });
      queryClient.invalidateQueries({ queryKey: ['lead-stage-counts'] });
      queryClient.invalidateQueries({ queryKey: ['lead-assignment-summary'] });
      toast.success('Leads moved to Recycle Bin');
      setSelectedIds(new Set());
      setBulkDeleteConfirm(false);
    },
    onError: (err: any) => {
      // Same diagnosability rule as single delete: bare status beats a generic
      // message when prod returns 403 (permission not seeded), 404 (stale
      // deploy) or 500 (audit write failure after a partial delete).
      toast.error(err?.response?.data?.error?.message ?? err?.response?.data?.message ?? `Failed to delete leads${err?.response?.status ? ` (HTTP ${err.response.status})` : ''}.`);
    },
  });

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);

  const toggleSelectAll = useCallback(() => {
    setSelectedIds(prev => prev.size === leads.length ? new Set() : new Set(leads.map(l => l.id)));
  }, [leads]);

  const allSelected = leads.length > 0 && selectedIds.size === leads.length;

  const gridCols = '32px minmax(240px,1.4fr) minmax(240px,1.4fr) minmax(100px,0.75fr) minmax(120px,0.85fr) minmax(90px,0.7fr)';

  const normalisedCaseId = normaliseCaseIdInput(caseIdInput);
  const isCaseIdValid = isValidCaseId(normalisedCaseId);

  const [view, setView] = useState<'leads' | 'activities'>('leads');

  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      {/* HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4" style={{ padding: '4px 12px' }}>
        <div>
          <h1 className="type-title">{view === 'activities' ? 'Activities' : 'Leads'}</h1>
          {view === 'leads' && (
          <p className="type-body">
            {isLoading && allLeads.length === 0 ? 'Loading…' : hasActiveFilters ? `${totalCount} result${totalCount !== 1 ? 's' : ''}` : `${datasetTotal} total · ${newStageCount} new`}
          </p>
          )}
        </div>
        {/* Lead-only toolbar — hidden on the Activities tab (it carries its own controls) */}
        {view === 'leads' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {selectedStage === 'QUALIFIED' && (
              <div style={{ position: 'relative', width: 190 }}>
                <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-tertiary)' }} />
                <input
                  className="input case-id-input"
                  aria-label="Search by Case ID"
                  value={caseIdInput}
                  onChange={e => setCaseIdInput(e.target.value.toUpperCase())}
                  placeholder="Case ID (HPX-XXXX-XXXX)"
                  style={{ paddingLeft: 30, width: '100%', height: 28, fontSize: 13, backgroundColor: 'transparent', border: '1px solid var(--border-medium)', borderRadius: 'var(--radius-sm)' }}
                />
              </div>
            )}
            <div style={{ position: 'relative', width: 190 }}>
              <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-tertiary)' }} />
              <LeadSearchInput onDebouncedChange={setDebouncedSearch} />
            </div>
          </div>
          {selectedStage === 'QUALIFIED' && isCaseIdValid && (
            <>
              <button onClick={() => { setCaseIdInput(''); navigate(`/documentation?caseId=${encodeURIComponent(normalisedCaseId)}`); }} style={{ fontSize: 12, padding: '4px 10px', height: 28, borderRadius: 7, border: '1px solid var(--border-medium)', background: 'var(--bg-subtle)', color: 'var(--text-primary)', cursor: 'pointer', fontWeight: 500 }}>Open case</button>
              <button onClick={() => { setCaseIdInput(''); navigate(`/portal-preview/${encodeURIComponent(normalisedCaseId)}`); }} style={{ fontSize: 12, padding: '4px 10px', height: 28, borderRadius: 7, border: 'none', background: '#475569', color: '#fff', cursor: 'pointer', fontWeight: 500 }}>Portal preview</button>
            </>
          )}
          {/* ROLE / ASSIGNEE FILTER — custom popover dropdown */}
          {canAssign && (
            <div style={{ position: 'relative' }}>
              <button
                className="btn-ghost"
                aria-expanded={showAssigneeDropdown}
                aria-haspopup="listbox"
                onClick={() => setShowAssigneeDropdown(v => !v)}
                style={{ height: 28, padding: '0 8px', fontSize: 13, gap: 4, color: assigneeFilter ? 'var(--color-primary)' : 'var(--text-secondary)' }}
              >
                <Users size={14} /> {assigneeLabel}{assigneeFilter ? '' : ' · All'} <ChevronDown size={12} style={{ opacity: 0.5 }} />
              </button>
              {showAssigneeDropdown && (
                <>
                  <div onClick={() => setShowAssigneeDropdown(false)} style={{ position: 'fixed', inset: 0, zIndex: 40 }} />
                  <div role="listbox" aria-label="Filter by role or assignee" style={{ position: 'absolute', top: 'calc(100% + 6px)', left: 0, zIndex: 50, minWidth: 220, maxWidth: 280, maxHeight: 360, overflowY: 'auto', background: 'var(--bg-app)', border: '1px solid var(--border-medium)', borderRadius: 10, boxShadow: '0 8px 24px rgba(0,0,0,0.12)', padding: '6px 0' }}>
                    {/* All */}
                    <button role="option" aria-selected={!assigneeFilter} onClick={() => { setAssigneeFilter(''); setShowAssigneeDropdown(false); }}
                      style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', padding: '7px 12px', fontSize: 13, background: !assigneeFilter ? 'var(--bg-subtle)' : 'transparent', color: 'var(--text-primary)', border: 'none', cursor: 'pointer', textAlign: 'left' }}
                      onMouseEnter={e => { if (assigneeFilter) (e.currentTarget.style.background = 'var(--bg-subtle)'); }}
                      onMouseLeave={e => { if (assigneeFilter) (e.currentTarget.style.background = 'transparent'); }}
                    >
                      <span style={{ fontWeight: !assigneeFilter ? 600 : 400 }}>All</span>
                      {!assigneeFilter && <Check size={14} style={{ color: 'var(--color-primary)', flexShrink: 0 }} />}
                    </button>
                    {/* Unassigned */}
                    {assignmentSummary && assignmentSummary.unassigned > 0 && (
                      <button role="option" aria-selected={assigneeFilter === 'UNASSIGNED'} onClick={() => { setAssigneeFilter('UNASSIGNED'); setShowAssigneeDropdown(false); }}
                        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', padding: '7px 12px', fontSize: 13, background: assigneeFilter === 'UNASSIGNED' ? 'var(--bg-subtle)' : 'transparent', color: 'var(--text-primary)', border: 'none', cursor: 'pointer', textAlign: 'left' }}
                        onMouseEnter={e => { if (assigneeFilter !== 'UNASSIGNED') (e.currentTarget.style.background = 'var(--bg-subtle)'); }}
                        onMouseLeave={e => { if (assigneeFilter !== 'UNASSIGNED') (e.currentTarget.style.background = 'transparent'); }}
                      >
                        <span style={{ fontWeight: assigneeFilter === 'UNASSIGNED' ? 600 : 400 }}>Unassigned</span>
                        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>{assignmentSummary.unassigned}</span>
                          {assigneeFilter === 'UNASSIGNED' && <Check size={14} style={{ color: 'var(--color-primary)', flexShrink: 0 }} />}
                        </span>
                      </button>
                    )}
                    {/* Role groups */}
                    {(assignmentSummary?.roleGroups ?? []).map(g => {
                      const roleTotal = g.users.reduce((s, u) => s + u.count, 0);
                      const roleVal = `role:${g.roleId}`;
                      return (
                        <div key={g.roleId}>
                          <div style={{ height: 1, background: 'var(--border-medium)', margin: '4px 12px' }} />
                          <div style={{ padding: '6px 12px 2px', fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-tertiary)' }}>{g.roleName}</div>
                          <button role="option" aria-selected={assigneeFilter === roleVal} onClick={() => { setAssigneeFilter(roleVal); setShowAssigneeDropdown(false); }}
                            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', padding: '7px 12px', fontSize: 13, background: assigneeFilter === roleVal ? 'var(--bg-subtle)' : 'transparent', color: 'var(--text-primary)', border: 'none', cursor: 'pointer', textAlign: 'left' }}
                            onMouseEnter={e => { if (assigneeFilter !== roleVal) (e.currentTarget.style.background = 'var(--bg-subtle)'); }}
                            onMouseLeave={e => { if (assigneeFilter !== roleVal) (e.currentTarget.style.background = 'transparent'); }}
                          >
                            <span style={{ fontWeight: assigneeFilter === roleVal ? 600 : 400 }}>All {g.roleName}</span>
                            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>{roleTotal}</span>
                              {assigneeFilter === roleVal && <Check size={14} style={{ color: 'var(--color-primary)', flexShrink: 0 }} />}
                            </span>
                          </button>
                          {g.users.map(u => {
                            const uVal = `user:${u.userId}`;
                            const name = displayName({ ...u, id: u.userId });
                            return (
                              <button key={u.userId} role="option" aria-selected={assigneeFilter === uVal} onClick={() => { setAssigneeFilter(uVal); setShowAssigneeDropdown(false); }}
                                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', padding: '7px 12px 7px 24px', fontSize: 13, background: assigneeFilter === uVal ? 'var(--bg-subtle)' : 'transparent', color: 'var(--text-primary)', border: 'none', cursor: 'pointer', textAlign: 'left' }}
                                onMouseEnter={e => { if (assigneeFilter !== uVal) (e.currentTarget.style.background = 'var(--bg-subtle)'); }}
                                onMouseLeave={e => { if (assigneeFilter !== uVal) (e.currentTarget.style.background = 'transparent'); }}
                              >
                                <span style={{ fontWeight: assigneeFilter === uVal ? 600 : 400 }}>{name}</span>
                                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                  <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>{u.count}</span>
                                  {assigneeFilter === uVal && <Check size={14} style={{ color: 'var(--color-primary)', flexShrink: 0 }} />}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}
          {/* FILTERS — real popover wired to the list query (Source + Priority,
              both server-supported). Previously an inert button (audit S-03). */}
          <div style={{ position: 'relative' }}>
            <button
              className="btn-ghost"
              aria-expanded={showFilters}
              aria-haspopup="true"
              onClick={() => setShowFilters(v => !v)}
              style={{ height: 28, padding: '0 8px', fontSize: 13, color: activeFilterCount > 0 ? 'var(--color-primary)' : 'var(--text-secondary)' }}
            >
              <ListFilter size={14} style={{ marginRight: 4 }} /> Filters{activeFilterCount > 0 ? ` · ${activeFilterCount}` : ''}
            </button>
            {showFilters && (
              <>
                <div onClick={() => setShowFilters(false)} style={{ position: 'fixed', inset: 0, zIndex: 40 }} />
                <div role="dialog" aria-label="Lead filters" style={{ position: 'absolute', top: 'calc(100% + 6px)', right: 0, zIndex: 50, width: 240, background: 'var(--bg-app)', border: '1px solid var(--border-medium)', borderRadius: 10, boxShadow: '0 8px 24px rgba(0,0,0,0.12)', padding: 12 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-tertiary)', marginBottom: 8 }}>Filters</div>
                  <label style={{ display: 'block', fontSize: 11, color: 'var(--text-secondary)', marginBottom: 4 }}>Source</label>
                  <select value={sourceFilter} onChange={e => setSourceFilter(e.target.value)} aria-label="Filter by source" style={{ width: '100%', height: 30, fontSize: 13, marginBottom: 10, background: 'transparent', border: '1px solid var(--border-medium)', borderRadius: 6, color: 'var(--text-primary)' }}>
                    <option value="">All sources</option>
                    {SOURCE_FILTER_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                  <label style={{ display: 'block', fontSize: 11, color: 'var(--text-secondary)', marginBottom: 4 }}>Priority</label>
                  <select value={priorityFilter} onChange={e => setPriorityFilter(e.target.value)} aria-label="Filter by priority" style={{ width: '100%', height: 30, fontSize: 13, marginBottom: 12, background: 'transparent', border: '1px solid var(--border-medium)', borderRadius: 6, color: 'var(--text-primary)' }}>
                    <option value="">All priorities</option>
                    {PRIORITY_FILTER_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <button onClick={() => { setSourceFilter(''); setPriorityFilter(''); }} disabled={activeFilterCount === 0} style={{ fontSize: 12, color: activeFilterCount ? 'var(--text-secondary)' : 'var(--text-tertiary)', background: 'none', border: 'none', cursor: activeFilterCount ? 'pointer' : 'default', padding: 0 }}>Clear</button>
                    <button onClick={() => setShowFilters(false)} style={{ fontSize: 12, fontWeight: 600, color: '#fff', background: '#0f172a', border: 'none', borderRadius: 6, padding: '5px 12px', cursor: 'pointer' }}>Done</button>
                  </div>
                </div>
              </>
            )}
          </div>
          {/* Import creates leads — the server requires lead:create, so don't offer it to roles without it. */}
          {permissions.can('lead:create') && (
            <button className="btn-ghost" style={{ height: 28, padding: '0 8px', fontSize: 13, color: 'var(--text-secondary)' }} onClick={() => setShowImportWizard(true)}><ArrowDownToLine size={14} style={{ marginRight: 4 }} /> Import</button>
          )}
          <button className="btn-ghost" style={{ height: 28, padding: '0 8px', fontSize: 13, color: 'var(--text-secondary)' }} disabled={exporting} onClick={handleExport}><ArrowUpFromLine size={14} style={{ marginRight: 4 }} /> {exporting ? 'Exporting…' : 'Export'}</button>
          <div style={{ width: 1, height: 16, backgroundColor: 'var(--border-medium)', margin: '0 4px' }} />
          <button className="btn btn-primary" style={{ height: 28, padding: '0 12px', fontSize: 13, borderRadius: 'var(--radius-sm)' }} onClick={() => setModal({ mode: 'create' })}>
            <Plus size={14} style={{ marginRight: 4 }} /> New Lead
          </button>
        </div>
        )}
      </div>

      {dealFilter && view === 'leads' && (
        <button type="button" className="btn btn-secondary" onClick={() => dropParam('deal')} aria-label={`Remove filter: ${DEAL_FILTER_LABELS[dealFilter]}`}
          style={{ alignSelf: 'flex-start', height: 24, padding: '0 10px', fontSize: 12, gap: 6, margin: '0 12px var(--space-3)' }}>
          {DEAL_FILTER_LABELS[dealFilter]} <X size={12} aria-hidden="true" />
        </button>
      )}

      {/* Leads vs Activities view toggle — parity with Documentation's Cases/Activities */}
      <div role="tablist" aria-label="Sales view" style={{ display: 'flex', gap: 4, margin: '0 12px var(--space-3)' }}>
        {(['leads', 'activities'] as const).map(v => (
          <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)}
            style={{
              height: 28, padding: '0 14px', fontSize: 13, fontWeight: view === v ? 600 : 450,
              background: view === v ? 'var(--bg-muted)' : 'transparent',
              color: view === v ? 'var(--text-primary)' : 'var(--text-tertiary)',
              border: '1px solid var(--border-medium)', borderRadius: 6, cursor: 'pointer',
            }}>
            {v === 'leads' ? 'Leads' : 'Activities'}
          </button>
        ))}
      </div>

      {view === 'activities' ? <ActivitiesPage embedded assigneeParams={assigneeParams} /> : (
      <>
      <StageFilterPills
        selectedStage={selectedStage}
        stageCounts={stageCounts}
        colourfulFilters={colourfulFilters}
        onSelect={(s) => { setSelectedStage(s); }}
      />


      {/* ASSIGNMENT SUMMARY — replaced by the Role / Assignee dropdown in the header */}

      {/* BULK ACTIONS TOOLBAR */}
      {selectedIds.size > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 14px', marginBottom: 12, background: 'var(--bg-muted)', border: '1px solid var(--border-medium)', borderRadius: 'var(--radius-md)', fontSize: 13 }}>
          <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{selectedIds.size} selected</span>
          <div style={{ width: 1, height: 16, background: 'var(--border-medium)' }} />
          <button className="btn-ghost" style={{ height: 26, padding: '0 10px', fontSize: 12, color: '#2563eb' }} onClick={() => setShowAssignModal(true)}>
            <UserCheck size={12} style={{ marginRight: 4 }} /> Assign
          </button>
          <button className="btn-ghost" style={{ height: 26, padding: '0 10px', fontSize: 12, color: '#dc2626' }} onClick={() => setBulkDeleteConfirm(true)}>
            <Trash2 size={12} style={{ marginRight: 4 }} /> Delete
          </button>
          <button className="btn-ghost" style={{ height: 26, padding: '0 10px', fontSize: 12, color: 'var(--text-secondary)' }} disabled={exporting} onClick={handleExportSelected}>
            <ArrowUpFromLine size={12} style={{ marginRight: 4 }} /> {exporting ? 'Exporting…' : 'Export Selected'}
          </button>
          <div style={{ flex: 1 }} />
          <button className="btn-ghost" style={{ height: 26, padding: '0 10px', fontSize: 12, color: 'var(--text-tertiary)' }} onClick={() => setSelectedIds(new Set())}>
            <X size={12} style={{ marginRight: 4 }} /> Clear
          </button>
        </div>
      )}

      {/* DATA GRID */}
      <div style={{ flex: 1, overflow: 'auto', width: '100%' }}>
        <div style={{ width: '100%', overflow: 'visible' }}>
          {/* Header — always rendered so a zero-match filter never removes the table shell */}
            <div style={{ display: 'grid', gridTemplateColumns: gridCols, gap: 10, padding: '8px 12px', borderBottom: '1px solid var(--border-strong)', position: 'sticky', top: 0, backgroundColor: 'var(--bg-app)', zIndex: 10, fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.02em' }}>
              <div style={{ display: 'flex', alignItems: 'center' }}>
                <input type="checkbox" checked={allSelected} onChange={toggleSelectAll} style={{ width: 14, height: 14, accentColor: '#0f172a', cursor: 'pointer' }} aria-label="Select all leads" />
              </div>
              {companyFirst
                ? <><div>Company</div><div>Lead</div></>
                : <><div>Lead</div><div>Company</div></>
              }
              <button
                onClick={() => setAssignmentFilter(f => f === 'all' ? 'assigned' : f === 'assigned' ? 'unassigned' : 'all')}
                title={assignmentFilter === 'all' ? 'Show all' : assignmentFilter === 'assigned' ? 'Showing assigned' : 'Showing unassigned'}
                style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: 'inherit', fontWeight: 'inherit', color: assignmentFilter !== 'all' ? 'var(--color-primary)' : 'inherit', textTransform: 'inherit', letterSpacing: 'inherit', display: 'flex', alignItems: 'center', gap: 3, fontFamily: 'inherit' }}
              >
                Assigned
                <span style={{ fontSize: 9, opacity: assignmentFilter === 'all' ? 0.4 : 1 }}>
                  {assignmentFilter === 'assigned' ? '▲' : assignmentFilter === 'unassigned' ? '▼' : '⇅'}
                </span>
              </button>
              <div>Contact</div><div>Stage</div>
            </div>

            {/* Body — loading/empty states live inside the grid shell */}
            {isLoading && allLeads.length === 0 ? (
              <div className="type-ui" style={{ color: 'var(--text-tertiary)', padding: 'var(--space-4)' }}>Loading leads…</div>
            ) : leads.length === 0 ? (
              <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-tertiary)' }}>
                <p style={{ marginBottom: '0.5rem', fontWeight: 500 }}>No leads found</p>
                {/* Non-stage refinements (assignment toggle, assignee dropdown, Filters
                    panel, search) get an accurate "nothing matched" message so an
                    empty subset no longer reads as "you have no leads" (audit S-02).
                    The stage-tab path is deliberately untouched to preserve the
                    intentional S-01 default-view behaviour. */}
                <p style={{ fontSize: 13 }}>{
                  debouncedSearch
                    ? `No results for "${debouncedSearch}"`
                    : (assignmentFilter !== 'all' || assigneeFilter || activeFilterCount > 0)
                    ? 'No leads match the current filters.'
                    : 'Create your first lead to get started'
                }</p>
              </div>
            ) : (
            <>
            <div>
              {leads.map(lead => {
                const ss = STAGE_COLORS[lead.stage ?? 'NEW'] ?? STAGE_COLORS.NEW;
                const isChecked = selectedIds.has(lead.id);
                const recentlyWorked = lead.lastMeaningfulActivityAt
                  ? (Date.now() - new Date(lead.lastMeaningfulActivityAt).getTime()) < 86_400_000
                  : false;
                return (
                  <div key={lead.id} className="dense-row" onClick={() => setSelectedLead(lead)} style={{ display: 'grid', gridTemplateColumns: gridCols, gap: 10, padding: '8px 12px', minHeight: 51, borderBottom: '1px solid var(--border-light)', fontSize: 13, alignItems: 'center', cursor: 'pointer', background: isChecked ? 'rgba(37, 99, 235,0.04)' : undefined }}>

                    {/* Checkbox */}
                    <div style={{ display: 'flex', alignItems: 'center' }} onClick={e => e.stopPropagation()}>
                      <input type="checkbox" checked={isChecked} onChange={() => toggleSelect(lead.id)} style={{ width: 14, height: 14, accentColor: '#0f172a', cursor: 'pointer' }} aria-label={`Select ${lead.firstName} ${lead.lastName}`} />
                    </div>

                    {/* Primary + Secondary identity columns (swap based on org preference) */}
                    {companyFirst ? (
                      <>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, overflow: 'hidden' }}>
                          <div style={{ position: 'relative', flexShrink: 0 }}>
                            <div style={{ width: 22, height: 22, borderRadius: '4px', background: 'linear-gradient(135deg,#0f172a 0%,#334155 100%)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 9, fontWeight: 700 }}>
                              {(lead.company?.[0] ?? '?').toUpperCase()}
                            </div>
                            {recentlyWorked && <span style={{ position: 'absolute', top: -2, right: -2, width: 5, height: 5, borderRadius: '50%', background: '#22c55e', border: '1px solid var(--bg-app)' }} title="Recently worked" />}
                          </div>
                          <span style={{ fontWeight: 500, whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' }}>{lead.company || 'Unnamed'}</span>
                        </div>
                        <div style={{ color: 'var(--text-secondary)', whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden', fontSize: 12 }}>
                          {lead.firstName} {lead.lastName}
                        </div>
                      </>
                    ) : (
                      <>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, overflow: 'hidden' }}>
                          <div style={{ position: 'relative', flexShrink: 0 }}>
                            <div style={{ width: 22, height: 22, borderRadius: '4px', background: 'linear-gradient(135deg,#0f172a 0%,#334155 100%)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 9, fontWeight: 700 }}>
                              {lead.firstName[0]}{lead.lastName[0]}
                            </div>
                            {recentlyWorked && <span style={{ position: 'absolute', top: -2, right: -2, width: 5, height: 5, borderRadius: '50%', background: '#22c55e', border: '1px solid var(--bg-app)' }} title="Recently worked" />}
                          </div>
                          <span style={{ fontWeight: 500, whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' }}>{lead.firstName} {lead.lastName}</span>
                        </div>
                        <div style={{ color: 'var(--text-secondary)', whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden', fontSize: 12 }}>
                          {lead.company || <span style={{ color: 'var(--text-tertiary)' }}>—</span>}
                        </div>
                      </>
                    )}

                    {/* Assigned */}
                    <div style={{ overflow: 'hidden' }}>
                      {lead.owner ? (
                        canImpersonate ? (
                          <button
                            style={{ background: 'rgba(37, 99, 235,0.08)', border: 'none', borderRadius: 3, padding: '1px 5px', fontSize: 12, color: impersonatingId === lead.owner.id ? 'var(--text-tertiary)' : 'var(--color-primary)', fontWeight: 500, cursor: impersonatingId ? 'not-allowed' : 'pointer', whiteSpace: 'nowrap', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', display: 'block', textAlign: 'left', fontFamily: 'inherit', opacity: impersonatingId && impersonatingId !== lead.owner.id ? 0.5 : 1 }}
                            title="View as this user"
                            aria-label={`Enter account of ${[lead.owner.firstName, lead.owner.lastName].filter(Boolean).join(' ')}`}
                            disabled={!!impersonatingId}
                            onClick={(e) => { e.stopPropagation(); handleImpersonate(lead.owner!.id); }}
                          >
                            {impersonatingId === lead.owner.id ? 'Entering…' : ([lead.owner.firstName, lead.owner.lastName].filter(Boolean).join(' ') || '—')}
                          </button>
                        ) : (
                          <span style={{ fontSize: 12, color: 'var(--text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', display: 'block' }}>
                            {[lead.owner.firstName, lead.owner.lastName].filter(Boolean).join(' ') || '—'}
                          </span>
                        )
                      ) : (
                        <span style={{ fontSize: 12, color: 'var(--text-tertiary)', fontStyle: 'italic' }}>Unassigned</span>
                      )}
                    </div>

                    {/* Contact — list shows lead-record data; panel shows resolved primary contact. ponytail: backend include + selector if contact-derived list is needed */}
                    <div style={{ overflow: 'hidden' }}>
                      <div style={{ color: 'var(--text-secondary)', fontSize: 12, whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' }}>{lead.email || '—'}</div>
                      {lead.phone && <div style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>{lead.phone}</div>}
                    </div>

                    {/* Stage + handoff returned badge */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, padding: '2px 6px', background: ss.bg, color: ss.text, borderRadius: 3, fontSize: 10, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.03em', whiteSpace: 'nowrap' }}>
                        {STAGE_LABELS[lead.stage ?? 'NEW']}
                      </span>
                      {(lead.handoffState === 'RETURNED' || lead.handoffState === 'MANAGER_REVIEW_REQUIRED') && (
                        <span style={{
                          display: 'inline-flex', alignItems: 'center', gap: 3, padding: '2px 6px',
                          background: 'rgba(220,38,38,0.08)', color: '#dc2626', borderRadius: 3,
                          fontSize: 9, fontWeight: 700, whiteSpace: 'nowrap',
                        }}>
                          {'⚑'} Returned by Docs
                          {lead.handoffReturnedAt && (() => {
                            const d = Math.floor((Date.now() - new Date(lead.handoffReturnedAt).getTime()) / 86_400_000);
                            return d > 0 ? ` · ${d}d` : '';
                          })()}
                        </span>
                      )}
                      {/* Read-only: marked leads show the badge; no UI path to mark/clear. */}
                      <WaitingAuthorityBadge waiting={lead.waitingHigherAuthority} />
                    </div>

                  </div>
                );
              })}
              <style>{`.dense-row:hover { background-color: var(--bg-hover, rgba(0,0,0,0.02)) !important; }`}</style>
            </div>
            </>
            )}

            {/* LOAD MORE */}
            {hasMore && (
              <div style={{ padding: '16px 12px', display: 'flex', justifyContent: 'center' }}>
                <button
                  onClick={() => setPage(p => p + 1)}
                  disabled={isFetching}
                  style={{
                    padding: '7px 20px',
                    borderRadius: 8,
                    border: '1px solid var(--border-medium)',
                    background: isFetching ? 'var(--bg-subtle)' : 'var(--bg-app)',
                    color: isFetching ? 'var(--text-tertiary)' : 'var(--text-secondary)',
                    fontSize: 13,
                    fontWeight: 500,
                    cursor: isFetching ? 'not-allowed' : 'pointer',
                    transition: 'all 120ms ease',
                  }}
                >
                  {isFetching ? 'Loading…' : `Load More (${totalCount - allLeads.length} remaining)`}
                </button>
              </div>
            )}
          </div>
      </div>
      </>
      )}

      {/* CONTEXT PANEL */}
      {/* Stays mounted under the Edit modal / delete confirm so closing them returns here,
          not to the dashboard. onClose is inert while an overlay is stacked above. */}
      <ContextPanel
        isOpen={!!selectedLead}
        onClose={() => { if (!modal && !deleteTarget) handleClosePanel(); }}
        width={480}
        hideCloseButton
      >
        {selectedLead && (
          <LeadDetailPanel
            lead={selectedLead}
            onEdit={() => setModal({ mode: 'edit', lead: selectedLead })}
            onDelete={() => setDeleteTarget(selectedLead)}
            onUpdated={(u) => setSelectedLead(prev => prev ? mergeLeadOwner(prev, u) : prev)}
            onClose={handleClosePanel}
            showCaseId={selectedStage === 'QUALIFIED'}
          />
        )}
      </ContextPanel>

      {/* LEAD MODAL */}
      {modal && (
        <LeadModal
          mode={modal.mode}
          lead={modal.lead}
          onClose={() => setModal(null)}
          onSuccess={handleModalSuccess}
          onLeadChanged={(fresh) => setSelectedLead(prev => prev ? mergeLeadOwner(prev, fresh) : prev)}
        />
      )}


      {/* DELETE CONFIRM */}
      {deleteTarget && (
        <DeleteConfirm
          lead={deleteTarget}
          onConfirm={handleDeleteConfirm}
          onCancel={() => setDeleteTarget(null)}
          isDeleting={deleteMutation.isPending}
        />
      )}

      {/* BULK DELETE CONFIRM */}
      {bulkDeleteConfirm && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 1200, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div onClick={() => setBulkDeleteConfirm(false)} style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(15,23,42,0.5)', backdropFilter: 'blur(4px)' }} />
          <div style={{ position: 'relative', zIndex: 1, background: '#fff', borderRadius: '0.875rem', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.35)', padding: '1.5rem', width: '100%', maxWidth: '400px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', marginBottom: '0.625rem' }}>
              <div style={{ width: 36, height: 36, borderRadius: '50%', background: 'rgba(239,68,68,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Trash2 size={16} color="#dc2626" />
              </div>
              <h3 style={{ fontSize: '0.9375rem', fontWeight: 700, color: '#0f172a' }}>Delete {selectedIds.size} Lead{selectedIds.size !== 1 ? 's' : ''}</h3>
            </div>
            <p style={{ fontSize: '0.8125rem', color: '#475569', marginBottom: '0.5rem', lineHeight: 1.5 }}>
              {selectedIds.size} lead{selectedIds.size !== 1 ? 's' : ''} will be moved to the Recycle Bin. You can restore them from there at any time.
            </p>
            <p style={{ fontSize: '0.75rem', color: '#94a3b8', marginBottom: '1.25rem' }}>
              All data including custom fields, notes, and contacts will be preserved.
            </p>
            <div style={{ display: 'flex', gap: '0.625rem', justifyContent: 'flex-end' }}>
              <button onClick={() => setBulkDeleteConfirm(false)} style={{ padding: '0.4375rem 1rem', borderRadius: '0.5rem', border: '1px solid #e2e8f0', background: '#fff', color: '#475569', fontSize: '0.8125rem', fontWeight: 500, cursor: 'pointer' }}>Cancel</button>
              <button onClick={() => bulkDeleteMutation.mutate([...selectedIds])} disabled={bulkDeleteMutation.isPending} style={{ padding: '0.4375rem 1rem', borderRadius: '0.5rem', background: bulkDeleteMutation.isPending ? '#ef4444aa' : '#dc2626', color: '#fff', fontSize: '0.8125rem', fontWeight: 600, cursor: bulkDeleteMutation.isPending ? 'not-allowed' : 'pointer', border: 'none' }}>
                {bulkDeleteMutation.isPending ? 'Deleting…' : `Delete ${selectedIds.size} Lead${selectedIds.size !== 1 ? 's' : ''}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* IMPORT WIZARD */}
      {showImportWizard && (
        <LeadImportWizard onClose={() => setShowImportWizard(false)} fieldDefs={fieldDefs} />
      )}

      {/* ASSIGN MODAL */}
      {showAssignModal && (
        <LeadAssignModal
          selectedIds={selectedIds}
          onSuccess={() => {
            queryClient.invalidateQueries({ queryKey: ['leads'] });
            queryClient.invalidateQueries({ queryKey: ['lead-assignment-summary'] });
            toast.success('Leads assigned');
            setSelectedIds(new Set());
            setShowAssignModal(false);
          }}
          onClose={() => setShowAssignModal(false)}
        />
      )}
    </div>
  );
}
