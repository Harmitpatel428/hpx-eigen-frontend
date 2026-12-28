/**
 * OrgManagement — Enterprise Admin Console
 *
 * Provides 3 management tabs:
 *   1. Role Builder   — Permission matrix (modules × actions checkboxes)
 *   2. User Assignment — Assign roles with ABAC ScopeType selector
 *   3. Org Chart      — Department → Team hierarchy with user assignment
 *
 * Design: Strict Apple-style light theme.
 * bg-white, text-slate-900, border-slate-200, focus:ring-slate-900
 */
import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { saveFailed } from '../../connection/saveFailed';
import { LoadingRows, NotLoaded } from '../../components/EmptyState';
import { Busy } from '../../loading/Busy';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Shield,
  Users,
  GitBranch,
  Plus,
  Trash2,
  ChevronRight,
  Check,
  X,
  UserPlus,
  Loader2,
  Building2,
  UsersRound,
  AlertCircle,
} from 'lucide-react';
import { permissionService } from '../../services/permission.service';
import { userService } from '../../services/user.service';
import { toast } from '../../components/notifications/notify';
import { KEEP_ADMIN, ONLY_YOURS, roleRefusal } from '../../utils/roleRefusal';
import type { Role, Department, Team, ScopeType, UserRoleAssignment } from '../../types';

// ─── Style tokens ─────────────────────────────────────────────────────────────
const S = {
  page: {
    minHeight: '100vh',
    background: 'var(--bg-app)',
    color: 'var(--text-primary)',
    fontFamily: "'Inter', system-ui, sans-serif",
    padding: '32px',
    maxWidth: 1200,
    margin: '0 auto',
  } as React.CSSProperties,
  header: {
    marginBottom: 32,
    borderBottom: '1px solid var(--border-medium)',
    paddingBottom: 24,
  } as React.CSSProperties,
  tabs: {
    display: 'flex',
    gap: 4,
    background: 'var(--bg-subtle)',
    padding: 4,
    borderRadius: 12,
    border: '1px solid var(--border-medium)',
    marginBottom: 32,
    width: 'fit-content',
  } as React.CSSProperties,
  tab: (active: boolean): React.CSSProperties => ({
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    padding: '9px 18px',
    borderRadius: 9,
    fontSize: 14,
    fontWeight: 500,
    cursor: 'pointer',
    border: 'none',
    transition: 'all 150ms ease',
    background: active ? 'var(--surface-overlay)' : 'transparent',
    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
    boxShadow: active ? '0 1px 3px rgba(0,0,0,0.08), 0 0 0 1px var(--border-light)' : 'none',
  }),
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
  btn: (variant: 'primary' | 'ghost' | 'danger'): React.CSSProperties => ({
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    padding: '8px 14px',
    borderRadius: 8,
    fontSize: 13,
    fontWeight: 500,
    cursor: 'pointer',
    border: variant === 'ghost' ? '1px solid var(--border-strong)' : 'none',
    transition: 'all 120ms ease',
    background:
      variant === 'primary' ? 'var(--color-accent)' :
      variant === 'danger'  ? 'var(--color-danger-tint)' : 'var(--bg-app)',
    color:
      variant === 'primary' ? 'var(--text-inverse)' :
      variant === 'danger'  ? 'var(--color-danger)' : 'var(--text-primary)',
  }),
  input: {
    width: '100%',
    padding: '9px 12px',
    borderRadius: 8,
    border: '1px solid var(--border-strong)',
    fontSize: 14,
    color: 'var(--text-primary)',
    outline: 'none',
    background: 'var(--bg-app)',
    transition: 'border-color 120ms ease',
  } as React.CSSProperties,
  select: {
    padding: '9px 12px',
    borderRadius: 8,
    border: '1px solid var(--border-strong)',
    fontSize: 14,
    color: 'var(--text-primary)',
    outline: 'none',
    background: 'var(--bg-app)',
    cursor: 'pointer',
  } as React.CSSProperties,
  scopeBadge: (scope: string): React.CSSProperties => ({
    padding: '2px 8px',
    borderRadius: 20,
    fontSize: 11,
    fontWeight: 600,
    letterSpacing: '0.02em',
    background:
      scope === 'ORGANIZATION' ? 'var(--color-success-tint)' :
      scope === 'DEPARTMENT'   ? 'var(--color-warning-tint)' :
      scope === 'TEAM'         ? 'var(--color-info-tint)' : 'var(--bg-subtle)',
    color:
      scope === 'ORGANIZATION' ? 'color-mix(in srgb, var(--color-success) 55%, var(--text-primary))' :
      scope === 'DEPARTMENT'   ? 'color-mix(in srgb, var(--color-warning) 55%, var(--text-primary))' :
      scope === 'TEAM'         ? 'color-mix(in srgb, var(--color-info) 55%, var(--text-primary))' : 'var(--text-secondary)',
    border: '1px solid var(--border-medium)',
  }),
};

