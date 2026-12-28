import { useState, useCallback, useMemo } from 'react';
import { LoadingRows, NotLoaded } from '../EmptyState';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Loader2, Shield, ShieldCheck, Search, AlertCircle } from 'lucide-react';
import { toast } from '../notifications/notify';
import { permissionService } from '../../services/permission.service';
import type { Role, Permission } from '../../types';
import { PermissionTooltip } from './PermissionTooltip';
import { KEEP_ADMIN, ONLY_YOURS, roleRefusal } from '../../utils/roleRefusal';

const S = {
  card: {
    background: 'var(--bg-app)',
    border: '1px solid var(--border-medium)',
    borderRadius: 12,
    overflow: 'hidden',
  } as React.CSSProperties,
  cardHeader: {
    padding: '16px 20px',
    borderBottom: '1px solid var(--border-light)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    background: 'var(--bg-subtle)',
  } as React.CSSProperties,
  checkbox: (checked: boolean): React.CSSProperties => ({
    width: 18,
    height: 18,
    borderRadius: 5,
    border: checked ? 'none' : '1.5px solid var(--text-tertiary)',
    background: checked ? 'var(--color-accent)' : 'var(--bg-app)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    transition: 'all 120ms ease',
    flexShrink: 0,
  }),
};

const MODULES_ORDER = ['Leads', 'Opportunities', 'Activities', 'Invoices', 'Payments', 'Documentation', 'Admin'];

const FALLBACK_ACTION_MAP: Record<string, string[]> = {
  Leads:         ['lead:view', 'lead:create', 'lead:edit', 'lead:delete', 'lead:assign'],
  Opportunities: ['opportunity:view', 'opportunity:create', 'opportunity:edit', 'opportunity:delete'],
  Activities:    ['activity:view', 'activity:create', 'activity:edit', 'activity:delete'],
  Invoices:      ['invoice:view', 'invoice:create', 'invoice:edit', 'invoice:delete'],
  Payments:      ['payment:view', 'payment:create', 'payment:edit', 'payment:delete'],
  Documentation: ['doc:view', 'doc:create', 'doc:edit', 'doc:verify', 'doc:override', 'doc:transfer', 'doc:preset:view', 'doc:preset:manage'],
  Admin:         ['role:view', 'role:manage', 'audit:view', 'user:view', 'user:manage', 'user:impersonate', 'department:view', 'department:manage', 'team:view', 'team:manage'],
};

// Resource-aware labels: "view"/"manage" alone repeat across every module,
// so chips read as "<Action> <Resource>" — e.g. role:view → "View Roles".
const RESOURCE_LABELS: Record<string, string> = {
  lead: 'Leads', opportunity: 'Opportunities',
  activity: 'Activities', invoice: 'Invoices', payment: 'Payments',
  role: 'Roles', user: 'Users', department: 'Departments', team: 'Teams',
  audit: 'Audit Logs', doc: 'Documentation',
};

const ACTION_LABELS: Record<string, string> = {
  view: 'View', create: 'Create', edit: 'Edit', delete: 'Delete',
  assign: 'Assign', manage: 'Manage', verify: 'Verify', override: 'Override',
  transfer: 'Transfer', impersonate: 'Impersonate',
};

function slugLabel(slug: string): string {
  const parts = slug.split(':');
  const action = ACTION_LABELS[parts[parts.length - 1]] ?? parts[parts.length - 1];
  // doc:preset:* → the middle segment names the real resource
  const resource = parts.length >= 3 && parts[1] === 'preset'
    ? 'Document Presets'
    : RESOURCE_LABELS[parts[0]] ?? parts[0];
  return `${action} ${resource}`;
}

interface PermissionMatrixProps {
  selectedRoleId: string | null;
}

