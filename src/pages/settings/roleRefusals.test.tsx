/**
 * A role change the API refuses must be visible. Error bodies below are the backend's real ones:
 * AuthorizationError (403), BusinessRuleViolationError (422), DuplicateResourceError (409).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MembersSettings } from './MembersSettings';
import { OrgManagement } from './OrgManagement';
import { userService } from '../../services/user.service';
import { permissionService } from '../../services/permission.service';

const toastError = vi.fn();
vi.mock('../../components/notifications/notify', () => ({
  toast: { error: (m: string) => toastError(m), success: vi.fn(), info: vi.fn() },
}));
vi.mock('../../auth/public', () => ({
  useAuth: () => ({ permissions: { can: () => true }, user: { id: 'me' } }),
}));
vi.mock('../../services/user.service', () => ({ userService: { listAll: vi.fn() } }));
vi.mock('../../services/permission.service', () => ({
  permissionService: {
    getRoles: vi.fn(), getDepartments: vi.fn(), getRoleUsers: vi.fn(), getAllPermissions: vi.fn(), getRolePermissions: vi.fn(),
    createRole: vi.fn(), cloneRole: vi.fn(), assignUserRole: vi.fn(), unassignUserRole: vi.fn(),
    addRolePermission: vi.fn(), removeRolePermission: vi.fn(),
  },
}));

const api = vi.mocked(permissionService);
const refusal = (status: number, code: string, message: string) => ({ response: { status, data: { code, message } } });
const FORBIDDEN = refusal(403, 'AUTHORIZATION_ERROR', "You don't have permission.");
const LAST_ADMIN = refusal(422, 'BUSINESS_RULE_VIOLATION', 'Operation is not allowed.');
const DUPLICATE = refusal(409, 'DUPLICATE_RESOURCE', 'Resource already exists.');

const ONLY_YOURS = 'You can only give out permissions you have yourself.';
const KEEP_ADMIN = 'Your organization must keep at least one active Organization Admin.';

function show(ui: React.ReactElement) {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
  return userEvent.setup();
}
const expectToast = (message: string) => waitFor(() => expect(toastError).toHaveBeenCalledWith(message));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(userService.listAll).mockResolvedValue([
    { id: 'u1', email: 'alice@test.local', status: 'ACTIVE', createdAt: '2026-01-01T00:00:00Z', userRoles: [] },
  ] as never);
  api.getRoles.mockResolvedValue([{ id: 'r1', name: 'Closer', isSystem: false }] as never);
  api.getDepartments.mockResolvedValue([]);
  api.getRoleUsers.mockResolvedValue([{ id: 'u2', email: 'bob@test.local', status: 'ACTIVE', scopeType: 'OWN' }] as never);
  api.getAllPermissions.mockResolvedValue([
    { id: 'p1', slug: 'lead:view', module: 'Leads' },
    { id: 'p2', slug: 'role:manage', module: 'Admin' },
  ] as never);
  api.getRolePermissions.mockResolvedValue([{ id: 'p2', slug: 'role:manage', module: 'Admin' }] as never);
});

describe('Members → Role dialog', () => {
  async function assign() {
    const user = show(<MembersSettings />);
    await user.click(await screen.findByRole('button', { name: 'Role' }));
    await user.selectOptions(screen.getAllByRole('combobox').find(s => s.textContent?.includes('Select a role'))!, 'r1');
    await user.click(screen.getByRole('button', { name: 'Assign' }));
  }

  it('says why a 403 was refused and keeps the dialog open', async () => {
    api.assignUserRole.mockRejectedValue(FORBIDDEN);
    await assign();
    await expectToast(ONLY_YOURS);
    expect(screen.getByRole('button', { name: 'Assign' })).toBeTruthy();
  });

  it('falls back to a plain message when the API gives none', async () => {
    api.assignUserRole.mockRejectedValue(new Error('Server Error: 500'));
    await assign();
    await expectToast('Failed to assign role.');
  });
});

describe('Authorization console → User Assignment', () => {
  async function openRole() {
    const user = show(<OrgManagement />);
    await user.click(screen.getByRole('tab', { name: 'User Assignment' }));
    await screen.findByRole('option', { name: 'Closer' });
    await user.selectOptions(screen.getByLabelText('Select role'), 'r1');
    return user;
  }

  it('says why assigning was refused', async () => {
    api.assignUserRole.mockRejectedValue(FORBIDDEN);
    const user = await openRole();
    await user.click(screen.getByRole('button', { name: 'Assign User' }));
    await screen.findByRole('option', { name: 'alice@test.local' });
    await user.selectOptions(screen.getByLabelText('Select user to assign'), 'u1');
    await user.click(screen.getByRole('button', { name: 'Assign' }));
    await expectToast(ONLY_YOURS);
  });

  it('says why the last Organization Admin cannot be removed', async () => {
    api.unassignUserRole.mockRejectedValue(LAST_ADMIN);
    const user = await openRole();
    await user.click(await screen.findByRole('button', { name: 'Remove bob@test.local from role' }));
    await expectToast(KEEP_ADMIN);
  });

  it('shows the API message for any other refused removal', async () => {
    api.unassignUserRole.mockRejectedValue(FORBIDDEN);
    const user = await openRole();
    await user.click(await screen.findByRole('button', { name: 'Remove bob@test.local from role' }));
    await expectToast("You don't have permission.");
  });
});

describe('Authorization console → Role Builder', () => {
  it('says why copying a role was refused', async () => {
    api.cloneRole.mockRejectedValue(FORBIDDEN);
    const user = show(<OrgManagement />);
    await user.click(await screen.findByTitle('Duplicate role'));
    await expectToast(ONLY_YOURS);
  });

  it('says the copy already exists', async () => {
    api.cloneRole.mockRejectedValue(DUPLICATE);
    const user = show(<OrgManagement />);
    await user.click(await screen.findByTitle('Duplicate role'));
    await expectToast('A role named "Closer (Copy)" already exists.');
  });

  it('says a new role name is taken', async () => {
    api.createRole.mockRejectedValue(DUPLICATE);
    const user = show(<OrgManagement />);
    await user.click(screen.getByRole('button', { name: 'New' }));
    await user.type(screen.getByPlaceholderText('Role name…'), 'Closer{Enter}');
    await expectToast('A role named "Closer" already exists.');
  });

  it('says why granting a permission was refused', async () => {
    api.addRolePermission.mockRejectedValue(FORBIDDEN);
    const user = show(<OrgManagement />);
    await user.click(await screen.findByText('Closer'));
    await user.click(await screen.findByRole('checkbox', { name: 'Leads View Leads' }));
    await expectToast(ONLY_YOURS);
  });

  it('says why revoking a permission was refused', async () => {
    api.removeRolePermission.mockRejectedValue(LAST_ADMIN);
    const user = show(<OrgManagement />);
    await user.click(await screen.findByText('Closer'));
    await user.click(await screen.findByRole('checkbox', { name: 'Admin Manage Roles', checked: true }));
    await expectToast(KEEP_ADMIN);
  });
});
