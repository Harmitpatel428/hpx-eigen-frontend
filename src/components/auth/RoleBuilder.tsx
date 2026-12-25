import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Check, X, ChevronRight, Loader2, Copy, Trash2 } from 'lucide-react';
import { toast } from '../notifications/notify';
import { permissionService } from '../../services/permission.service';
import type { Role } from '../../types';
import { ONLY_YOURS, roleRefusal } from '../../utils/roleRefusal';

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
};

interface RoleBuilderProps {
  selectedRoleId: string | null;
  onSelectRole: (roleId: string | null) => void;
}

export function RoleBuilder({ selectedRoleId, onSelectRole }: RoleBuilderProps) {
  const qc = useQueryClient();
  const [newRoleName, setNewRoleName] = useState('');
  const [showNewRole, setShowNewRole] = useState(false);
  const [cloning, setCloning] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<{ id: string; name: string; userCount: number } | null>(null);

  const { data: roles = [], isLoading: rolesLoading } = useQuery({
    queryKey: ['roles'],
    queryFn: () => permissionService.getRoles(),
  });

  const createRoleMutation = useMutation({
    mutationFn: (name: string) => permissionService.createRole(name),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['roles'] });
      setNewRoleName('');
      setShowNewRole(false);
    },
    onError: (err, name) => toast.error(roleRefusal(err, 'Failed to create role.', {
      DUPLICATE_RESOURCE: `A role named "${name}" already exists.`,
    })),
  });

  const handleClone = async (role: Role) => {
    setCloning(role.id);
    try {
      const newRole = await permissionService.cloneRole(role.id);
      qc.invalidateQueries({ queryKey: ['roles'] });
      onSelectRole(newRole.id);
    } catch (err) {
      toast.error(roleRefusal(err, 'Failed to copy role.', {
        ...ONLY_YOURS,
        DUPLICATE_RESOURCE: `A role named "${role.name} (Copy)" already exists.`,
      }));
    } finally {
      setCloning(null);
    }
  };

  const deleteRoleMutation = useMutation({
    mutationFn: (id: string) => permissionService.deleteRole(id),
    onSuccess: () => {
      if (selectedRoleId === deleting?.id) onSelectRole(null);
      qc.invalidateQueries({ queryKey: ['roles'] });
      toast.success('Role deleted successfully.');
      setDeleting(null);
    },
    onError: (err: any) => {
      const code = err?.response?.data?.code;
      if (code === 'RESOURCE_NOT_FOUND') {
        qc.invalidateQueries({ queryKey: ['roles'] });
        setDeleting(null);
        toast.info('That role no longer exists. The role list has been refreshed.');
      } else if (code === 'BUSINESS_RULE_VIOLATION') {
        toast.error('Cannot delete: would remove the last role:manage administrator.');
      } else {
        toast.error(err?.response?.data?.message || 'Failed to delete role.');
      }
    },
  });

  return (
    <div style={S.card}>
      <div style={S.cardHeader}>
        <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>Roles</span>
        <button style={S.btn('ghost')} onClick={() => setShowNewRole(true)}>
          <Plus size={14} /> New
        </button>
      </div>
      <div style={{ padding: 8 }}>
        {showNewRole && (
          <div style={{ display: 'flex', gap: 6, padding: '8px 4px', borderBottom: '1px solid var(--border-light)', marginBottom: 4 }}>
            <input
              style={{ ...S.input, padding: '7px 10px', fontSize: 13 }}
              placeholder="Role name…"
              value={newRoleName}
              onChange={(e) => setNewRoleName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && newRoleName.trim()) createRoleMutation.mutate(newRoleName.trim());
                if (e.key === 'Escape') { setShowNewRole(false); setNewRoleName(''); }
              }}
              autoFocus
            />
            <button style={S.btn('primary')} onClick={() => newRoleName.trim() && createRoleMutation.mutate(newRoleName.trim())}>
              <Check size={13} />
            </button>
            <button style={S.btn('ghost')} onClick={() => { setShowNewRole(false); setNewRoleName(''); }}>
              <X size={13} />
            </button>
          </div>
        )}
        {rolesLoading && (
          <div style={{ padding: 16, textAlign: 'center' }}>
            <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} />
          </div>
        )}
        {roles.map((role: Role) => (
          <div
            key={role.id}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '10px 12px',
              borderRadius: 8,
              cursor: 'pointer',
              background: selectedRoleId === role.id ? 'var(--bg-muted)' : 'transparent',
              transition: 'background 120ms',
            }}
            onClick={() => onSelectRole(role.id)}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, overflow: 'hidden' }}>
              <span style={{ fontSize: 14, fontWeight: selectedRoleId === role.id ? 500 : 400, color: 'var(--text-primary)', whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' }}>{role.name}</span>
              {role._count?.users != null && (
                <span style={{ fontSize: 11, color: 'var(--text-secondary)', flexShrink: 0 }}>{role._count.users}</span>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
              {role.isSystem && (
                <span style={{ fontSize: 10, padding: '1px 6px', borderRadius: 20, background: 'var(--color-warning-tint)', color: 'color-mix(in srgb, var(--color-warning) 55%, var(--text-primary))', fontWeight: 600 }}>
                  SYSTEM
                </span>
              )}
              <button
                title="Duplicate role"
                onClick={e => { e.stopPropagation(); handleClone(role); }}
                disabled={cloning === role.id}
                style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4, color: 'var(--text-tertiary)', borderRadius: 4, display: 'flex', alignItems: 'center' }}
              >
                {cloning === role.id ? <Loader2 size={13} style={{ animation: 'spin 1s linear infinite' }} /> : <Copy size={13} />}
              </button>
              {!role.isSystem && (
                <button
                  title="Delete role"
                  onClick={e => { e.stopPropagation(); setDeleting({ id: role.id, name: role.name, userCount: role._count?.users ?? 0 }); }}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4, color: 'var(--color-danger)', borderRadius: 4, display: 'flex', alignItems: 'center' }}
                >
                  <Trash2 size={13} />
                </button>
              )}
              <ChevronRight size={14} style={{ color: 'var(--text-tertiary)' }} />
            </div>
          </div>
        ))}
      </div>

      {deleting && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          onClick={() => !deleteRoleMutation.isPending && setDeleting(null)}
        >
          <div style={{ background: 'var(--surface-overlay)', borderRadius: 12, padding: 24, maxWidth: 400, width: '90%', boxShadow: '0 20px 60px rgba(0,0,0,0.2)' }}
            onClick={e => e.stopPropagation()}>
            <h3 style={{ fontSize: 16, fontWeight: 600, color: 'var(--text-primary)', margin: '0 0 8px' }}>
              Delete "{deleting.name}"?
            </h3>
            <p style={{ fontSize: 14, color: 'var(--text-secondary)', margin: '0 0 20px', lineHeight: 1.6 }}>
              {deleting.userCount > 0
                ? `This role is currently assigned to ${deleting.userCount} user${deleting.userCount !== 1 ? 's' : ''}. Deleting it will remove their assignment — the users themselves will not be deleted.`
                : 'This role has no assigned users. Its permission assignments will be permanently removed.'}
            </p>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button
                style={S.btn('ghost')}
                onClick={() => setDeleting(null)}
                disabled={deleteRoleMutation.isPending}
              >
                Cancel
              </button>
              <button
                style={{ ...S.btn('danger'), background: '#dc2626', color: '#fff' }}
                onClick={() => deleteRoleMutation.mutate(deleting.id)}
                disabled={deleteRoleMutation.isPending}
              >
                {deleteRoleMutation.isPending
                  ? <Loader2 size={13} style={{ animation: 'spin 1s linear infinite' }} />
                  : <Trash2 size={13} />}
                {deleteRoleMutation.isPending ? 'Deleting…' : 'Delete Role'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
