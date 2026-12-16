import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MembersSettings } from './MembersSettings';
import { userService } from '../../services/user.service';
import { permissionService } from '../../services/permission.service';

/**
 * Members: "Change role" replaces a member's role set in ONE transition (from = what the admin sees,
 * to = the new role at an allowed scope, optional department). Scope choices come from the role's
 * allowedScopes. A 409 (roles changed meanwhile) refreshes the list instead of retrying blindly.
 */
vi.mock('../../auth/public', () => ({
  useAuth: () => ({ permissions: { can: () => true }, user: { id: 'admin-1', email: 'admin@test.local' } }),
}));
vi.mock('../../services/user.service', () => ({ userService: { listAll: vi.fn(), setMemberPassword: vi.fn() } }));
vi.mock('../../services/permission.service', () => ({
  permissionService: { getRoles: vi.fn(), assignUserRole: vi.fn(), transitionUserRoles: vi.fn(), getDepartments: vi.fn() },
}));

const ROLES = [
  { id: 'r-sales', name: 'Sales Executive', isSystem: false, createdAt: '', allowedScopes: ['OWN'] },
  { id: 'r-doc', name: 'Documentation Executive', isSystem: false, createdAt: '', allowedScopes: ['OWN'] },
  { id: 'r-mgr', name: 'Documentation Manager', isSystem: false, createdAt: '', allowedScopes: ['OWN', 'TEAM', 'DEPARTMENT', 'ORGANIZATION'] },
];
const MEMBERS = [
  { id: 'admin-1', email: 'admin@test.local', status: 'ACTIVE', createdAt: '2026-01-01T00:00:00Z', userRoles: [] },
  { id: 'm-1', email: 'moved@test.local', status: 'ACTIVE', createdAt: '2026-01-01T00:00:00Z', departmentId: 'd-sales',
    userRoles: [{ role: { id: 'r-sales', name: 'Sales Executive' }, scopeType: 'OWN' }] },
];
const DEPTS = [{ id: 'd-sales', name: 'Sales' }, { id: 'd-doc', name: 'Documentation' }];

function renderMembers() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MembersSettings /></QueryClientProvider>);
}
const rowFor = (email: string) => screen.getByText(email).closest('div[style*="grid"]') as HTMLElement;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(userService.listAll).mockResolvedValue(MEMBERS as any);
  vi.mocked(permissionService.getRoles).mockResolvedValue(ROLES as any);
  vi.mocked(permissionService.getDepartments).mockResolvedValue(DEPTS as any);
});

describe('Members → Change role', () => {
  it('sends one transition: from = current roles, to = new role at an allowed scope, new department', async () => {
    vi.mocked(permissionService.transitionUserRoles).mockResolvedValue({ changed: true } as any);
    renderMembers();
    await userEvent.click(within(await waitFor(() => rowFor('moved@test.local'))).getByRole('button', { name: /change role/i }));
    const dialog = await screen.findByRole('dialog', { name: /change role/i });
    await userEvent.selectOptions(within(dialog).getByLabelText(/new role/i), 'r-doc');
    expect(within(dialog).getByLabelText(/access scope/i).querySelectorAll('option')).toHaveLength(1); // OWN only
    await userEvent.selectOptions(within(dialog).getByLabelText(/department/i), 'd-doc');
    await userEvent.click(within(dialog).getByRole('button', { name: /^change role$/i }));
    await waitFor(() => expect(permissionService.transitionUserRoles).toHaveBeenCalledWith('m-1', {
      from: [{ roleId: 'r-sales', scopeType: 'OWN' }],
      to: [{ roleId: 'r-doc', scopeType: 'OWN' }],
      departmentId: 'd-doc',
    }));
  });

  it('a 409 shows "changed meanwhile" and refreshes the member list', async () => {
    vi.mocked(permissionService.transitionUserRoles).mockRejectedValue({ response: { status: 409 } });
    renderMembers();
    await userEvent.click(within(await waitFor(() => rowFor('moved@test.local'))).getByRole('button', { name: /change role/i }));
    const dialog = await screen.findByRole('dialog', { name: /change role/i });
    await userEvent.selectOptions(within(dialog).getByLabelText(/new role/i), 'r-doc');
    const before = vi.mocked(userService.listAll).mock.calls.length;
    await userEvent.click(within(dialog).getByRole('button', { name: /^change role$/i }));
    expect(await within(dialog).findByText(/changed meanwhile/i)).toBeTruthy();
    await waitFor(() => expect(vi.mocked(userService.listAll).mock.calls.length).toBeGreaterThan(before));
  });

  it('the add-role dialog offers only the selected role\'s allowed scopes', async () => {
    renderMembers();
    await userEvent.click(within(await waitFor(() => rowFor('moved@test.local'))).getByRole('button', { name: /add role/i }));
    const dialog = await screen.findByRole('dialog', { name: /assign role/i });
    await userEvent.selectOptions(within(dialog).getByLabelText(/^role$/i), 'r-mgr');
    expect(within(dialog).getByLabelText(/access scope/i).querySelectorAll('option')).toHaveLength(4);
    await userEvent.selectOptions(within(dialog).getByLabelText(/^role$/i), 'r-doc');
    expect(within(dialog).getByLabelText(/access scope/i).querySelectorAll('option')).toHaveLength(1);
  });
});
