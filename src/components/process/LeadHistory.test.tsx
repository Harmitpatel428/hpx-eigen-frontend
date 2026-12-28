import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ProcessActivitiesTab, ProcessNotesTab } from './LeadHistory';
import { processService } from '../../services/process.service';
import { toast } from '../notifications/notify';

let canWrite = true;
vi.mock('../../auth/context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'me', firstName: 'Mira', lastName: 'Test' }, permissions: { can: () => canWrite } }),
}));
vi.mock('../notifications/notify', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('../../services/process.service', () => ({
  processKeys: { activities: (id: string) => ['process-activities', id] },
  processService: { listCaseActivities: vi.fn(), createCaseActivity: vi.fn(), completeActivity: vi.fn() },
}));

const list = vi.mocked(processService.listCaseActivities), create = vi.mocked(processService.createCaseActivity);
const ago = (days: number, hour = 9) => { const d = new Date(); d.setDate(d.getDate() - days); d.setHours(hour, 0, 0, 0); return d.toISOString(); };
const actor = { firstName: 'Asha', lastName: 'Test' };
const activity = (over: Record<string, unknown>) => ({ id: 'a1', type: 'CALL', state: 'COMPLETED', subject: 'Subject', scheduledAt: null, completedAt: ago(1), createdAt: ago(1), metadata: {}, actor, ...over }) as never;
const docCase = (over: Record<string, unknown> = {}) => ({ id: 'c1', caseNotes: [], ...over }) as never;
const show = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const box = () => screen.getByLabelText<HTMLTextAreaElement>('New note');

beforeEach(() => { canWrite = true; sessionStorage.clear(); list.mockResolvedValue([]); create.mockResolvedValue({ id: 'new', type: 'NOTE', state: 'COMPLETED', subject: 'saved', completedAt: new Date().toISOString(), createdAt: new Date().toISOString() } as never); });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('Notes', () => {
  it('lists both departments’ notes newest first, with who wrote them, and marks what the client sees', async () => {
    list.mockResolvedValue([activity({ id: 'n1', type: 'NOTE', subject: 'From Process', completedAt: ago(1) }), activity({ id: 'x', subject: 'A call, not a note' })]);
    show(<ProcessNotesTab docCase={docCase({
      processHandoffBy: 'neha', processHandoffByName: 'Neha Test',
      caseNotes: [{ id: 'd1', content: 'Papers\nchecked', createdBy: 'neha', createdAt: ago(3), clientVisible: true }, { id: 'd2', content: 'Older', createdBy: 'gone', createdAt: ago(5), clientVisible: false }],
    })} />);
    await screen.findByText('From Process');
    const rows = screen.getAllByRole('listitem').map(r => r.textContent);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toContain('Asha Test');
    expect(rows[1]).toMatch(/Neha TestDocumentation.*Client can see this/);
    expect(rows[1]).toContain('Papers\nchecked');
    expect(rows[2]).toContain('Documentation team');
    expect(rows[2]).not.toContain('Client can see this');
  });

  it('Ctrl+Enter saves once however often it is pressed, then empties the box', async () => {
    let finish!: (v: never) => void;
    create.mockReturnValue(new Promise(r => { finish = r; }) as never);
    show(<ProcessNotesTab docCase={docCase()} />);
    await screen.findByText('No notes yet');
    fireEvent.change(box(), { target: { value: '  Line 1\nLine 2 ' } });
    for (let i = 0; i < 3; i++) fireEvent.keyDown(box(), { key: 'Enter', ctrlKey: true });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith('c1', { type: 'NOTE', subject: 'Line 1\nLine 2' });
    await act(async () => finish({ id: 'new' } as never));
    await waitFor(() => expect(box().value).toBe(''));
    expect(sessionStorage).toHaveLength(0);
  });

  it('a failed save keeps the text, says so, and can be tried again', async () => {
    create.mockRejectedValueOnce(new Error('offline'));
    show(<ProcessNotesTab docCase={docCase()} />);
    fireEvent.change(box(), { target: { value: 'Keep me' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));
    expect(await screen.findByText(/did not go through. Your note is still here/)).toBeInTheDocument();
    expect(box().value).toBe('Keep me');
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));
    await waitFor(() => expect(box().value).toBe(''));
  });

  it('closing with unsaved text says so and gives it back, only on the same lead; it can be discarded', async () => {
    const first = show(<ProcessNotesTab docCase={docCase()} />);
    fireEvent.change(box(), { target: { value: 'Half a note' } });
    first.unmount();
    expect(toast.info).toHaveBeenCalledWith(expect.stringContaining('note is not saved yet'));
    const other = show(<ProcessNotesTab docCase={docCase({ id: 'c2' })} />);
    expect(box().value).toBe('');
    other.unmount();
    show(<ProcessNotesTab docCase={docCase()} />);
    expect(box().value).toBe('Half a note');
    fireEvent.click(screen.getByRole('button', { name: 'Discard it' }));
    expect(box().value).toBe('');
  });

  it('a save that fails after the panel was closed is announced, and the text is still there', async () => {
    let fail!: (e: Error) => void;
    create.mockReturnValue(new Promise((_, r) => { fail = r; }) as never);
    const view = show(<ProcessNotesTab docCase={docCase()} />);
    fireEvent.change(box(), { target: { value: 'On its way' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));
    view.unmount();
    await act(async () => fail(new Error('offline')));
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('was not saved'));
    show(<ProcessNotesTab docCase={docCase()} />);
    expect(box().value).toBe('On its way');
  });

  it('reopened during a slow save, the panel does not offer the same text again', async () => {
    let finish!: (v: never) => void;
    create.mockReturnValue(new Promise(r => { finish = r; }) as never);
    const view = show(<ProcessNotesTab docCase={docCase()} />);
    fireEvent.change(box(), { target: { value: 'Only once' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));
    view.unmount();
    show(<ProcessNotesTab docCase={docCase()} />);
    expect(box().value).toBe('');
    await act(async () => finish({ id: 'new' } as never));
    expect(create).toHaveBeenCalledTimes(1);
    expect(sessionStorage).toHaveLength(0);
  });

  it('a refusal says why, and keeps the text', async () => {
    create.mockRejectedValueOnce({ response: { status: 403, data: { message: 'You do not have access.' } } });
    show(<ProcessNotesTab docCase={docCase()} />);
    fireEvent.change(box(), { target: { value: 'Keep me' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));
    expect(await screen.findByText(/You do not have access. Your note is still here/)).toBeInTheDocument();
    expect(box().value).toBe('Keep me');
  });

  it('shows text as text, and folds a long note', async () => {
    list.mockResolvedValue([activity({ type: 'NOTE', subject: `<img src=x onerror=alert(1)>${'x'.repeat(5000)}` })]);
    show(<ProcessNotesTab docCase={docCase()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Show more' }));
    expect(screen.getByRole('button', { name: 'Show less' })).toHaveAttribute('aria-expanded', 'true');
    expect(document.querySelector('img')).toBeNull();
  });

  it('without the right to write there is no box; without access or connection it says which', async () => {
    canWrite = false;
    list.mockRejectedValueOnce({ response: { status: 403 } });
    const view = show(<ProcessNotesTab docCase={docCase()} />);
    expect(screen.queryByLabelText('New note')).toBeNull();
    expect(await screen.findByText('You can’t see these notes')).toBeInTheDocument();
    view.unmount();
    list.mockRejectedValueOnce(new Error('offline'));
    show(<ProcessNotesTab docCase={docCase()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No notes yet')).toBeInTheDocument();
  });
});

describe('Activities', () => {
  it('open work first, late in words; then a sentence for each entry, newest day first', async () => {
    list.mockResolvedValue([
      activity({ id: 'p2', state: 'PENDING', subject: 'Later', scheduledAt: ago(-4), completedAt: null }),
      activity({ id: 'p1', state: 'PENDING', subject: 'Late one', scheduledAt: ago(2), completedAt: null }),
      activity({ id: 'h1', subject: 'Old call', completedAt: ago(6) }),
      activity({ id: 'h2', type: 'MEETING', subject: 'Site visit', scheduledAt: ago(2, 15), completedAt: ago(1), metadata: { completionNote: 'Two photos missing' } }),
      activity({ id: 'h3', subject: 'Dropped', state: 'CANCELLED', scheduledAt: ago(9), completedAt: null, createdAt: ago(10) }),
    ]);
    show(<ProcessActivitiesTab caseId="c1" />);
    await screen.findByText('Late one');
    const rows = screen.getAllByRole('listitem').map(r => r.textContent!);
    expect(rows[0]).toMatch(/^Asha Test planned a call for .*Late one2 days lateMark Done$/);
    expect(rows[1]).toContain('Due in 4 days');
    expect(rows[2]).toMatch(/^Meeting done. Asha Test had planned it for .*Result: Two photos missing/);
    expect(rows[3]).toContain('Asha Test logged a call');
    expect(rows[4]).toContain('Call cancelled.');
    expect(screen.getByText('Yesterday')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/FOLLOW_UP|COMPLETED|PENDING/);
  });

  it('200 entries come in parts of 30, and the end of the list says it may not be all', async () => {
    list.mockResolvedValue(Array.from({ length: 200 }, (_, i) => activity({ id: `a${i}`, subject: `Entry ${i}`, completedAt: ago(i) })));
    show(<ProcessActivitiesTab caseId="c1" />);
    await screen.findByText('Entry 0');
    expect(screen.getAllByRole('listitem')).toHaveLength(30);
    for (let i = 0; i < 6; i++) fireEvent.click(screen.getByRole('button', { name: /^Show \d+ older/ }));
    expect(screen.getAllByRole('listitem')).toHaveLength(200);
    expect(screen.getByText(/200 activities at most/)).toBeInTheDocument();
  });

  it('a long text that is cut can be opened', async () => {
    const tall = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(90);
    list.mockResolvedValue([activity({ subject: 'long '.repeat(80) })]);
    show(<ProcessActivitiesTab caseId="c1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Show more' }));
    expect(document.querySelector('.lh-two')).toBeNull();
    expect(screen.getByRole('button', { name: 'Show less' })).toBeInTheDocument();
    tall.mockRestore();
  });

  it('a plan has a day and no time; one saved with a time keeps it', async () => {
    list.mockResolvedValue([
      activity({ id: 'p1', state: 'PENDING', subject: 'Day only', scheduledAt: '2099-03-04T00:00:00.000Z', completedAt: null }),
      activity({ id: 'p2', state: 'PENDING', subject: 'With a time', scheduledAt: '2099-03-05T05:00:00.000Z', completedAt: null }),
    ]);
    show(<ProcessActivitiesTab caseId="c1" />);
    await screen.findByText('Day only');
    const rows = screen.getAllByRole('listitem').map(r => r.textContent!);
    expect(rows[0]).toMatch(/planned a call for 04\/03\/2099Day only/);
    expect(rows[1]).toMatch(/planned a call for 05\/03\/2099, /);
    expect(document.querySelector('input[type="datetime-local"]')).toBeNull();
  });

  it('marks one done by its id', async () => {
    list.mockResolvedValue([activity({ id: 'p1', state: 'PENDING', subject: 'Ring them', scheduledAt: ago(0, 23), completedAt: null })]);
    vi.mocked(processService.completeActivity).mockResolvedValue({} as never);
    show(<ProcessActivitiesTab caseId="c1" />);
    expect(await screen.findByText('Due today')).toBeInTheDocument();
    const press = screen.getByRole('button', { name: 'Mark Done: Ring them' });
    fireEvent.click(press);
    fireEvent.click(press);
    await waitFor(() => expect(processService.completeActivity).toHaveBeenCalledWith('p1', undefined));
    expect(processService.completeActivity).toHaveBeenCalledTimes(1);
  });
});
