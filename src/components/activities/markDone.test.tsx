import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { ActivitiesPage } from '../../pages/ActivitiesPage';
import { ProcessActivitiesPanel } from '../process/ProcessActivitiesPanel';
import { DocActivitiesPanel } from '../documentation/DocActivitiesPanel';
import { leadActivityService } from '../../services/lead-activity.service';
import { processService } from '../../services/process.service';
import { documentationService } from '../../services/documentation.service';
import { leadNotesService } from '../../services/lead-notes.service';
import { toast } from '../notifications/notify';

let may: (slug: string) => boolean = () => true;
vi.mock('../../auth/context/AuthContext', () => ({ useAuth: () => ({ permissions: { can: (s: string) => may(s) }, user: { id: 'u' } }) }));
vi.mock('../../services/lead-activity.service', () => ({ leadActivityService: { findAll: vi.fn(), markComplete: vi.fn(), create: vi.fn(), bulkComplete: vi.fn() } }));
vi.mock('../../services/process.service', () => ({ processService: { listGlobalActivities: vi.fn(), completeActivity: vi.fn(), createCaseActivity: vi.fn(), listCases: vi.fn() } }));
vi.mock('../../services/documentation.service', () => ({ documentationService: { listActivities: vi.fn(), completeActivity: vi.fn(), bulkCompleteActivities: vi.fn(), createActivity: vi.fn(), listCases: vi.fn() } }));

vi.mock('../../services/lead-notes.service', async original => ({ ...await original<object>(), leadNotesService: { create: vi.fn(), list: vi.fn(), summary: vi.fn() } }));
vi.mock('../notifications/notify', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const lead = { id: 'lead-a', firstName: 'A', lastName: 'B', company: 'Acme', stage: 'FOLLOW_UP' };
const row = (over: Record<string, unknown>) => ({ id: 't1', leadId: 'lead-a', lead, state: 'PENDING', type: 'MEETING_SCHEDULED', subject: 'Demo', scheduledAt: '2026-01-05T00:00:00.000Z', createdAt: '2026-01-01T06:00:00.000Z', completedAt: null, metadata: {}, actor: null, kind: 'TASK', openTask: true, overdue: true, ...over });
const followUp = row({ id: 'followup:lead-a', kind: 'FOLLOW_UP', openTask: false, type: 'FOLLOW_UP_SCHEDULED', subject: 'Follow-up scheduled' });
const show = (ui: ReactNode) => render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{ui}</QueryClientProvider></MemoryRouter>);
const sales = (...rows: unknown[]) => vi.mocked(leadActivityService.findAll).mockResolvedValue({ data: rows, total: rows.length } as never);
const markDone = (name: RegExp | string = /^Mark Done: /) => screen.findByRole('button', { name });
const confirm = () => screen.getByRole('button', { name: 'Mark Done' });

beforeEach(() => { may = () => true; vi.clearAllMocks(); vi.mocked(leadActivityService.markComplete).mockResolvedValue({} as never); vi.mocked(leadActivityService.create).mockResolvedValue({} as never); vi.mocked(leadNotesService.create).mockResolvedValue({} as never); });
afterEach(() => { cleanup(); localStorage.clear(); });

const done = () => screen.findByRole('group', { name: /is done/ });
const note = (text: string) => fireEvent.change(screen.getByPlaceholderText(/note/i), { target: { value: text } });
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save' }));