export function PermissionMatrix({ selectedRoleId }: PermissionMatrixProps) {
  const qc = useQueryClient();
  const [searchQuery, setSearchQuery] = useState('');

  const { data: roles = [] } = useQuery({
    queryKey: ['roles'],
    queryFn: () => permissionService.getRoles(),
  });

  const { data: allPerms = [], isLoading: permsLoading, isError: permsError } = useQuery({
    queryKey: ['permissions', 'all'],
    queryFn: () => permissionService.getAllPermissions(),
  });

  const { data: rolePerms = [], isLoading: rolePermsLoading, isLoadingError: rolePermsFailed, refetch: readRolePerms } = useQuery({
    queryKey: ['role-permissions', selectedRoleId],
    queryFn: () => permissionService.getRolePermissions(selectedRoleId!),
    enabled: !!selectedRoleId,
  });

  const { modulesOrder, actionMap } = useMemo(() => {
    if (!allPerms.length) return { modulesOrder: MODULES_ORDER, actionMap: FALLBACK_ACTION_MAP };
    const grouped: Record<string, string[]> = {};
    for (const p of allPerms) {
      (grouped[p.module] ??= []).push(p.slug);
    }
    const known = MODULES_ORDER.filter(m => grouped[m]);
    const extra = Object.keys(grouped).filter(m => !MODULES_ORDER.includes(m)).sort();
    return { modulesOrder: [...known, ...extra], actionMap: grouped };
  }, [allPerms]);

  const addPermMutation = useMutation({
    mutationFn: ({ roleId, permissionId }: { roleId: string; permissionId: string }) =>
      permissionService.addRolePermission(roleId, permissionId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['role-permissions', selectedRoleId] }),
    onError: (err) => toast.error(roleRefusal(err, 'Failed to grant permission.', ONLY_YOURS)),
  });

  const removePermMutation = useMutation({
    mutationFn: ({ roleId, permissionId }: { roleId: string; permissionId: string }) =>
      permissionService.removeRolePermission(roleId, permissionId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['role-permissions', selectedRoleId] }),
    onError: (err) => toast.error(roleRefusal(err, 'Failed to revoke permission.', KEEP_ADMIN)),
  });

  const assignedSlugs = new Set(rolePerms.map((p: Permission) => p.slug));
  const permBySlug = Object.fromEntries(allPerms.map((p: Permission) => [p.slug, p]));
  const isSystemRole = roles.some((r: Role) => r.id === selectedRoleId && r.isSystem);

  const togglePermission = useCallback((slug: string) => {
    if (!selectedRoleId || isSystemRole) return;
    const perm = permBySlug[slug];
    if (!perm) return;
    if (assignedSlugs.has(slug)) {
      removePermMutation.mutate({ roleId: selectedRoleId, permissionId: perm.id });
    } else {
      addPermMutation.mutate({ roleId: selectedRoleId, permissionId: perm.id });
    }
  }, [selectedRoleId, isSystemRole, assignedSlugs, permBySlug, addPermMutation, removePermMutation]);

  const filteredModules = searchQuery
    ? modulesOrder.filter(m => {
        const q = searchQuery.toLowerCase();
        if (m.toLowerCase().includes(q)) return true;
        return (actionMap[m] ?? []).some(s => s.toLowerCase().includes(q) || slugLabel(s).toLowerCase().includes(q));
      })
    : modulesOrder;

  if (!selectedRoleId) {
    return (
      <div style={{ ...S.card, display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 12, minHeight: 300, color: 'var(--text-secondary)' }}>
        <Shield size={32} style={{ opacity: 0.4 }} />
        <p style={{ fontSize: 14 }}>Select a role to edit permissions</p>
      </div>
    );
  }

  if (permsError) {
    return (
      <div style={{ ...S.card, display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 12, minHeight: 300, color: 'var(--color-danger)' }}>
        <AlertCircle size={32} style={{ opacity: 0.6 }} />
        <p style={{ fontSize: 14 }}>Failed to load permissions. Refresh to retry.</p>
      </div>
    );
  }

  const roleName = roles.find((r: Role) => r.id === selectedRoleId)?.name;
  const assignedCount = assignedSlugs.size;
  const totalCount = Object.values(actionMap).flat().length;

  return (
    <div style={S.card}>
      <div style={S.cardHeader}>
        <div>
          <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
            {roleName} — {assignedCount}/{totalCount} permissions
          </span>
          <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2, display: 'flex', alignItems: 'center', gap: 4 }}>
            {isSystemRole
              ? (<><ShieldCheck size={12} /> System role — protected. Clone it to customize.</>)
              : 'Toggle permissions for this role. Changes apply immediately.'}
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {(addPermMutation.isPending || removePermMutation.isPending) && (
            <Loader2 size={16} style={{ animation: 'spin 1s linear infinite', color: 'var(--text-secondary)' }} />
          )}
        </div>
      </div>

      {/* Search */}
      <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border-light)' }}>
        <div style={{ position: 'relative', maxWidth: 260 }}>
          <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-tertiary)' }} />
          <input
            style={{ width: '100%', padding: '7px 10px 7px 30px', borderRadius: 8, border: '1px solid var(--border-strong)', fontSize: 13, color: 'var(--text-primary)', outline: 'none', background: 'var(--bg-app)' }}
            placeholder="Search permissions…"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
          />
        </div>
      </div>

      <div style={{ overflowX: 'auto' }}>
        {(rolePermsLoading || permsLoading) ? (
          <div style={{ padding: '0 16px' }}><LoadingRows rows={6} /></div>
        ) : rolePermsFailed ? (
          <NotLoaded what="permissions" again={() => void readRolePerms()} />
        ) : (
          <div style={{ padding: '8px 16px 16px' }}>
            {filteredModules.map(module => {
              const slugs = actionMap[module] ?? [];
              return (
                <div key={module} style={{ marginBottom: 16 }}>
                  <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 8, paddingLeft: 4 }}>
                    {module}
                  </div>
                  <div className="roles-chips" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {slugs.map(slug => {
                      const checked = assignedSlugs.has(slug);
                      const p = permBySlug[slug] as Permission | undefined;
                      return (
                        <PermissionTooltip key={slug} label={slugLabel(slug)} whenOn={p?.when_on} whenOff={p?.when_off} example={p?.example}>
                        <div
                          onClick={() => togglePermission(slug)}
                          role="checkbox"
                          aria-checked={checked}
                          aria-disabled={isSystemRole || undefined}
                          aria-label={`${module} ${slugLabel(slug)}`}
                          tabIndex={isSystemRole ? -1 : 0}
                          onKeyDown={e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); togglePermission(slug); } }}
                          style={{
                            display: 'flex', alignItems: 'center', gap: 8, padding: '6px 12px',
                            borderRadius: 8, border: `1px solid ${checked ? 'var(--text-primary)' : 'var(--border-strong)'}`,
                            background: checked ? 'var(--color-neutral-tint)' : 'var(--bg-app)',
                            cursor: isSystemRole ? 'not-allowed' : 'pointer',
                            opacity: isSystemRole ? 0.55 : 1,
                            transition: 'all 120ms',
                          }}
                        >
                          <div style={S.checkbox(checked)}>
                            {checked && <Check size={11} color="var(--text-inverse)" strokeWidth={2.5} />}
                          </div>
                          <span style={{ fontSize: 13, fontWeight: checked ? 500 : 400, color: checked ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
                            {slugLabel(slug)}
                          </span>
                        </div>
                        </PermissionTooltip>
                      );
                    })}
                  </div>
                </div>
              );
            })}
            {filteredModules.length === 0 && (
              <div style={{ padding: 20, textAlign: 'center', color: 'var(--text-secondary)', fontSize: 13 }}>
                No permissions match "{searchQuery}"
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
