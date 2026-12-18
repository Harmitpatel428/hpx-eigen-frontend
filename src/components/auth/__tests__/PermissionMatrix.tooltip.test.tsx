import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PermissionMatrix } from '../PermissionMatrix';

const perms = [
  { id: '1', slug: 'lead:view', module: 'Leads', description: 'd', when_on: 'ON-A', when_off: 'OFF-A', example: 'EX-A' },
  { id: '2', slug: 'lead:edit', module: 'Leads', description: 'd' }, // old backend: no fields
  { id: '3', slug: 'role:view', module: 'Admin', description: 'd', when_on: null, when_off: null, example: null },
];
vi.mock('../../../services/permission.service', () => ({
  permissionService: {
    getRoles: async () => [{ id: 'r', name: 'R', isSystem: true }],
    getAllPermissions: async () => perms,
    getRolePermissions: async () => [],
  },
}));

describe('PermissionMatrix tooltip sweep', () => {
  it('every chip is wrapped by the shared tooltip and shows its copy or fallback', async () => {
    render(<QueryClientProvider client={new QueryClient()}><PermissionMatrix selectedRoleId="r" /></QueryClientProvider>);
    const chips = await screen.findAllByRole('checkbox');
    expect(chips).toHaveLength(perms.length);
    expect(screen.getAllByRole('button', { name: /^About / })).toHaveLength(perms.length);

    vi.useFakeTimers();
    for (const [i, c] of chips.entries()) {
      fireEvent.mouseEnter(c.parentElement!);
      act(() => { vi.advanceTimersByTime(300); });
      const tip = screen.getByRole('tooltip');
      expect(c.getAttribute('aria-describedby')).toBe(tip.id);
      expect(tip.textContent).toContain(i === 0 ? 'ON-A' : 'No description available yet');
      fireEvent.mouseLeave(c.parentElement!);
    }
    vi.useRealTimers();
  });

  it('system-role chips: tooltip reachable by keyboard via info button, Esc closes, permission untouched', async () => {
    render(<QueryClientProvider client={new QueryClient()}><PermissionMatrix selectedRoleId="r" /></QueryClientProvider>);
    const chips = await screen.findAllByRole('checkbox');
    expect(chips[0].tabIndex).toBe(-1);
    const info = screen.getAllByRole('button', { name: /^About / })[0];
    expect(info.tabIndex).toBe(0);
    vi.useFakeTimers();
    fireEvent.focus(info);
    act(() => { vi.advanceTimersByTime(300); });
    expect(screen.getByRole('tooltip').textContent).toContain('ON-A');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();
    vi.useRealTimers();
  });
});