import { RoleBuilder } from '../../components/auth/RoleBuilder';
import { PermissionMatrix } from '../../components/auth/PermissionMatrix';

const SCOPE_OPTIONS: ScopeType[] = ['OWN', 'TEAM', 'DEPARTMENT', 'ORGANIZATION'];

// ─── Tab 1: Role Builder ──────────────────────────────────────────────────────
function RoleBuilderTab() {
  const [selectedRoleId, setSelectedRoleId] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);

  // On a narrow screen the permissions sit under the list: bring them into view when a role is chosen.
  useEffect(() => {
    const el = panel.current, list = el?.previousElementSibling as HTMLElement | null | undefined;
    if (selectedRoleId && el && list && el.offsetTop > list.offsetTop) el.scrollIntoView({ block: 'start' });
  }, [selectedRoleId]);

  return (
    <div className="roles-split">
      <div><RoleBuilder selectedRoleId={selectedRoleId} onSelectRole={setSelectedRoleId} /></div>
      <div ref={panel} style={{ minHeight: selectedRoleId ? '100vh' : undefined }}><PermissionMatrix selectedRoleId={selectedRoleId} /></div>
    </div>
  );
}

// ─── Tab 2: User Assignment ───────────────────────────────────────────────────
function UserAssignmentTab() {
  const qc = useQueryClient();
  const [selectedRoleId, setSelectedRoleId] = useState<string>('');
  const [showAssignModal, setShowAssignModal] = useState(false);
  const [assignUserId, setAssignUserId] = useState('');
  const [assignScope, setAssignScope] = useState<ScopeType>('OWN');
  const [filterDeptId, setFilterDeptId] = useState('');
  const [userSearch, setUserSearch] = useState('');

  const { data: roles = [] } = useQuery({
    queryKey: ['roles'],
    queryFn: () => permissionService.getRoles(),
  });

  const { data: allUsers = [], isLoading: allUsersLoading } = useQuery({
    queryKey: ['all-users'],
    queryFn: () => userService.listAll(),
    enabled: showAssignModal,
  });

  const { data: departments = [] } = useQuery({
    queryKey: ['departments'],
    queryFn: () => permissionService.getDepartments(),
  });

  const { data: roleUsers = [], isLoading: usersLoading, isLoadingError: usersFailed, refetch: readUsers } = useQuery({
    queryKey: ['role-users', selectedRoleId],
    queryFn: () => permissionService.getRoleUsers(selectedRoleId),
    enabled: !!selectedRoleId,
  });

  const assignedUserIds = useMemo(
    () => new Set(roleUsers.map((u: UserRoleAssignment) => u.id)),
    [roleUsers]
  );

  const filteredUsers = useMemo(() => {
    let list = allUsers.filter(u => !assignedUserIds.has(u.id) && u.status === 'ACTIVE');
    if (filterDeptId) list = list.filter(u => u.departmentId === filterDeptId);
    const q = userSearch.toLowerCase();
    if (q) list = list.filter(u =>
      u.email.toLowerCase().includes(q) ||
      [u.firstName, u.lastName].filter(Boolean).join(' ').toLowerCase().includes(q)
    );
    return list;
  }, [allUsers, assignedUserIds, filterDeptId, userSearch]);

  const assignMutation = useMutation({
    mutationFn: () => permissionService.assignUserRole(selectedRoleId, assignUserId, assignScope),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['role-users', selectedRoleId] });
      setShowAssignModal(false);
      setAssignUserId('');
      setAssignScope('OWN');
      setFilterDeptId('');
      setUserSearch('');
    },
    onError: (err) => toast.error(roleRefusal(err, 'Failed to assign role.', ONLY_YOURS)),
  });

  const unassignMutation = useMutation({
    mutationFn: ({ roleId, userId }: { roleId: string; userId: string }) =>
      permissionService.unassignUserRole(roleId, userId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['role-users', selectedRoleId] }),
    onError: (err) => toast.error(roleRefusal(err, 'Failed to remove role.', KEEP_ADMIN)),
  });

  const selectedUser = allUsers.find(u => u.id === assignUserId);

  function closeModal() {
    setShowAssignModal(false);
    setAssignUserId('');
    setAssignScope('OWN');
    setFilterDeptId('');
    setUserSearch('');
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Role selector + action bar */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
        <select
          style={{ ...S.select, minWidth: 200 }}
          value={selectedRoleId}
          onChange={(e) => setSelectedRoleId(e.target.value)}
          aria-label="Select role"
        >
          <option value="">Select a role…</option>
          {roles.map((r: Role) => (
            <option key={r.id} value={r.id}>{r.name}</option>
          ))}
        </select>
        {selectedRoleId && (
          <button style={S.btn('primary')} onClick={() => setShowAssignModal(true)}>
            <UserPlus size={14} /> Assign User
          </button>
        )}
      </div>

      {/* Assign modal */}
      {showAssignModal && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.3)', display: 'flex',
          alignItems: 'center', justifyContent: 'center', zIndex: 1000,
        }}>
          <div style={{
            background: 'var(--surface-overlay)', borderRadius: 16, padding: 28, width: 'min(480px, calc(100vw - 32px))',
            maxHeight: 'calc(100dvh - 32px)', overflowY: 'auto',
            boxShadow: '0 20px 60px rgba(0,0,0,0.15)', border: '1px solid var(--border-medium)',
          }}>
            <h2 style={{ fontSize: 17, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 20 }}>
              Assign Role: {roles.find((r: Role) => r.id === selectedRoleId)?.name}
            </h2>

            {/* Department filter */}
            <label style={{ display: 'block', fontSize: 13, fontWeight: 500, color: 'var(--text-primary)', marginBottom: 6 }}>
              Filter by Department
            </label>
            <select
              style={{ ...S.select, width: '100%', marginBottom: 12 }}
              value={filterDeptId}
              onChange={(e) => { setFilterDeptId(e.target.value); setAssignUserId(''); }}
              aria-label="Filter users by department"
            >
              <option value="">All departments</option>
              {departments.map((d: Department) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>

            {/* User search */}
            <label style={{ display: 'block', fontSize: 13, fontWeight: 500, color: 'var(--text-primary)', marginBottom: 6 }}>
              Select User
            </label>
            <input
              style={{ ...S.input, marginBottom: 6 }}
              placeholder="Search by name or email…"
              value={userSearch}
              onChange={(e) => { setUserSearch(e.target.value); setAssignUserId(''); }}
              aria-label="Search users"
            />
            <select
              style={{ ...S.select, width: '100%', marginBottom: 4, height: 120 }}
              size={5}
              value={assignUserId}
              onChange={(e) => setAssignUserId(e.target.value)}
              aria-label="Select user to assign"
            >
              {allUsersLoading && <option disabled>Loading users…</option>}
              {!allUsersLoading && filteredUsers.length === 0 && (
                <option disabled>No eligible users found</option>
              )}
              {filteredUsers.map(u => {
                const displayName = [u.firstName, u.lastName].filter(Boolean).join(' ');
                return (
                  <option key={u.id} value={u.id}>
                    {displayName ? `${displayName} (${u.email})` : u.email}
                  </option>
                );
              })}
            </select>
            {selectedUser && (
              <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 12, fontWeight: 500 }}>
                Selected: {[selectedUser.firstName, selectedUser.lastName].filter(Boolean).join(' ') || selectedUser.email}
              </p>
            )}
            {!selectedUser && <div style={{ marginBottom: 12 }} />}

            {/* Access scope */}
            <label style={{ display: 'block', fontSize: 13, fontWeight: 500, color: 'var(--text-primary)', marginBottom: 6 }}>
              Access Scope
            </label>
            <select
              style={{ ...S.select, width: '100%', marginBottom: 8 }}
              value={assignScope}
              onChange={(e) => setAssignScope(e.target.value as ScopeType)}
              aria-label="Select access scope"
            >
              {SCOPE_OPTIONS.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 20 }}>
              {assignScope === 'OWN'          && 'User sees only records they own.'}
              {assignScope === 'TEAM'         && 'User sees records owned by teammates.'}
              {assignScope === 'DEPARTMENT'   && 'User sees records owned by department members.'}
              {assignScope === 'ORGANIZATION' && 'User sees all records in the organization.'}
            </p>

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button style={S.btn('ghost')} onClick={closeModal}>
                Cancel
              </button>
              <button
                style={S.btn('primary')}
                onClick={() => assignMutation.mutate()}
                disabled={!assignUserId || assignMutation.isPending}
              >
                <Busy on={assignMutation.isPending} say="Assigning"><Check size={14} /> Assign</Busy>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* User list */}
      {selectedRoleId && (
        <div style={S.card}>
          <div style={S.cardHeader}>
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
              Assigned Users ({roleUsers.length})
            </span>
          </div>
          {usersLoading ? (
            <div style={{ padding: '0 16px' }}><LoadingRows rows={4} /></div>
          ) : usersFailed ? (
            <NotLoaded what="users" again={() => void readUsers()} />
          ) : roleUsers.length === 0 ? (
            <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-secondary)', fontSize: 14 }}>
              No users assigned to this role yet.
            </div>
          ) : (
            <table className="roles-people" style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ background: 'var(--bg-subtle)' }}>
                  {['Email', 'Status', 'Team', 'Dept', 'Scope', ''].map((h) => (
                    <th key={h} style={{ padding: '10px 16px', textAlign: 'left', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', borderBottom: '1px solid var(--border-medium)' }}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {roleUsers.map((u: UserRoleAssignment) => (
                  <tr key={u.id} style={{ borderBottom: '1px solid var(--border-light)' }}>
                    <td style={{ padding: '12px 16px', fontSize: 14, color: 'var(--text-primary)' }}>{u.email}</td>
                    <td style={{ padding: '12px 16px' }}>
                      <span style={{
                        padding: '2px 8px', borderRadius: 20, fontSize: 11, fontWeight: 600,
                        background: u.status === 'ACTIVE' ? 'var(--color-success-tint)' : 'var(--color-danger-tint)',
                        color: u.status === 'ACTIVE' ? 'color-mix(in srgb, var(--color-success) 55%, var(--text-primary))' : 'color-mix(in srgb, var(--color-danger) 55%, var(--text-primary))',
                      }}>
                        {u.status}
                      </span>
                    </td>
                    <td data-label="Team" style={{ padding: '12px 16px', fontSize: 13, color: 'var(--text-secondary)' }}>
                      {u.teamId ? (u as any).teamName || u.teamId.slice(0, 8) + '…' : '—'}
                    </td>
                    <td data-label="Dept" style={{ padding: '12px 16px', fontSize: 13, color: 'var(--text-secondary)' }}>
                      {u.departmentId
                        ? departments.find((d: Department) => d.id === u.departmentId)?.name || u.departmentId.slice(0, 8) + '…'
                        : '—'}
                    </td>
                    <td style={{ padding: '12px 16px' }}>
                      <span style={S.scopeBadge(u.scopeType)}>{u.scopeType}</span>
                    </td>
                    <td style={{ padding: '12px 16px' }}>
                      <button
                        style={{ ...S.btn('danger'), padding: '5px 10px' }}
                        onClick={() => unassignMutation.mutate({ roleId: selectedRoleId, userId: u.id })}
                        aria-label={`Remove ${u.email} from role`}
                      >
                        <Trash2 size={13} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {!selectedRoleId && (
        <div style={{ ...S.card, display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 12, minHeight: 250, color: 'var(--text-secondary)' }}>
          <Users size={32} style={{ opacity: 0.4 }} />
          <p style={{ fontSize: 14 }}>Select a role to manage user assignments</p>
        </div>
      )}
    </div>
  );
}

// ─── Tab 3: Org Chart ─────────────────────────────────────────────────────────
function OrgChartTab() {
  const qc = useQueryClient();
  const [newDeptName, setNewDeptName] = useState('');
  const [newTeamName, setNewTeamName] = useState('');
  const [selectedDeptForTeam, setSelectedDeptForTeam] = useState<string>('');
  const [expandedDept, setExpandedDept] = useState<string | null>(null);

  const { data: departments = [], isLoading: deptsLoading, isLoadingError: deptsFailed, refetch: readDepts } = useQuery({
    queryKey: ['departments'],
    queryFn: () => permissionService.getDepartments(),
  });

  const { data: teams = [] } = useQuery({
    queryKey: ['teams'],
    queryFn: () => permissionService.getTeams(),
  });

  const createDeptMutation = useMutation({
    mutationFn: (name: string) => permissionService.createDepartment(name),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['departments'] }); setNewDeptName(''); },
    onError: (error, name) => { qc.invalidateQueries({ queryKey: ['departments'] }); saveFailed(error, () => createDeptMutation.mutate(name)); },
  });

  const deleteDeptMutation = useMutation({
    mutationFn: (id: string) => permissionService.deleteDepartment(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['departments'] }),
    onError: (error, id) => { qc.invalidateQueries({ queryKey: ['departments'] }); saveFailed(error, () => deleteDeptMutation.mutate(id)); },
  });

  const createTeamMutation = useMutation({
    mutationFn: ({ name, departmentId }: { name: string; departmentId?: string }) =>
      permissionService.createTeam(name, departmentId),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['teams'] }); setNewTeamName(''); setSelectedDeptForTeam(''); },
    onError: (error, team) => { qc.invalidateQueries({ queryKey: ['teams'] }); saveFailed(error, () => createTeamMutation.mutate(team)); },
  });

  const deleteTeamMutation = useMutation({
    mutationFn: (id: string) => permissionService.deleteTeam(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['teams'] }),
    onError: (error, id) => { qc.invalidateQueries({ queryKey: ['teams'] }); saveFailed(error, () => deleteTeamMutation.mutate(id)); },
  });

  const getTeamsForDept = (deptId: string) =>
    teams.filter((t: Team) => t.departmentId === deptId);
  const unassignedTeams = teams.filter((t: Team) => !t.departmentId);

  return (
    <div className="roles-split is-chart">
      {/* Hierarchy tree */}
      <div>
        {/* Departments */}
        <div style={{ marginBottom: 24 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
            <h3 style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Building2 size={16} /> Departments
            </h3>
          </div>

          {deptsLoading ? (
            <LoadingRows rows={4} />
          ) : deptsFailed ? (
            <NotLoaded what="departments" again={() => void readDepts()} />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {departments.map((dept: Department) => (
                <div key={dept.id} style={{ ...S.card }}>
                  <div
                    style={{
                      padding: '12px 16px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      cursor: 'pointer',
                    }}
                    onClick={() => setExpandedDept(expandedDept === dept.id ? null : dept.id)}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <Building2 size={15} style={{ color: 'var(--text-secondary)' }} />
                      <span style={{ fontSize: 14, fontWeight: 500, color: 'var(--text-primary)' }}>{dept.name}</span>
                      <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                        {getTeamsForDept(dept.id).length} teams · {dept._count?.users ?? 0} members
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <ChevronRight
                        size={15}
                        style={{
                          color: 'var(--text-secondary)',
                          transform: expandedDept === dept.id ? 'rotate(90deg)' : 'none',
                          transition: 'transform 150ms',
                        }}
                      />
                      <button
                        style={{ ...S.btn('danger'), padding: '4px 8px' }}
                        onClick={(e) => { e.stopPropagation(); deleteDeptMutation.mutate(dept.id); }}
                        aria-label={`Delete ${dept.name} department`}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>

                  {expandedDept === dept.id && (
                    <div style={{ borderTop: '1px solid var(--border-light)', padding: '8px 16px 12px 36px' }}>
                      {getTeamsForDept(dept.id).map((team: Team) => (
                        <div key={team.id} style={{
                          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                          padding: '8px 12px', borderRadius: 8, background: 'var(--bg-subtle)',
                          marginBottom: 6, border: '1px solid var(--border-medium)',
                        }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <UsersRound size={14} style={{ color: 'var(--text-secondary)' }} />
                            <span style={{ fontSize: 13, color: 'var(--text-primary)' }}>{team.name}</span>
                            <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{team._count?.users ?? 0} members</span>
                          </div>
                          <button
                            style={{ ...S.btn('danger'), padding: '3px 7px' }}
                            onClick={() => deleteTeamMutation.mutate(team.id)}
                            aria-label={`Delete ${team.name} team`}
                          >
                            <Trash2 size={11} />
                          </button>
                        </div>
                      ))}
                      {getTeamsForDept(dept.id).length === 0 && (
                        <p style={{ fontSize: 12, color: 'var(--text-secondary)', padding: '4px 0' }}>No teams in this department yet.</p>
                      )}
                    </div>
                  )}
                </div>
              ))}

              {departments.length === 0 && (
                <div style={{ ...S.card, padding: 32, textAlign: 'center', color: 'var(--text-secondary)' }}>
                  <Building2 size={28} style={{ opacity: 0.4, marginBottom: 8 }} />
                  <p style={{ fontSize: 14 }}>No departments yet.</p>
                </div>
              )}
            </div>
          )}

          {/* Unassigned teams */}
          {unassignedTeams.length > 0 && (
            <div style={{ marginTop: 20 }}>
              <h3 style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                <UsersRound size={14} /> Teams without department
              </h3>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {unassignedTeams.map((team: Team) => (
                  <div key={team.id} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--border-medium)', background: 'var(--bg-subtle)' }}>
                    <span style={{ fontSize: 13, color: 'var(--text-primary)' }}>{team.name}</span>
                    <button
                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', padding: 0 }}
                      onClick={() => deleteTeamMutation.mutate(team.id)}
                      aria-label={`Delete ${team.name}`}
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Create panel */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {/* Create Department */}
        <div style={S.card}>
          <div style={S.cardHeader}>
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Plus size={14} /> New Department
            </span>
          </div>
          <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <input
              style={S.input}
              placeholder="Department name…"
              value={newDeptName}
              onChange={(e) => setNewDeptName(e.target.value)}
              aria-label="New department name"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && newDeptName.trim()) {
                  createDeptMutation.mutate(newDeptName.trim());
                }
              }}
            />
            <button
              style={{ ...S.btn('primary'), justifyContent: 'center' }}
              onClick={() => newDeptName.trim() && createDeptMutation.mutate(newDeptName.trim())}
              disabled={!newDeptName.trim() || createDeptMutation.isPending}
            >
              <Busy on={createDeptMutation.isPending} say="Creating"><Plus size={14} /> Create Department</Busy>
            </button>
          </div>
        </div>

        {/* Create Team */}
        <div style={S.card}>
          <div style={S.cardHeader}>
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Plus size={14} /> New Team
            </span>
          </div>
          <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <input
              style={S.input}
              placeholder="Team name…"
              value={newTeamName}
              onChange={(e) => setNewTeamName(e.target.value)}
              aria-label="New team name"
            />
            <select
              style={{ ...S.select, width: '100%' }}
              value={selectedDeptForTeam}
              onChange={(e) => setSelectedDeptForTeam(e.target.value)}
              aria-label="Select department for team"
            >
              <option value="">No department</option>
              {departments.map((d: Department) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
            <button
              style={{ ...S.btn('primary'), justifyContent: 'center' }}
              onClick={() => newTeamName.trim() && createTeamMutation.mutate({
                name: newTeamName.trim(),
                departmentId: selectedDeptForTeam || undefined,
              })}
              disabled={!newTeamName.trim() || createTeamMutation.isPending}
            >
              <Busy on={createTeamMutation.isPending} say="Creating"><Plus size={14} /> Create Team</Busy>
            </button>
          </div>
        </div>

        {/* Legend */}
        <div style={{ ...S.card, padding: 16 }}>
          <p style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 10 }}>Scope Legend</p>
          {SCOPE_OPTIONS.map((s) => (
            <div key={s} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
              <span style={S.scopeBadge(s)}>{s}</span>
              <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                {s === 'OWN'          && 'Own records only'}
                {s === 'TEAM'         && 'All team member records'}
                {s === 'DEPARTMENT'   && 'All department member records'}
                {s === 'ORGANIZATION' && 'All tenant records'}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ─── Main Page Component ───────────────────────────────────────────────────────
export function OrgManagement() {
  const [activeTab, setActiveTab] = useState<'roles' | 'users' | 'org'>('roles');

  const tabs = [
    { id: 'roles' as const, label: 'Role Builder',     icon: Shield },
    { id: 'users' as const, label: 'User Assignment',  icon: Users },
    { id: 'org'   as const, label: 'Org Chart',        icon: GitBranch },
  ];

  return (
    <div className="roles-page" style={S.page}>
      <header style={S.header}>
        <h1 style={{ fontSize: 24, fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
          Authorization Console
        </h1>
        <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginTop: 4 }}>
          Manage roles, permissions, user assignments, and organizational hierarchy.
        </p>
      </header>

      {/* Tab navigation */}
      <nav className="roles-tabs" style={S.tabs} role="tablist" aria-label="Authorization console tabs">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            style={S.tab(activeTab === id)}
            onClick={() => setActiveTab(id)}
            role="tab"
            aria-selected={activeTab === id}
            id={`tab-${id}`}
            aria-controls={`panel-${id}`}
          >
            <Icon size={15} />
            {label}
          </button>
        ))}
      </nav>

      {/* Tab panels */}
      <div role="tabpanel" id={`panel-${activeTab}`} aria-labelledby={`tab-${activeTab}`}>
        {activeTab === 'roles' && <RoleBuilderTab />}
        {activeTab === 'users' && <UserAssignmentTab />}
        {activeTab === 'org'   && <OrgChartTab />}
      </div>
    </div>
  );
}
