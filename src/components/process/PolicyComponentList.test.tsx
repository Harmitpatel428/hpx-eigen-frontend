import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PolicyComponentList } from './PolicyComponentList';
import type { DocCasePolicyAssignment, DocCaseDocument } from '../../types';
import { readFileSync } from 'node:fs';

vi.mock('../notifications/notify', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../services/process.service', () => ({
  processKeys: { assignees: (p: string) => ['process-assignees', p] },
  processService: { listAssignees: vi.fn().mockResolvedValue([]), assignComponent: vi.fn() },
}));

afterEach(cleanup);

const comp = (selectionId: string, name: string, extra: object = {}, isMandatory = true) => ({
  selectionId, componentId: `c-${selectionId}`, displayOrder: 0,
  component: { id: `c-${selectionId}`, name, description: null, isMandatory, displayOrder: 0, isActive: true, deletedAt: null },
  ...extra,
});
const assignments = (components: object[]) => [{
  id: 'pa1', caseTypeId: 't1', proposalDate: null, actualDate: null, displayOrder: 0, isPrimary: true, derived: false,
  caseType: { id: 't1', name: 'Health', key: 'h', status: 'ACTIVE', deletedAt: null }, components,
}] as unknown as DocCasePolicyAssignment[];
const docs = (statuses: (string | null)[]) => statuses.map((s, i) => ({
  id: `d${i}`, processRequirementStatus: s, componentSources: [{ policyComponentId: 's1' }],
})) as unknown as DocCaseDocument[];
const ana = { id: 'u1', firstName: 'Asha', lastName: 'Rao', emailHandle: 'asha', eligible: true };

const renderList = (props: Partial<React.ComponentProps<typeof PolicyComponentList>> & { a: object[]; d?: DocCaseDocument[] }) => {
  const { a, d = [], ...rest } = props;
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <PolicyComponentList assignments={assignments(a)} documents={d} phase="window" showBlocked={false}
        canAssign={false} onAssigned={() => {}} {...rest} />
    </QueryClientProvider>,
  );
};

describe('PolicyComponentList', () => {
  it('doc phase shows names only', () => {
    renderList({ a: [comp('s1', 'Medical', { assignee: ana, processStatus: 'IN_PROGRESS' })], phase: 'doc', canAssign: true });
    expect(screen.getByText('Medical')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Mandatory' })).toBeTruthy();
    expect(screen.queryByText('Asha Rao')).toBeNull();
    expect(screen.queryByText('In progress')).toBeNull();
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('window phase shows assignee, status chip, fraction with aria-valuetext', () => {
    renderList({ a: [comp('s1', 'Medical', { assignee: ana, processStatus: 'IN_PROGRESS' })], d: docs(['RECEIVED_BY_PROCESS', 'RECEIVED_BY_PROCESS', 'RECEIVED_BY_PROCESS', null, null]) });
    expect(screen.getByText('Asha Rao')).toBeTruthy();
    expect(screen.getByText('In progress')).toBeTruthy();
    expect(screen.getByText('3/5')).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuetext')).toBe('3 of 5 requirements received');
  });

  it('blocked column only when showBlocked', () => {
    const d = docs(['BLOCKED', 'BLOCKED', null]);
    const { unmount } = renderList({ a: [comp('s1', 'Medical')], d, showBlocked: true });
    expect(screen.getByRole('img', { name: '2 blocked' })).toBeTruthy();
    unmount();
    renderList({ a: [comp('s1', 'Medical')], d, showBlocked: false });
    expect(screen.queryByLabelText('2 blocked')).toBeNull();
  });

  it('Assign for unassigned, Reassign for assigned, only with canAssign in window', () => {
    const a = [comp('s1', 'Medical'), comp('s2', 'Dental', { assignee: ana })];
    const { unmount } = renderList({ a, canAssign: true });
    expect(screen.getByRole('button', { name: 'Assign Medical' }).textContent).toBe('Assign');
    expect(screen.getByRole('button', { name: 'Reassign Dental' }).textContent).toBe('Reassign');
    unmount();
    renderList({ a, canAssign: false });
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('frozen hides actions', () => {
    renderList({ a: [comp('s1', 'Medical', { assignee: ana })], phase: 'frozen', canAssign: true });
    expect(screen.getByText('Asha Rao')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('ineligible assignee shows "Not eligible" and Reassign', () => {
    renderList({ a: [comp('s1', 'Medical', { assignee: { ...ana, eligible: false } })], canAssign: true });
    expect(screen.getByText('Not eligible')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reassign Medical' })).toBeTruthy();
  });

  it('zero linked requirements shows "No requirements" with no progressbar', () => {
    renderList({ a: [comp('s1', 'Medical')] });
    expect(screen.getByText('No requirements')).toBeTruthy();
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.getByText('Unassigned')).toBeTruthy();
    expect(screen.getByText('Not started')).toBeTruthy();
  });

  it('expandable name toggles renderExpanded one row at a time', () => {
    renderList({ a: [comp('s1', 'Medical'), comp('s2', 'Dental')], expandable: true, renderExpanded: s => <p>detail {s.component.name}</p> });
    expect(screen.getByRole('button', { name: 'Medical' }).hasAttribute('aria-controls')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Medical' }));
    expect(screen.getByText('detail Medical')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Medical' }).getAttribute('aria-controls')).toBe('component-panel-s1');
    fireEvent.click(screen.getByRole('button', { name: 'Dental' }));
    expect(screen.queryByText('detail Medical')).toBeNull();
    expect(screen.getByText('detail Dental')).toBeTruthy();
  });

  // jsdom has no layout, so guard the cause: anything `.list-row:hover` sets that could move or
  // resize the row must be pinned by the row's own inline style (which outranks the stylesheet).
  it('hover cannot change the row geometry', () => {
    const indexCss = readFileSync('src/index.css', 'utf8'); // vitest stubs CSS imports to ''
    const hover = indexCss.match(/\.list-row:hover\s*\{([^}]*)\}/)?.[1] ?? '';
    const props = hover.split(';').map(d => d.split(':')[0].trim()).filter(Boolean);
    expect(props).toContain('margin'); // the rule was found and still has the layout-affecting declaration
    const paintOnly = ['background', 'background-color', 'border-radius', 'border-color', 'border-bottom-color', 'color', 'box-shadow', 'outline', 'opacity'];
    renderList({ a: [comp('s1', 'Medical')], canAssign: true });
    const row = screen.getByRole('listitem');
    const unpinned = props.filter(p => !paintOnly.includes(p) && !row.style.getPropertyValue(p));
    expect(unpinned).toEqual([]);
  });
});