describe('Mark Done in the Sales list', () => {
  it.each([['a follow-up with no open task', followUp, 'followup:lead-a'], ['a follow-up task', row({ id: 't2', kind: 'FOLLOW_UP', type: 'FOLLOW_UP_SCHEDULED' }), 't2'], ['any other activity', row({}), 't1']])(
    'one press finishes %s: no date and no note asked for', async (_, activity, id) => {
      sales(activity);
      show(<ActivitiesPage embedded />);
      const button = await markDone();
      expect(button.textContent).toBe('Mark Done');
      sales(); // finished: the server lists it no more
      fireEvent.click(button);
      await done();
      expect(leadActivityService.markComplete).toHaveBeenCalledExactlyOnceWith(id, undefined);
      expect(screen.queryByRole('button', { name: /Mark Done/ })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      expect(screen.queryByText('Acme')).toBeNull(); // and nothing more was saved
      expect(leadNotesService.create).not.toHaveBeenCalled();
      expect(leadActivityService.create).not.toHaveBeenCalled();
    });

  it('offers a note afterwards, kept in the lead', async () => {
    sales(followUp);
    show(<ActivitiesPage embedded />);
    fireEvent.click(await markDone());
    await done();
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    note(' spoke to the partner ');
    save();
    await waitFor(() => expect(leadNotesService.create).toHaveBeenCalledExactlyOnceWith('lead-a', { content: 'spoke to the partner' }));
    expect(leadActivityService.create).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole('group', { name: /is done/ })).toBeNull());
  });

  it('offers a next follow-up afterwards', async () => {
    sales(followUp);
    show(<ActivitiesPage embedded />);
    fireEvent.click(await markDone());
    await done();
    fireEvent.click(screen.getByRole('button', { name: 'Tomorrow' }));
    save();
    await waitFor(() => expect(leadActivityService.create).toHaveBeenCalledExactlyOnceWith({ leadId: 'lead-a', type: 'FOLLOW_UP_SCHEDULED', subject: 'Follow-up scheduled', scheduledAt: expect.any(String) }));
    expect(leadNotesService.create).not.toHaveBeenCalled();
  });

  it('says so, with the text, when only the note was not saved, and saves only the note again', async () => {
    vi.mocked(leadNotesService.create).mockRejectedValueOnce(new Error('no'));
    sales(followUp);
    show(<ActivitiesPage embedded />);
    fireEvent.click(await markDone());
    await done();
    note('spoke to the partner');
    fireEvent.click(screen.getByRole('button', { name: 'Tomorrow' }));
    save();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('spoke to the partner'), expect.anything()));
    vi.mocked(toast.error).mock.calls[0][1]!.action!.onClick();
    await waitFor(() => expect(leadNotesService.create).toHaveBeenCalledTimes(2));
    expect(leadActivityService.create).toHaveBeenCalledTimes(1);
  });

  it('keeps a note that was not saved in its box, and offers to try again', async () => {
    vi.mocked(leadNotesService.create).mockRejectedValueOnce(new Error('no'));
    sales(row({}));
    show(<ActivitiesPage embedded />);
    fireEvent.click(await markDone());
    await done();
    note('spoke to them');
    save();
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect((screen.getByPlaceholderText(/note/i) as HTMLTextAreaElement).value).toBe('spoke to them');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(leadNotesService.create).toHaveBeenCalledTimes(2));
    expect(leadActivityService.markComplete).toHaveBeenCalledTimes(1);
  });

  it('completes once, however often it is pressed', async () => {
    sales(row({}));
    let answer!: () => void;
    vi.mocked(leadActivityService.markComplete).mockReturnValue(new Promise(r => { answer = r as () => void; }));
    show(<ActivitiesPage embedded />);
    const press = await markDone();
    fireEvent.click(press);
    fireEvent.click(press); // a double click arrives before the button is drawn as disabled
    await waitFor(() => expect((screen.getByRole('button', { name: /^Mark Done: / }) as HTMLButtonElement).disabled).toBe(true));
    expect(leadActivityService.markComplete).toHaveBeenCalledTimes(1);
    answer(); // every save ends; one left open would still count as running in the next test
    await done();
  });

  it('stays open when finishing fails, and says so', async () => {
    sales(row({}));
    vi.mocked(leadActivityService.markComplete).mockRejectedValueOnce(new Error('no'));
    show(<ActivitiesPage embedded />);
    const button = await markDone();
    vi.mocked(leadActivityService.findAll).mockReturnValue(new Promise(() => {}));
    fireEvent.click(button);
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(screen.queryByRole('group', { name: /is done/ })).toBeNull();
    // the button is ready again at once, though the list cannot be read again while the connection is down
    await waitFor(() => expect((screen.getByRole('button', { name: /^Mark Done: / }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(await markDone());
    await done();
    expect(leadActivityService.markComplete).toHaveBeenCalledTimes(2);
  });

  it('is not offered to someone who may only read', async () => {
    may = s => s === 'lead:view';
    sales(followUp, row({}));
    show(<ActivitiesPage embedded />);
    await screen.findByText('Demo');
    expect(screen.queryByRole('button', { name: /Mark Done/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Schedule/ })).toBeNull();
  });
});

const caseRow = { id: 'p1', state: 'PENDING', type: 'FOLLOW_UP', subject: 'Chase the bank', scheduledAt: '2099-03-04T00:00:00.000Z', createdAt: '2026-01-01T06:07:00.000Z', completedAt: null, metadata: {}, actor: null, case: { id: 'c1', caseNumber: 'EX-1', lead } };

describe('Process activities carry a date and no time', () => {
  beforeEach(() => {
    vi.mocked(processService.listGlobalActivities).mockResolvedValue({ data: [caseRow], total: 1 } as never);
    vi.mocked(processService.listCases).mockResolvedValue({ cases: [{ id: 'c1', caseNumber: 'EX-1', lead }] } as never);
    vi.mocked(processService.createCaseActivity).mockResolvedValue({} as never);
    vi.mocked(processService.completeActivity).mockResolvedValue({} as never);
  });

  it('has a written Mark Done, and shows the due date without any time', async () => {
    show(<ProcessActivitiesPanel />);
    expect((await markDone('Mark Done: Chase the bank, Acme')).textContent).toBe('Mark Done');
    expect(screen.getByText('04/03/2099').textContent).toBe('04/03/2099');
  });

  it('schedules with a date only', async () => {
    show(<ProcessActivitiesPanel />);
    await screen.findByText('Chase the bank');
    fireEvent.click(screen.getByRole('button', { name: /Schedule/ }));
    expect(document.querySelector('input[type="time"]')).toBeNull();
    expect(screen.queryByRole('option', { name: 'Custom' })).toBeNull(); // it only asked for an end time
    fireEvent.change(screen.getByLabelText('Search cases'), { target: { value: 'EX' } });
    fireEvent.mouseDown(await screen.findByRole('option', { name: /Acme/ }));
    fireEvent.change(screen.getByPlaceholderText(/Chase signed mandate/), { target: { value: 'Ring' } });
    fireEvent.change(document.querySelector('input[type="date"]')!, { target: { value: '2099-03-09' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Schedule' }).at(-1)!);
    await waitFor(() => expect(processService.createCaseActivity).toHaveBeenCalledWith('c1', { type: 'FOLLOW_UP', subject: 'Ring', scheduledAt: '2099-03-09T00:00:00.000Z' }));
  });

  it('plans a next follow-up with a date only', async () => {
    show(<ProcessActivitiesPanel />);
    fireEvent.click(await markDone());
    fireEvent.click(screen.getByRole('button', { name: 'Tomorrow' }));
    fireEvent.click(confirm());
    await waitFor(() => expect(processService.completeActivity).toHaveBeenCalledWith('p1', { note: undefined, nextFollowUp: expect.stringMatching(/^\d{4}-\d\d-\d\dT00:00:00\.000Z$/) }));
    fireEvent.click(await markDone());
    fireEvent.click(screen.getByRole('button', { name: 'Custom' }));
    expect(document.querySelector('input[type="time"]')).toBeNull();
  });

  it('leaves Documentation its time fields', async () => {
    vi.mocked(documentationService.listActivities).mockResolvedValue({ data: [], total: 0 } as never);
    show(<DocActivitiesPanel />);
    fireEvent.click(await screen.findByRole('button', { name: /Schedule/ }));
    expect(document.querySelector('input[type="time"]')).not.toBeNull();
  });
});
