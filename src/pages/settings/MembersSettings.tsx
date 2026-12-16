import { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Search, UserPlus, Shield, Loader2, Check, KeyRound, ArrowLeftRight } from 'lucide-react';
import { useAuth } from '../../auth/public';
import { userService, type TenantUser } from '../../services/user.service';
import { permissionService } from '../../services/permission.service';
import type { Role, ScopeType } from '../../types';

const STATUS_STYLE: Record<string, { bg: string; color: string }> = {
  ACTIVE:     { bg: 'rgba(16,185,129,0.1)',  color: '#059669' },
  SUSPENDED:  { bg: 'rgba(239,68,68,0.1)',   color: '#dc2626' },
  TERMINATED: { bg: 'rgba(107,114,128,0.1)', color: '#6b7280' },
  INVITED:    { bg: 'rgba(37, 99, 235,0.1)',  color: '#2563eb' },
  NEW:        { bg: 'rgba(245,158,11,0.1)',  color: '#d97706' },
};

function StatusBadge({ status }: { status: string }) {
  const s = STATUS_STYLE[status] ?? STATUS_STYLE.NEW;
  return (
    <span style={{ display: 'inline-block', padding: '2px 8px', borderRadius: 20, fontSize: 11, fontWeight: 600, background: s.bg, color: s.color }}>
      {status}
    </span>
  );
}

function RoleBadge({ name }: { name: string }) {
  return (
    <span style={{ display: 'inline-block', padding: '2px 8px', borderRadius: 6, fontSize: 11, fontWeight: 500, background: 'var(--bg-muted, #f1f5f9)', color: 'var(--text-secondary)', border: '1px solid var(--border-light)', marginRight: 4, marginBottom: 2 }}>
      {name}
    </span>
  );
}

