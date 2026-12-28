import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ActivitiesView, type ActivitiesAdapter } from './ActivitiesView';

/**
 * Bucket lists contain task-less follow-up rows (a lead whose follow-up date is due/overdue but has no
 * open task). They carry leadId (opened through it — the id is never parsed) and openTask: false, so
 * they cannot be selected for bulk complete. Mark Done on them plans the next follow-up (markDone.test).
 */
afterEach(() => { cleanup(); localStorage.clear(); });

const rows = [
  { id: 'followup:lead-a', leadId: 'lead-a', kind: 'FOLLOW_UP', openTask: false, overdue: true, state: 'PENDING', type: 'FOLLOW_UP_SCHEDULED', subject: 'Follow-up scheduled', scheduledAt: '2026-12-10T00:00:00.000Z', company: 'Acme' },
  { id: 'task-b', leadId: 'lead-b', kind: 'FOLLOW_UP', openTask: true, overdue: true, state: 'PENDING', type: 'FOLLOW_UP_SCHEDULED', subject: 'Call back', scheduledAt: '2026-12-11T00:00:00.000Z', company: 'Bolt' },
];

function adapter(list: any[] = rows): ActivitiesAdapter {
  return {
    queryKey: 'test-activities', heading: 'Activities', entityNoun: 'lead', fullPage: true,
    filters: [{ key: 'OVERDUE', label: 'Overdue' }], defaultFilter: 'OVERDUE', templates: [], keyboardShortcuts: [],
    emptyStates: {}, storage: { tab: 't', sticky: 's', unlock: 'u', lastLocation: 'l', savedLocations: 'sl' },
    activityIcon: () => null,
    list: async () => ({ data: list, total: list.length }),
    toVM: (a: any) => ({
      id: a.id, state: a.state, type: a.type, subject: a.subject, scheduledAt: a.scheduledAt, completedAt: null,
      createdAt: a.scheduledAt, metadata: {}, actorName: '', entityId: a.leadId,
      identity: { company: a.company, person: null, code: null }, openTask: a.openTask, overdue: a.overdue,
    }),
    complete: vi.fn(), bulkComplete: vi.fn(),
    scheduleTitle: 'Schedule', subjectPlaceholder: '', EntityPicker: () => null, getPickedEntityId: () => '',
    createFromModal: vi.fn(), defaultCreateType: 'OTHER', isSelectable: () => true, editNeedsFocus: true,
  };
}

async function renderView(onOpen = vi.fn(), list: any[] = rows) {
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ActivitiesView adapter={adapter(list)} canEdit onOpen={onOpen} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  await screen.findByText('Follow-up scheduled');
  const rowOf = (subject: string) => screen.getByText(subject).closest('.activity-checkbox')?.parentElement?.parentElement as HTMLElement
    ?? (screen.getByText(subject).parentElement!.parentElement!.parentElement!.parentElement as HTMLElement);
  return { onOpen, rowOf };
}

describe('task-less follow-up rows', () => {
  it('offer Mark Done but no bulk checkbox; a row with an open task has both', async () => {
    const { rowOf } = await renderView();
    const taskless = rowOf('Follow-up scheduled');
    const withTask = rowOf('Call back');
    expect(within(taskless).getByRole('button', { name: /^Mark Done: / })).toBeTruthy();
    expect(taskless.querySelector('input.activity-check-input')).toBeNull();
    expect(within(withTask).getByRole('button', { name: /^Mark Done: / })).toBeTruthy();
    expect(withTask.querySelector('input.activity-check-input')).not.toBeNull();
  });

  it('opens the lead through leadId', async () => {
    const { onOpen } = await renderView();
    await userEvent.click(screen.getByRole('button', { name: 'Open lead: Acme' }));
    expect(onOpen).toHaveBeenCalledWith('lead-a');
  });

  it('"a" (select all) skips task-less rows', async () => {
    await renderView();
    await userEvent.keyboard('a');
    expect(await screen.findByText(/Mark Done \(1\)/)).toBeTruthy();
  });

  it('red follows the server flag, and only while the row is still open', async () => {
    const future = '2099-01-01T00:00:00.000Z';
    const { rowOf } = await renderView(undefined, [
      { ...rows[0], scheduledAt: future },
      { ...rows[1], state: 'COMPLETED', openTask: false },
    ]);
    const iconColour = (s: string) => (rowOf(s).querySelector('.activity-icon') as HTMLElement).style.color;
    expect(iconColour('Follow-up scheduled')).toBe('rgb(239, 68, 68)');
    expect(iconColour('Call back')).not.toBe('rgb(239, 68, 68)');
  });
});
