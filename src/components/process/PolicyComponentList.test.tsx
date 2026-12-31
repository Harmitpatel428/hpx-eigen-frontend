import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PolicyComponentList } from './PolicyComponentList';
import type { DocCasePolicyAssignment, DocCaseDocument } from '../../types';
import { readFileSync } from 'node:fs';
import { processService } from '../../services/process.service';
import { toast } from '../notifications/notify';

vi.mock('../notifications/notify', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('../../services/process.service', () => ({
  processKeys: { assignees: (p: string) => ['process-assignees', p] },
  processService: { listAssignees: vi.fn().mockResolvedValue([]), assignComponent: vi.fn(), bulkAssignComponents: vi.fn() },
}));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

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

  describe('bulk selection', () => {
    const TWO = { actualDate: '2027-01-29', proposedDate: '2027-01-21' };
    const giveDates = () => {
      for (const [label, value] of [['Actual Date', TWO.actualDate], ['Proposed Date', TWO.proposedDate]]) fireEvent.change(screen.getByLabelText(label), { target: { value } });
      fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    };
    const policy = (id: string, name: string, components: object[]) => ({ ...assignments(components)[0], id, caseType: { id, name, key: id, status: 'ACTIVE', deletedAt: null } }) as unknown as DocCasePolicyAssignment;
    const two = () => [
      policy('pa1', 'Health', [comp('s1', 'Medical'), comp('s2', 'Dental', { assignee: ana, processStatus: 'IN_PROGRESS' })]),
      policy('pa2', 'Power', [comp('s3', 'Duty')]),
      policy('pa3', 'Empty', []),
    ];
    const meera = { id: 'u2', firstName: 'Meera', lastName: 'Shah', email: 'meera@test.invalid' };
    const onAssigned = vi.fn();
    const ui = (over: Partial<React.ComponentProps<typeof PolicyComponentList>> = {}) => (
      <PolicyComponentList assignments={two()} documents={[]} phase="window" showBlocked canAssign caseId="c1" onAssigned={onAssigned} {...over} />
    );
    const mount = (over = {}) => {
      vi.mocked(processService.listAssignees).mockResolvedValue([meera] as never);
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const wrap = (o = {}) => <QueryClientProvider client={client}>{ui(o)}</QueryClientProvider>;
      const v = render(wrap(over));
      return { rerender: (o = {}) => v.rerender(wrap(o)) };
    };
    const box = (name: string) => screen.getByRole('checkbox', { name }) as HTMLInputElement;
    const bar = () => screen.queryByRole('group', { name: 'Selected components' });
    const assignTo = async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Assign to…' }));
      giveDates();
      fireEvent.click(await screen.findByRole('button', { name: /Meera Shah/ }));
      fireEvent.click(screen.getByRole('button', { name: /^Assign \d+ components?$/ }));
    };

    it.each([
      ['no caseId (Documentation page)', { caseId: undefined }], ['no permission', { canAssign: false }],
      ['frozen', { phase: 'frozen' }], ['before accept', { phase: 'pending' }], ['returned', { phase: 'doc' }],
    ])('no checkboxes: %s', (_n, over) => {
      mount(over);
      expect(screen.queryByRole('checkbox')).toBeNull();
    });

    it('policy checkbox selects all / none and is indeterminate in between; empty policy has none', () => {
      mount();
      expect(screen.queryByRole('checkbox', { name: 'Select all in Empty' })).toBeNull();
      const all = box('Select all in Health');
      fireEvent.click(box('Select Medical'));
      expect([all.checked, all.indeterminate]).toEqual([false, true]);
      fireEvent.click(all);
      expect([all.checked, all.indeterminate, box('Select Dental').checked]).toEqual([true, false, true]);
      expect(box('Select Duty').checked).toBe(false);
      fireEvent.click(all);
      expect([all.checked, all.indeterminate, box('Select Medical').checked]).toEqual([false, false, false]);
      expect(bar()).toBeNull();
    });

    it('selection spans policies; one request with every id; success clears, refreshes and toasts once', async () => {
      vi.mocked(processService.bulkAssignComponents).mockResolvedValue({ caseId: 'c1', assignedTo: 'u2', changed: 3, unchanged: 0 });
      mount();
      fireEvent.click(box('Select all in Health'));
      fireEvent.click(box('Select Duty'));
      expect(bar()!.textContent).toContain('3 selected');
      fireEvent.click(screen.getByRole('button', { name: 'Assign to…' }));
      giveDates();
      expect(await screen.findByText('1 of 3 already has an assignee and will be reassigned. Status and requirement annotations are kept.')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      await assignTo();
      await waitFor(() => expect(toast.success).toHaveBeenCalledWith('3 components assigned to Meera Shah'));
      expect(processService.bulkAssignComponents).toHaveBeenCalledTimes(1);
      expect(processService.bulkAssignComponents).toHaveBeenCalledWith('c1', ['s1', 's2', 's3'], 'u2', ['s1', 's2', 's3'].map(selectionId => ({ selectionId, ...TWO })));
      expect(onAssigned).toHaveBeenCalledTimes(1);
      expect(bar()).toBeNull();
      expect(box('Select Medical').checked).toBe(false);
    });

    it('nothing changed -> info toast, still clears and refreshes', async () => {
      vi.mocked(processService.bulkAssignComponents).mockResolvedValue({ caseId: 'c1', assignedTo: 'u2', changed: 0, unchanged: 1 });
      mount();
      fireEvent.click(box('Select Medical'));
      await assignTo();
      await waitFor(() => expect(toast.info).toHaveBeenCalledWith('Already assigned to Meera Shah. Nothing changed.'));
      expect(toast.success).not.toHaveBeenCalled();
      expect(onAssigned).toHaveBeenCalledTimes(1);
      expect(bar()).toBeNull();
    });

    it('rejection -> reason shown, data refreshed, picker and selection stay', async () => {
      vi.mocked(processService.bulkAssignComponents).mockRejectedValue({ response: { status: 422, data: { code: 'BULK_ASSIGN_REJECTED', message: 'Some selected components are no longer on this case. Nothing was assigned.' } } });
      const { rerender } = mount();
      fireEvent.click(box('Select Medical'));
      fireEvent.click(box('Select Duty'));
      await assignTo();
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Some selected components are no longer on this case. Nothing was assigned.'));
      expect(onAssigned).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('dialog')).toBeTruthy();
      // The refresh drops the stale row: the picker now offers only what is still there.
      rerender({ assignments: two().slice(0, 1) });
      expect(screen.getByRole('button', { name: 'Assign 1 component' })).toBeTruthy();
    });

    it('the case freezing mid-selection removes checkboxes, bar and picker', () => {
      const { rerender } = mount();
      fireEvent.click(box('Select Medical'));
      fireEvent.click(screen.getByRole('button', { name: 'Assign to…' }));
      giveDates();
      rerender({ phase: 'frozen' });
      expect(screen.queryByRole('checkbox')).toBeNull();
      expect(bar()).toBeNull();
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('a picker closed by an emptied selection does not reopen on the next tick', () => {
      const { rerender } = mount();
      fireEvent.click(box('Select Duty'));
      fireEvent.click(screen.getByRole('button', { name: 'Assign to…' }));
      giveDates();
      rerender({ assignments: two().slice(0, 1) });
      expect(screen.queryByRole('dialog')).toBeNull();
      fireEvent.click(box('Select Medical'));
      expect(bar()).toBeTruthy();
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('Clear empties the selection', () => {
      mount();
      fireEvent.click(box('Select Medical'));
      fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
      expect(bar()).toBeNull();
      expect(box('Select Medical').checked).toBe(false);
    });
  });
});