// ─── Invite Modal ──────────────────────────────────────────────────────
function InviteModal({ roles, onClose }: { roles: Role[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [email, setEmail] = useState('');
  const [roleId, setRoleId] = useState('');
  const [emailError, setEmailError] = useState('');
  const [result, setResult] = useState<{ emailStatus: string; sentTo: string; devInviteUrl?: string } | null>(null);

  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  const invite = useMutation({
    mutationFn: () => import('../../services/api').then(m => m.api.post('/api/v1/users/invite', { email: email.trim().toLowerCase(), roleId })),
    onSuccess: (res: any) => {
      qc.invalidateQueries({ queryKey: ['tenant-users'] });
      setResult({ emailStatus: res.data?.emailStatus ?? 'SENT', sentTo: email.trim().toLowerCase(), devInviteUrl: res.data?.devInviteUrl ?? undefined });
    },
  });

  function handleSend() {
    setEmailError('');
    if (!EMAIL_RE.test(email.trim())) { setEmailError('Enter a valid email address.'); return; }
    invite.mutate();
  }

  const resultMessage = result
    ? result.emailStatus === 'SENT'
      ? `Invitation created and email submitted to ${result.sentTo}.`
      : result.emailStatus === 'FAILED'
      ? `Invitation created, but the email could not be sent. The invitation is valid — ask the recipient to contact you for the link.`
      : `Invitation created, but email delivery is not configured on the server. Share this link with ${result.sentTo}:`
    : null;

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div onClick={onClose} style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.3)', backdropFilter: 'blur(4px)' }} />
      <div style={{ position: 'relative', background: 'var(--bg-app, #fff)', borderRadius: 16, padding: 28, width: 420, boxShadow: '0 20px 60px rgba(0,0,0,0.15)', border: '1px solid var(--border-medium)' }}>
        <h2 style={{ fontSize: 17, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 20 }}>Invite Member</h2>

        {result ? (
          <>
            <p style={{ fontSize: 14, color: result.emailStatus === 'FAILED' ? '#b45309' : result.emailStatus === 'SKIPPED' ? '#6b7280' : '#15803d', marginBottom: result.devInviteUrl ? 8 : 20, lineHeight: 1.5, wordBreak: 'break-word' }}>
              {resultMessage}
            </p>
            {result.devInviteUrl && (
              <input
                readOnly
                value={result.devInviteUrl}
                onFocus={e => e.currentTarget.select()}
                aria-label="Invitation link"
                style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-medium)', fontSize: 12, color: 'var(--text-secondary)', background: 'var(--bg-muted, #f8fafc)', marginBottom: 20, fontFamily: 'monospace' }}
              />
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button onClick={onClose} style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: '#0f172a', color: '#fff', fontSize: 13, fontWeight: 500, cursor: 'pointer' }}>Done</button>
            </div>
          </>
        ) : (
          <>
            <label style={{ display: 'block', fontSize: 13, fontWeight: 500, color: 'var(--text-secondary)', marginBottom: 6 }}>Email</label>
            <input
              style={{ width: '100%', padding: '9px 12px', borderRadius: 8, border: `1px solid ${emailError ? '#dc2626' : 'var(--border-medium)'}`, fontSize: 14, color: 'var(--text-primary)', background: 'transparent', outline: 'none', marginBottom: emailError ? 4 : 16 }}
              placeholder="colleague@company.com"
              type="email"
              value={email}
              onChange={e => { setEmail(e.target.value); setEmailError(''); }}
              onKeyDown={e => e.key === 'Enter' && handleSend()}
              autoFocus
            />
            {emailError && <p style={{ fontSize: 12, color: '#dc2626', marginBottom: 12 }}>{emailError}</p>}

            <label style={{ display: 'block', fontSize: 13, fontWeight: 500, color: 'var(--text-secondary)', marginBottom: 6 }}>Role</label>
            <select
              style={{ width: '100%', padding: '9px 12px', borderRadius: 8, border: '1px solid var(--border-medium)', fontSize: 14, color: 'var(--text-primary)', background: 'transparent', cursor: 'pointer', marginBottom: 20 }}
              value={roleId}
              onChange={e => setRoleId(e.target.value)}
            >
              <option value="">Select a role…</option>
              {roles.map(r => (
                <option key={r.id} value={r.id}>{r.name}{r._count?.users != null ? ` (${r._count.users} users)` : ''}</option>
              ))}
            </select>

            {invite.isError && (
              <p style={{ fontSize: 13, color: '#dc2626', marginBottom: 12 }}>
                {(invite.error as any)?.response?.data?.message || (invite.error as any)?.response?.data?.error?.message || 'Failed to send invitation.'}
              </p>
            )}

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button onClick={onClose} style={{ padding: '8px 16px', borderRadius: 8, border: '1px solid var(--border-medium)', background: 'transparent', color: 'var(--text-secondary)', fontSize: 13, fontWeight: 500, cursor: 'pointer' }}>Cancel</button>
              <button
                onClick={handleSend}
                disabled={!email.trim() || !roleId || invite.isPending}
                style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: '#0f172a', color: '#fff', fontSize: 13, fontWeight: 500, cursor: invite.isPending ? 'not-allowed' : 'pointer', opacity: (!email.trim() || !roleId) ? 0.5 : 1, display: 'flex', alignItems: 'center', gap: 6 }}
              >
                {invite.isPending ? <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> : <UserPlus size={14} />}
                Send Invite
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ─── Role Assignment Modal ─────────────────────────────────────────────
const ALL_SCOPES: ScopeType[] = ['OWN', 'TEAM', 'DEPARTMENT', 'ORGANIZATION'];
const SCOPE_LABEL: Record<ScopeType, string> = {
  OWN: 'Own — see only own records',
  TEAM: 'Team — see team records',
  DEPARTMENT: 'Department — see department records',
  ORGANIZATION: 'Organization — see all records',
};
const FIELD_LABEL = { display: 'block', fontSize: 13, fontWeight: 500, color: 'var(--text-secondary)', marginBottom: 6 } as const;
const FIELD_SELECT = { width: '100%', padding: '9px 12px', borderRadius: 8, border: '1px solid var(--border-medium)', fontSize: 14, color: 'var(--text-primary)', background: 'transparent', cursor: 'pointer', marginBottom: 16 } as const;

/** The scopes a role may be assigned at (server-enforced), and the chosen one clamped into them. */
function useAllowedScope(roles: Role[], roleId: string) {
  const [scope, setScope] = useState<ScopeType>('OWN');
  const scopes = roles.find(r => r.id === roleId)?.allowedScopes ?? ALL_SCOPES;
  return { scopes, scope: scopes.includes(scope) ? scope : scopes[0]!, setScope };
}

function RoleAssignModal({ user, roles, onClose }: { user: TenantUser; roles: Role[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [roleId, setRoleId] = useState('');
  const { scopes, scope, setScope } = useAllowedScope(roles, roleId);

  const assign = useMutation({
    mutationFn: () => permissionService.assignUserRole(roleId, user.id, scope),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['tenant-users'] }); onClose(); },
  });

  const currentRoleIds = new Set((user.userRoles ?? []).map(ur => ur.role.id));

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div onClick={onClose} style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.3)', backdropFilter: 'blur(4px)' }} />
      <div role="dialog" aria-label="Assign role" style={{ position: 'relative', background: 'var(--bg-app, #fff)', borderRadius: 16, padding: 28, width: 420, boxShadow: '0 20px 60px rgba(0,0,0,0.15)', border: '1px solid var(--border-medium)' }}>
        <h2 style={{ fontSize: 17, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 4 }}>Assign Role</h2>
        <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 20 }}>{user.email}</p>

        <label htmlFor="assign-role" style={FIELD_LABEL}>Role</label>
        <select
          id="assign-role"
          style={FIELD_SELECT}
          value={roleId}
          onChange={e => setRoleId(e.target.value)}
        >
          <option value="">Select a role…</option>
          {roles.map(r => (
            <option key={r.id} value={r.id} disabled={currentRoleIds.has(r.id)}>
              {r.name}{currentRoleIds.has(r.id) ? ' (already assigned)' : ''}
            </option>
          ))}
        </select>

        <label htmlFor="assign-scope" style={FIELD_LABEL}>Access Scope</label>
        <select
          id="assign-scope"
          style={{ ...FIELD_SELECT, marginBottom: 6 }}
          value={scope}
          onChange={e => setScope(e.target.value as ScopeType)}
        >
          {scopes.map(s => <option key={s} value={s}>{SCOPE_LABEL[s]}</option>)}
        </select>

        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 20 }}>
          <button onClick={onClose} style={{ padding: '8px 16px', borderRadius: 8, border: '1px solid var(--border-medium)', background: 'transparent', color: 'var(--text-secondary)', fontSize: 13, fontWeight: 500, cursor: 'pointer' }}>Cancel</button>
          <button
            onClick={() => assign.mutate()}
            disabled={!roleId || assign.isPending}
            style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: '#0f172a', color: '#fff', fontSize: 13, fontWeight: 500, cursor: assign.isPending ? 'not-allowed' : 'pointer', opacity: !roleId ? 0.5 : 1, display: 'flex', alignItems: 'center', gap: 6 }}
          >
            {assign.isPending ? <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> : <Check size={14} />}
            Assign
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Change Role Modal: one atomic transition ──────────────────────────
// Replaces the member's whole role set (e.g. Sales → Documentation) and optionally their department in
// one server transition. `from` is the set shown here; if it changed meanwhile the server answers 409
// and the list is refreshed rather than overwritten.
function ChangeRoleModal({ user, roles, onClose }: { user: TenantUser; roles: Role[]; onClose: () => void }) {
  const qc = useQueryClient();
  const { data: departments = [] } = useQuery({ queryKey: ['departments'], queryFn: () => permissionService.getDepartments() });
  const [roleId, setRoleId] = useState('');
  const { scopes, scope, setScope } = useAllowedScope(roles, roleId);
  const [departmentId, setDepartmentId] = useState(user.departmentId ?? '');
  const [conflict, setConflict] = useState(false);
  const current = (user.userRoles ?? []).map(ur => ({ roleId: ur.role.id, scopeType: ur.scopeType as ScopeType }));
  const departmentChanged = (departmentId || null) !== (user.departmentId ?? null);

  const change = useMutation({
    mutationFn: () => permissionService.transitionUserRoles(user.id, {
      from: current,
      to: [{ roleId, scopeType: scope }],
      ...(departmentChanged ? { departmentId: departmentId || null } : {}),
    }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['tenant-users'] }); onClose(); },
    onError: (err: any) => {
      if (err?.response?.status === 409) {
        setConflict(true);
        qc.invalidateQueries({ queryKey: ['tenant-users'] });
      }
    },
  });
  const errorText = conflict
    ? "This member's roles changed meanwhile. The list has been refreshed — close and try again."
    : change.isError ? ((change.error as any)?.response?.data?.message ?? 'Could not change the role.') : null;

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div onClick={onClose} style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.3)', backdropFilter: 'blur(4px)' }} />
      <div role="dialog" aria-label="Change role" style={{ position: 'relative', background: 'var(--bg-app, #fff)', borderRadius: 16, padding: 28, width: 440, boxShadow: '0 20px 60px rgba(0,0,0,0.15)', border: '1px solid var(--border-medium)' }}>
        <h2 style={{ fontSize: 17, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 4 }}>Change Role</h2>
        <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 12 }}>{user.email}</p>
        <p style={{ fontSize: 12, color: 'var(--text-tertiary)', marginBottom: 6 }}>Current</p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 2, marginBottom: 16 }}>
          {current.length ? (user.userRoles ?? []).map(ur => <RoleBadge key={ur.role.id} name={`${ur.role.name} · ${ur.scopeType}`} />)
            : <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>No role</span>}
        </div>

        <label htmlFor="change-role" style={FIELD_LABEL}>New role (replaces all current roles)</label>
        <select id="change-role" style={FIELD_SELECT} value={roleId} onChange={e => setRoleId(e.target.value)}>
          <option value="">Select a role…</option>
          {roles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>

        <label htmlFor="change-scope" style={FIELD_LABEL}>Access Scope</label>
        <select id="change-scope" style={FIELD_SELECT} value={scope} onChange={e => setScope(e.target.value as ScopeType)}>
          {scopes.map(s => <option key={s} value={s}>{SCOPE_LABEL[s]}</option>)}
        </select>

        <label htmlFor="change-department" style={FIELD_LABEL}>Department</label>
        <select id="change-department" style={{ ...FIELD_SELECT, marginBottom: 6 }} value={departmentId} onChange={e => setDepartmentId(e.target.value)}>
          <option value="">No department</option>
          {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>

        {errorText && <p role="alert" style={{ fontSize: 13, color: '#dc2626', marginTop: 10 }}>{errorText}</p>}

        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 20 }}>
          <button onClick={onClose} style={{ padding: '8px 16px', borderRadius: 8, border: '1px solid var(--border-medium)', background: 'transparent', color: 'var(--text-secondary)', fontSize: 13, fontWeight: 500, cursor: 'pointer' }}>Cancel</button>
          <button
            onClick={() => { setConflict(false); change.mutate(); }}
            disabled={!roleId || change.isPending}
            style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: '#0f172a', color: '#fff', fontSize: 13, fontWeight: 500, cursor: change.isPending ? 'not-allowed' : 'pointer', opacity: !roleId ? 0.5 : 1, display: 'flex', alignItems: 'center', gap: 6 }}
          >
            {change.isPending ? <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> : <Check size={14} />}
            Change role
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Change Password Modal (admin-only) ────────────────────────────────
const MIN_PASSWORD = 12;

function ChangePasswordModal({ user, onClose }: { user: TenantUser; onClose: () => void }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [clientError, setClientError] = useState('');
  const [done, setDone] = useState(false);

  const mutation = useMutation({
    mutationFn: () => userService.setMemberPassword(user.id, password),
    onSuccess: () => setDone(true),
  });

  function handleSave() {
    setClientError('');
    if (password.length < MIN_PASSWORD) { setClientError(`Password must be at least ${MIN_PASSWORD} characters.`); return; }
    if (password !== confirm) { setClientError('Passwords do not match.'); return; }
    mutation.mutate();
  }

  const serverError = mutation.isError
    ? ((mutation.error as any)?.response?.data?.message || (mutation.error as any)?.response?.data?.error?.message || 'Failed to update password.')
    : '';

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      {/* Backdrop does not dismiss while the reset is in flight — closing mid-request would
          discard the success/failure feedback for a write that still completes. */}
      <div onClick={() => { if (!mutation.isPending) onClose(); }} style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.3)', backdropFilter: 'blur(4px)' }} />
      <div style={{ position: 'relative', background: 'var(--bg-app, #fff)', borderRadius: 16, padding: 28, width: 420, boxShadow: '0 20px 60px rgba(0,0,0,0.15)', border: '1px solid var(--border-medium)' }}>
        <h2 style={{ fontSize: 17, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 4 }}>Change Password</h2>
        <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 20 }}>{user.email}</p>

        {done ? (
          <>
            <p style={{ fontSize: 14, color: '#15803d', marginBottom: 20, lineHeight: 1.5 }}>
              Password updated. This member’s active sessions were signed out — they must log in again with the new password.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button onClick={onClose} style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: '#0f172a', color: '#fff', fontSize: 13, fontWeight: 500, cursor: 'pointer' }}>Done</button>
            </div>
          </>
        ) : (
          <>
            <label style={{ display: 'block', fontSize: 13, fontWeight: 500, color: 'var(--text-secondary)', marginBottom: 6 }}>New password</label>
            <input
              style={{ width: '100%', padding: '9px 12px', borderRadius: 8, border: '1px solid var(--border-medium)', fontSize: 14, color: 'var(--text-primary)', background: 'transparent', outline: 'none', marginBottom: 12 }}
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={e => { setPassword(e.target.value); setClientError(''); }}
              autoFocus
            />
            <label style={{ display: 'block', fontSize: 13, fontWeight: 500, color: 'var(--text-secondary)', marginBottom: 6 }}>Confirm password</label>
            <input
              style={{ width: '100%', padding: '9px 12px', borderRadius: 8, border: '1px solid var(--border-medium)', fontSize: 14, color: 'var(--text-primary)', background: 'transparent', outline: 'none', marginBottom: 10 }}
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={e => { setConfirm(e.target.value); setClientError(''); }}
              onKeyDown={e => e.key === 'Enter' && handleSave()}
            />
            <p style={{ fontSize: 12, color: 'var(--text-tertiary)', marginBottom: 16, lineHeight: 1.5 }}>
              At least {MIN_PASSWORD} characters, with an uppercase letter, a lowercase letter, a number and a symbol. Must not contain the member’s name or email.
            </p>

            {(clientError || serverError) && (
              <p style={{ fontSize: 13, color: '#dc2626', marginBottom: 12 }}>{clientError || serverError}</p>
            )}

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button onClick={onClose} style={{ padding: '8px 16px', borderRadius: 8, border: '1px solid var(--border-medium)', background: 'transparent', color: 'var(--text-secondary)', fontSize: 13, fontWeight: 500, cursor: 'pointer' }}>Cancel</button>
              <button
                onClick={handleSave}
                disabled={!password || !confirm || mutation.isPending}
                style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: '#0f172a', color: '#fff', fontSize: 13, fontWeight: 500, cursor: mutation.isPending ? 'not-allowed' : 'pointer', opacity: (!password || !confirm) ? 0.5 : 1, display: 'flex', alignItems: 'center', gap: 6 }}
              >
                {mutation.isPending ? <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> : <KeyRound size={14} />}
                Update Password
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ─── Main Component ──────────────────────────────────────────────────────
export function MembersSettings() {
  const { permissions, user: currentUser } = useAuth();
  const canManageUsers = permissions.can('user:manage');
  const canManageRoles = permissions.can('role:manage');
  // Strictly-admin marker — NOT user:manage, which delegated managers may hold.
  const canResetPassword = permissions.can('user:password:reset');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [showInvite, setShowInvite] = useState(false);
  const [assignTarget, setAssignTarget] = useState<TenantUser | null>(null);
  const [changeTarget, setChangeTarget] = useState<TenantUser | null>(null);
  const [pwTarget, setPwTarget] = useState<TenantUser | null>(null);

  const { data: users = [], isLoading } = useQuery({
    queryKey: ['tenant-users'],
    queryFn: () => userService.listAll(),
  });

  const { data: roles = [] } = useQuery({
    queryKey: ['roles'],
    queryFn: () => permissionService.getRoles(),
    enabled: canManageRoles,
  });

  const filtered = useMemo(() => {
    let list = users;
    if (search) {
      const q = search.toLowerCase();
      list = list.filter(u => u.email.toLowerCase().includes(q));
    }
    if (roleFilter) {
      list = list.filter(u => (u.userRoles ?? []).some(ur => ur.role.id === roleFilter));
    }
    return list;
  }, [users, search, roleFilter]);

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 }}>
        <div>
          <h2 className="type-h1" style={{ marginBottom: 4 }}>Members</h2>
          <p className="type-body" style={{ color: 'var(--text-secondary)' }}>
            {isLoading ? 'Loading…' : `${users.length} member${users.length !== 1 ? 's' : ''}`}
          </p>
        </div>
        {canManageUsers && (
          <button
            onClick={() => setShowInvite(true)}
            style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 16px', borderRadius: 8, border: 'none', background: '#0f172a', color: '#fff', fontSize: 13, fontWeight: 500, cursor: 'pointer' }}
          >
            <UserPlus size={14} /> Invite
          </button>
        )}
      </div>

      {/* Filters */}
      <div style={{ display: 'flex', gap: 10, marginBottom: 16 }}>
        <div style={{ position: 'relative', flex: 1, maxWidth: 300 }}>
          <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-tertiary)' }} />
          <input
            style={{ width: '100%', padding: '8px 12px 8px 30px', borderRadius: 8, border: '1px solid var(--border-medium)', fontSize: 13, color: 'var(--text-primary)', background: 'transparent', outline: 'none' }}
            placeholder="Search by email…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
        {roles.length > 0 && (
          <select
            style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid var(--border-medium)', fontSize: 13, color: 'var(--text-primary)', background: 'transparent', cursor: 'pointer' }}
            value={roleFilter}
            onChange={e => setRoleFilter(e.target.value)}
          >
            <option value="">All roles</option>
            {roles.map((r: Role) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        )}
      </div>

      {/* Table */}
      {isLoading ? (
        <div style={{ padding: 40, textAlign: 'center' }}><Loader2 size={20} style={{ animation: 'spin 1s linear infinite' }} /></div>
      ) : filtered.length === 0 ? (
        <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-tertiary)' }}>
          <p style={{ fontWeight: 500, marginBottom: 4 }}>No members found</p>
          <p style={{ fontSize: 13 }}>{search || roleFilter ? 'Try adjusting your filters.' : 'Invite your first team member.'}</p>
        </div>
      ) : (
        <div style={{ border: '1px solid var(--border-light)', borderRadius: 12, overflow: 'hidden' }}>
          {/* Header */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 100px minmax(140px,1fr) 300px', gap: 12, padding: '10px 16px', background: 'var(--bg-muted, #f8fafc)', borderBottom: '1px solid var(--border-light)', fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.02em' }}>
            <div>Member</div>
            <div>Status</div>
            <div>Roles</div>
            <div style={{ textAlign: 'right' }}>Actions</div>
          </div>

          {/* Rows */}
          {filtered.map(user => (
            <div key={user.id} style={{ display: 'grid', gridTemplateColumns: '1fr 100px minmax(140px,1fr) 300px', gap: 12, padding: '12px 16px', borderBottom: '1px solid var(--border-light)', alignItems: 'center', fontSize: 13 }}>
              <div style={{ overflow: 'hidden' }}>
                <div style={{ fontWeight: 500, color: 'var(--text-primary)', whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' }}>{user.email}</div>
                <div style={{ fontSize: 11, color: 'var(--text-tertiary)', marginTop: 2 }}>Joined {new Date(user.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</div>
              </div>
              <div><StatusBadge status={user.status} /></div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 2 }}>
                {(user.userRoles ?? []).length > 0
                  ? (user.userRoles ?? []).map(ur => <RoleBadge key={ur.role.id} name={ur.role.name} />)
                  : <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>No role</span>
                }
              </div>
              <div style={{ textAlign: 'right', display: 'flex', gap: 6, justifyContent: 'flex-end', whiteSpace: 'nowrap' }}>
                {canManageRoles && (
                  <button
                    onClick={() => setChangeTarget(user)}
                    title="Replace this member's roles (e.g. move them to another department)"
                    style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid var(--border-medium)', background: 'transparent', color: 'var(--text-secondary)', fontSize: 12, fontWeight: 500, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                  >
                    <ArrowLeftRight size={12} /> Change role
                  </button>
                )}
                {canManageRoles && (
                  <button
                    onClick={() => setAssignTarget(user)}
                    title="Give this member an additional role"
                    style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid var(--border-medium)', background: 'transparent', color: 'var(--text-secondary)', fontSize: 12, fontWeight: 500, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                  >
                    <Shield size={12} /> Add role
                  </button>
                )}
                {/* Strictly-admin (user:password:reset), hidden on self (admins change their own password in account settings). Backend enforces both. */}
                {canResetPassword && currentUser?.id !== user.id && (
                  <button
                    onClick={() => setPwTarget(user)}
                    title="Set a new password for this member"
                    style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid var(--border-medium)', background: 'transparent', color: 'var(--text-secondary)', fontSize: 12, fontWeight: 500, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                  >
                    <KeyRound size={12} /> Password
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modals */}
      {showInvite && <InviteModal roles={roles} onClose={() => setShowInvite(false)} />}
      {assignTarget && <RoleAssignModal user={assignTarget} roles={roles} onClose={() => setAssignTarget(null)} />}
      {changeTarget && <ChangeRoleModal user={changeTarget} roles={roles} onClose={() => setChangeTarget(null)} />}
      {pwTarget && <ChangePasswordModal user={pwTarget} onClose={() => setPwTarget(null)} />}
    </div>
  );
}
