/** Process with one line for each component: Cases, My components, Tracking, own filters, and what stands on the whole case. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ProcessQueuePage } from './ProcessQueuePage';
import { ProcessComponents } from '../components/dashboard/ProcessComponents';
import { processService } from '../services/process.service';
import { boardService, type Board, type BoardParams } from '../services/component-board.service';
import { toast } from '../components/notifications/notify';

const MANAGER = ['process:view', 'process:case:view-all', 'process:assign', 'process:accept', 'process:return', 'process:case:complete'];
let granted = MANAGER;
vi.mock('../auth/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' }, permissions: { can: (s: string) => granted.includes(s) } }) }));
vi.mock('../components/notifications/notify', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('../hooks/useCaseFields', () => ({ useCaseEngineSettings: () => ({ data: { caseOperationsEngineEnabled: true } }) }));
vi.mock('../services/process.service', async original => ({ ...await original<object>(), processService: {
  getDashboard: vi.fn(), getReportsSummary: vi.fn(), activityCounts: vi.fn(), listCases: vi.fn(), listMyComponents: vi.fn(), getCase: vi.fn(), getComponent: vi.fn(), listAssignees: vi.fn(), assignComponent: vi.fn(), componentAction: vi.fn(), complete: vi.fn(), accept: vi.fn(), statusChoices: vi.fn(),
} }));
vi.mock('../services/component-board.service', async original => ({ ...await original<object>(), boardService: { board: vi.fn(), tracking: vi.fn(), filterNames: vi.fn(), tryFilter: vi.fn(), saveFilter: vi.fn(), deleteFilter: vi.fn(), orderFilters: vi.fn() } }));
const ps = vi.mocked(processService), bs = vi.mocked(boardService);

const day = (n: number) => new Date(Date.now() + 330 * 60_000 + n * 86_400_000).toISOString().slice(0, 10);
const CASE = '7c1d2e3f-1111-4222-8333-444455556666', SEL = '0b6f6c2e-1111-4222-8333-444455556666';
const at = (over: object = {}) => ({ id: CASE, caseNumber: 'HPX-1', company: 'The Mafia Steel', contact: 'Bhargav', status: 'TRANSFERRED_TO_PROCESS', state: 'ACCEPTED', ...over });
const part = (name: string, group: number, over: object = {}, c: object = {}) => ({
  group, case: at(c), selectionId: `s-${name}`, componentId: `c-${name}`, componentName: name, policyName: 'MSME Policy', processStatus: 'IN_PROGRESS', assignee: { id: 'u2', name: 'Ravi Kumar' }, papers: { received: 1, blocked: 0, total: 2 },
  deadline: { proposedDate: day(-4), actualDate: day(3), version: 1 }, status: { name: 'Query Raised', stage: 'APPLICATION' }, usualNext: 'Query Replied', canChangeStatus: true, ...over,
});
const ROWS = [
  part('Interest', 0), part('EDE', 1, { deadline: { proposedDate: day(5), actualDate: day(12), version: 1 }, assignee: { id: 'u3', name: 'Priya Nair' }, papers: { received: 2, blocked: 1, total: 3 } }),
  part('PCC', 2, { assignee: null, deadline: null, status: null, processStatus: 'NOT_STARTED' }), part('Duty', 3, { deadline: null }),
  part('Waiting', 4, { status: null, usualNext: undefined, canChangeStatus: undefined }, { status: 'PENDING_PROCESS_REVIEW', state: 'PENDING_REVIEW', company: 'Example Packaging' }),
  { group: 4, case: at({ id: 'c0', company: 'Demo Foods' }), owner: { id: 'u9', name: 'Meera Iyer' } }, part('Old', 6, { processStatus: 'COMPLETED', result: { on: day(-1), proposedDate: day(-3), actualDate: day(1), daysLate: 2 }, canChangeStatus: undefined }),
];
const COUNTS = { n: 6, notOver: 5, waiting: 1, open: 4, late: 1, today: 0, week: 1, undated: 1, nobody: 1, blocked: 1, done: 1, recent: 1 };
const FILTERS = [{ id: 'f1', name: 'Harmit', words: ['interest', 'pcc'], picks: [], count: 2 }, { id: 'f2', name: 'Duty', words: [], picks: [], count: 1 }];
const board = (over: object = {}) => ({ rows: ROWS, total: ROWS.length, components: 6, cases: 3, groups: { 0: 1, 1: 1, 2: 1, 3: 1, 4: 2, 6: 1 }, page: 1, pageSize: 50, counts: COUNTS, filters: FILTERS, ...over }) as unknown as Board;

const Url = () => <i data-testid="url">{useLocation().pathname + useLocation().search}</i>;
const Back = () => { const go = useNavigate(); return <a onClick={() => go(-1)}>go back</a>; };
const open = (url = '/process', page = <ProcessQueuePage />) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[url]}>{page}<Url /></MemoryRouter></QueryClientProvider>);
const lines = () => screen.getAllByTestId('board-row'), line = (name: string) => lines().find(l => l.textContent!.includes(name))!;
const asked = () => bs.board.mock.lastCall![0] as BoardParams;
const press = (name: string | RegExp, i = 0) => fireEvent.click(screen.getAllByRole('button', { name })[i]);
beforeEach(() => {
  vi.clearAllMocks(); localStorage.clear(); granted = MANAGER;
  bs.board.mockImplementation(async () => board()); bs.filterNames.mockResolvedValue([{ id: 'c1', name: 'Interest', policyName: 'MSME Policy' }, { id: 'c2', name: 'Capital Subsidy', policyName: 'Textile Policy' }]);
  bs.tryFilter.mockResolvedValue({ components: 2, cases: 1, names: ['Interest', 'PCC'] });
  ps.getDashboard.mockResolvedValue({ incoming: 1, processing: 2, completed: 0, returned: 0, overdue: 3 }); ps.activityCounts.mockResolvedValue({ overdue: 0, dueToday: 0, upcoming: false, mine: 0, mineOverdue: false } as never);
  ps.getReportsSummary.mockResolvedValue({ timeInProcess: { medianDays: 3, sampleCount: 2 }, completedInWindow: 1, blockedCases: 1, blockedRequirements: 1 } as never);
});
afterEach(cleanup);

describe('Cases', () => {
  it('each component has a line of its own, with its own person, status, dates and time; a case without components stays', async () => {
    open(); await screen.findByText('Interest');
    expect(lines()).toHaveLength(7);
    for (const t of ['The Mafia Steel', 'Ravi Kumar', 'Query Raised', '4 days late', 'Proposed', 'Actual']) expect(line('Interest').textContent).toContain(t);
    for (const t of ['Bhargav', 'HPX-1', 'MSME Policy', 'Papers']) expect(document.querySelector('.ct-box')!.textContent).not.toContain(t); // in the component, one press away
    expect(line('EDE').textContent).toContain('Priya Nair'); expect(line('EDE').textContent).toContain('1 paper blocked'); expect(line('EDE').textContent).toContain('5 days left');
    expect(line('PCC').textContent).toBe('PCCThe Mafia SteelAssign'); // said once: no "Nobody", "Assign somebody first" or "Not set" beside it
    expect(line('Waiting').textContent).toContain('Case not accepted yet'); expect(line('Old').textContent).toContain('Completed, 2 days late');
    expect(line('Demo Foods').textContent).toContain('No components on this case'); expect(line('Demo Foods').textContent).toContain('Case owner: Meera Iyer');
    expect(screen.getAllByRole('heading', { level: 2 }).map(h => h.textContent)).toEqual(['Overdue1', 'Due in 7 days1', 'Nobody assigned1', 'Needs dates1', 'Waiting for the case2', 'Completed1']);
    expect(screen.getByText(/in/, { selector: '.ct-found span' }).textContent).toBe('6 components in 3 cases');
    await waitFor(() => expect(screen.getByTestId('department-summary').textContent).toBe('3 cases · 1 incoming · 6 components · 1 overdue · 0 tasks overdue · 0 due today'));
    expect(ps.listCases).not.toHaveBeenCalled();
  });
  it('a line offers one step for its own component, and nothing that ends the whole case', async () => {
    open(); await screen.findByText('Interest');
    const step = (n: string) => within(line(n)).getAllByRole('button').map(b => b.getAttribute('aria-label')).filter(Boolean);
    expect(step('Interest')).toEqual(['Reassign Interest, The Mafia Steel, now with Ravi Kumar', 'Change status: Interest, The Mafia Steel, now Query Raised']);
    expect(step('PCC')).toEqual(['Assign: PCC, The Mafia Steel']);
    expect(step('Duty')[1]).toBe('Set dates: Duty, The Mafia Steel');
    expect(step('Waiting')).toEqual(['Open case: Waiting, Example Packaging']); expect(step('Old')).toEqual([]);
    expect(screen.queryByRole('button', { name: /complete/i, hidden: false })?.textContent ?? '').not.toMatch(/^Complete$/);
  });
  it('a case with nothing left to do, but not completed, says so; work of somebody who left is given to another', async () => {
    bs.board.mockResolvedValue(board({ groups: { 2: 1, 6: 1, 7: 1 }, rows: [part('Left', 2, { deadline: null, assignee: { id: 'u5', name: 'Gone Person', left: true } }), part('Ready', 7, { processStatus: 'COMPLETED', canChangeStatus: undefined }), part('Shut', 6, { processStatus: 'COMPLETED', canChangeStatus: undefined }, { state: 'COMPLETED' })] }));
    open(); await screen.findByText('Ready'); expect(screen.getByRole('heading', { name: /^All components done, case still open/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open case: Ready, The Mafia Steel' })).toBeTruthy(); expect(line('Shut').textContent).toContain('Completed');
    expect(line('Left').textContent).toContain('Gone Person has left'); expect(screen.getByRole('button', { name: 'Reassign: Left, The Mafia Steel' })).toBeTruthy();
  });
  it('the policy stands only where a case has two components of one name; a claim says which cycle', async () => {
    bs.board.mockResolvedValue(board({ rows: [part('Test 1', 0, { selectionId: 'a', policyName: 'First Policy', status: { name: 'DIC/IC IN PROCESS', stage: 'CLAIM' }, claimCycle: 2 }), part('Test 1', 2, { selectionId: 'b', policyName: 'Second Policy', assignee: null, deadline: null, status: null }), part('Test 1', 5, { selectionId: 'c' }, { id: 'other', company: 'Other Co' }), part('Fresh', 5, { status: null })] }));
    open(); await screen.findByText('Fresh'); const [a, b, c, d] = lines().map(l => l.textContent!);
    expect(a).toContain('First Policy'); expect(a).toContain('Claim, cycle 2'); expect(b).toContain('Second Policy'); expect(c).not.toContain('MSME Policy'); expect(c).not.toContain('Claim');
    expect(d).toContain('Choose status'); expect(d).not.toContain('Not set'); expect(screen.getByRole('button', { name: 'Choose status: Fresh, The Mafia Steel' })).toBeTruthy();
  });
  it('a filter deleted in another window lets go of the list', async () => {
    let left = FILTERS; bs.board.mockImplementation(async p => (p.filterId && !left.length ? board({ rows: [], total: 0, components: 0, cases: 0, filters: left }) : board({ filters: left })));
    open(); await screen.findByText('Interest'); press(/^Harmit/); await waitFor(() => expect(asked().filterId).toBe('f1')); left = [];
    fireEvent.change(screen.getByLabelText('Sort'), { target: { value: 'company' } }); await waitFor(() => expect(asked()).toMatchObject({ sort: 'company' })); await waitFor(() => expect(asked().filterId).toBeUndefined()); await screen.findByText('Interest');
  });
  it('without the right to assign, no line offers it', async () => {
    granted = ['process:view', 'process:case:view-all'];
    open(); await screen.findByText('Interest');
    expect(screen.queryByRole('button', { name: /^(Re)?[Aa]ssign|^Set dates/ })).toBeNull();
    expect(screen.getByRole('button', { name: /^Waiting for dates/ })).toBeTruthy();
  });
  it('reassigning from a line sends that component only', async () => {
    ps.listAssignees.mockResolvedValue([{ id: 'u3', firstName: 'Priya', lastName: 'Nair', email: 'p@x.y' }]); ps.assignComponent.mockResolvedValue({} as never);
    open(); await screen.findByText('Interest');
    press(/^Reassign Interest/); fireEvent.click(await screen.findByRole('button', { name: 'Next', hidden: false }));
    fireEvent.click(await screen.findByText('Priya Nair', { selector: '[role=dialog] *' }));
    const go = screen.getAllByRole('button', { name: 'Reassign' }).at(-1)!; fireEvent.click(go);
    await waitFor(() => expect(ps.assignComponent).toHaveBeenCalledTimes(1)); expect(ps.assignComponent.mock.lastCall!.slice(0, 2)).toEqual(['s-Interest', 'u3']);
    await waitFor(() => expect(bs.board).toHaveBeenCalledTimes(2));
  });
  it('pills, search, order and pages all ask the server, and a new question starts at page 1', async () => {
    bs.board.mockImplementation(async p => board({ total: 120, page: p.page }));
    open(); await screen.findByText('Interest');
    press('Next'); await waitFor(() => expect(asked()).toMatchObject({ page: 2 })); await screen.findByText(/Rows 51 to 57 of 120/);
    press(/^Overdue/, 1); await waitFor(() => expect(asked()).toMatchObject({ state: 'late', page: 1 }));
    press(/^Processing/); press(/^Harmit/); await waitFor(() => expect(asked()).toMatchObject({ bucket: 'processing', state: 'late', filterId: 'f1' }));
    fireEvent.change(screen.getByLabelText('Sort'), { target: { value: 'company' } }); await waitFor(() => expect(asked()).toMatchObject({ sort: 'company' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'mafia' } }); await waitFor(() => expect(asked()).toMatchObject({ search: 'mafia' }), { timeout: 2000 });
    await screen.findByText(/for Processing cases \+ Overdue \+ “Harmit” \+ search “mafia”/);
    press('Clear'); await waitFor(() => expect(asked()).toEqual({ sort: 'company', page: 1, pageSize: 50 }));
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('');
  });
  it('a page that is gone: the server answers with the last one, and the page follows it', async () => {
    bs.board.mockImplementation(async p => board({ total: 100, page: Math.min(p.page!, 2) }));
    open(); await screen.findByText('Interest'); press('Next'); await screen.findByText(/Rows 51 to 57 of 100/);
    press('Previous'); await waitFor(() => expect(screen.getByText(/Rows 1 to 7/)).toBeTruthy());
  });
  it('nothing found, nothing there and not loaded are three different things', async () => {
    bs.board.mockImplementation(async p => (p.state ? board({ rows: [], total: 0, components: 0, cases: 0 }) : board()));
    open('/process?status=late-components'); await screen.findByText('No component matches');
    expect(screen.getByText('Nothing fits Overdue now.')).toBeTruthy(); press('Clear and show all'); await screen.findByText('Interest'); cleanup();
    bs.board.mockResolvedValue(board({ rows: [], total: 0, components: 0, cases: 0, counts: { ...COUNTS, n: 0 }, filters: [] })); open(); await screen.findByText('No components yet'); cleanup();
    bs.board.mockRejectedValue(new Error('x')); open(); expect((await screen.findByRole('alert')).textContent).toContain('These components didn’t load');
    bs.board.mockResolvedValue(board()); press('Try again'); await screen.findByText('Interest');
  });
  it.each([['incoming', { bucket: 'incoming' }], ['overdue', { bucket: 'overdue' }], ['late-components', { state: 'late' }], ['needs-dates', { state: 'undated' }], ['toString', {}]])('the link ?status=%s opens its list', async (status, want) => {
    open(`/process?status=${status}`); await screen.findByText('Interest');
    expect({ bucket: asked().bucket, state: asked().state }).toEqual({ bucket: undefined, state: undefined, ...want });
  });
});

describe('the keyboard keeps its place', () => {
  const frame = () => new Promise(r => requestAnimationFrame(() => r(0)));
  it('closing the Assign window goes back to the button that opened it', async () => {
    open(); await screen.findByText('Interest'); const button = screen.getByRole('button', { name: 'Assign: PCC, The Mafia Steel' }); button.focus(); fireEvent.click(button);
    await screen.findByRole('dialog', { name: 'PCC' }); await frame(); expect(document.activeElement).toBe(screen.getByLabelText('Actual Date'));
    fireEvent.keyDown(document, { key: 'Escape' }); expect(screen.queryByRole('dialog')).toBeNull(); expect(document.activeElement).toBe(button);
  });
  it.each([['stays on its line, on the name of the person', 'Reassign PCC, The Mafia Steel, now with Ravi Kumar'], ['goes to the top of the list when the line has left the page', undefined]])('after assigning, it %s', async (_, name) => {
    ps.listAssignees.mockResolvedValue([{ id: 'u3', firstName: 'Priya', lastName: 'Nair', email: 'p@x.y' }]); ps.assignComponent.mockResolvedValue({} as never);
    open(); await screen.findByText('Interest'); const button = screen.getByRole('button', { name: 'Assign: PCC, The Mafia Steel' }); button.focus(); fireEvent.click(button); await screen.findByRole('dialog', { name: 'PCC' });
    fireEvent.change(screen.getByLabelText('Actual Date'), { target: { value: day(9) } }); fireEvent.change(screen.getByLabelText('Proposed Date'), { target: { value: day(5) } }); press('Next');
    fireEvent.click(await screen.findByText('Priya Nair', { selector: '[role=dialog] *' }));
    bs.board.mockResolvedValue(board({ rows: ROWS.flatMap(r => ('componentName' in r && r.componentName === 'PCC' ? name ? [part('PCC', 5)] : [] : [r])) })); fireEvent.click(screen.getAllByRole('button', { name: 'Assign' }).at(-1)!);
    await waitFor(() => expect(document.activeElement).toBe(name ? screen.getByRole('button', { name }) : screen.getByRole('region', { name: 'Components' })));
  });
  it('another page starts at the top of the list', async () => {
    bs.board.mockImplementation(async p => board({ total: 120, page: p.page })); open(); await screen.findByText('Interest');
    const next = screen.getByRole('button', { name: 'Next' }); next.focus(); fireEvent.click(next); await screen.findByText(/Rows 51 to 57 of 120/);
    expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Components' }));
  });
});

describe('the whole case, in its window', () => {
  const docCase = (over: object = {}) => ({ id: CASE, caseNumber: 'HPX-1', status: 'TRANSFERRED_TO_PROCESS', processHandoffState: 'ACCEPTED', lead: { id: 'l', firstName: 'Bhargav', lastName: '', company: 'The Mafia Steel' }, assignedUser: { id: 'u9', firstName: 'Meera', lastName: 'Iyer' }, documents: [],
    policyAssignments: [{ id: 'a', caseTypeId: 't', isPrimary: true, caseType: { id: 't', name: 'MSME' }, components: ['IN_PROGRESS', 'COMPLETED', 'NOT_STARTED'].map((processStatus, i) => ({ selectionId: `x${i}`, componentId: `k${i}`, displayOrder: i, component: { id: `k${i}`, name: `Part ${i}`, isMandatory: true }, assignee: null, processStatus })) }], ...over });
  const openCase = async () => { open(); await screen.findByText('Interest'); fireEvent.click(within(line('Interest')).getByRole('button', { name: 'The Mafia Steel' })); };
  it('says that Complete is for all its components, how many are open, and asks first', async () => {
    ps.getCase.mockResolvedValue(docCase() as never); ps.complete.mockResolvedValue({} as never);
    await openCase();
    await screen.findByText('The whole case: 3 components, 2 still open.'); expect(screen.getByText('Meera Iyer', { selector: 'b' })).toBeTruthy();
    press('Complete whole case'); const ask = await screen.findByRole('dialog', { name: 'Complete the whole case?' });
    expect(ask.textContent).toContain('2 components still open. Nobody can work on them after this.'); expect(ps.complete).not.toHaveBeenCalled();
    fireEvent.click(within(ask).getByRole('button', { name: 'Complete whole case' })); await waitFor(() => expect(ps.complete).toHaveBeenCalledWith(CASE));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Complete the whole case?' })).toBeNull()); expect(toast.success).toHaveBeenCalledWith('Case marked complete');
  });
  it('a case that waits is accepted or returned here, by who may', async () => {
    ps.getCase.mockResolvedValue(docCase({ status: 'PENDING_PROCESS_REVIEW', processHandoffState: 'PENDING_REVIEW' }) as never); ps.accept.mockResolvedValue({} as never);
    await openCase(); fireEvent.click(await screen.findByRole('button', { name: 'Accept case' })); await waitFor(() => expect(ps.accept).toHaveBeenCalledWith(CASE));
    press('Return case'); expect(await screen.findByRole('dialog', { name: 'Return to Documentation' })).toBeTruthy(); cleanup();
    granted = ['process:view', 'process:case:view-all']; await openCase(); await screen.findByText('This case waits for Process.');
    expect(screen.queryByRole('button', { name: /Accept case|Return case/ })).toBeNull();
  });
});

describe('My components, for staff', () => {
  beforeEach(() => { granted = ['process:view']; bs.board.mockImplementation(async () => board({ rows: ROWS.filter(r => r.group < 4), total: 4, components: 4, cases: 1 })); });
  it('asks for the own ones only, waits for dates instead of offering them, and shows the usual next step', async () => {
    open(); await screen.findByText('Interest');
    expect(asked()).toMatchObject({ mine: 1 }); expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.getAllByRole('heading', { level: 2 }).map(h => h.textContent)).toContain('Waiting for dates1');
    expect(line('Interest').textContent).toContain('Usual next: Query Replied'); expect(line('Interest').textContent).not.toContain('Ravi Kumar');
    expect(screen.queryByRole('button', { name: /^Set dates|^Assign/ })).toBeNull();
    for (const p of ['All open5', 'Overdue1', 'Due today0', 'Due in 7 days1', 'Waiting for dates1', 'Blocked1', 'Completed1']) expect(screen.getAllByRole('button').map(b => b.textContent)).toContain(p);
    expect(screen.getByTestId('department-summary').textContent).toBe('5 open components · 1 overdue');
    for (const f of [ps.getDashboard, ps.getReportsSummary, ps.activityCounts, ps.listMyComponents, bs.tracking]) expect(f).not.toHaveBeenCalled();
  });
  it.each([['BLOCKED', 'blocked'], ['NOT_STARTED', 'not-started'], ['IN_PROGRESS', 'in-progress'], ['COMPLETED', 'done'], ['incoming', undefined]])('the link ?status=%s', async (status, state) => { open(`/process?status=${status}`); await screen.findByText('Interest'); expect(asked().state).toBe(state); });
  it('a firm without a list of statuses keeps Start work', async () => {
    bs.board.mockResolvedValue(board({ rows: [part('Plain', 0, { status: undefined, usualNext: undefined, canChangeStatus: undefined, processStatus: 'NOT_STARTED' })] })); ps.componentAction.mockResolvedValue({} as never);
    open(); fireEvent.click(await screen.findByRole('button', { name: 'Start work: Plain, The Mafia Steel' })); await waitFor(() => expect(ps.componentAction).toHaveBeenCalledWith('s-Plain', 'start'));
  });
  it('?caseId= narrows to that case; the chip shows all again; unknown, empty and unusable ids look the same', async () => {
    open(`/process?caseId=${CASE}`); await screen.findByText('Interest'); expect(asked()).toMatchObject({ mine: 1, caseId: CASE });
    press('Show all cases (now: HPX-1)'); await waitFor(() => expect(asked().caseId).toBeUndefined()); expect(screen.getByTestId('url').textContent).toBe('/process'); cleanup();
    bs.board.mockResolvedValue(board({ rows: [], total: 0, counts: { ...COUNTS, n: 0 } })); open(`/process?caseId=${CASE}`); await screen.findByText('This item is unavailable'); cleanup();
    bs.board.mockClear(); open('/process?caseId=nonsense'); await screen.findByText('This item is unavailable'); expect(bs.board).not.toHaveBeenCalled(); expect(document.querySelector('.dept-page')!.textContent).not.toMatch(/nonsense|Loading/);
  });
  it('a line opens its component', async () => {
    bs.board.mockResolvedValue(board({ rows: [part('Interest', 0, { selectionId: SEL })] })); ps.getComponent.mockRejectedValue(new Error('x'));
    open(); fireEvent.click(await screen.findByRole('button', { name: 'Interest' })); await waitFor(() => expect(ps.getComponent).toHaveBeenCalledWith(SEL)); expect(screen.getByTestId('url').textContent).toBe(`/process?component=${SEL}`);
  });
});

describe('Tracking', () => {
  const T = { total: COUNTS, people: [{ key: null, name: '', ...COUNTS, open: 1, late: 0 }, { key: 'u2', name: 'Ravi Kumar', ...COUNTS, open: 3 }], components: [{ key: 'c-Interest', name: 'Interest', note: 'MSME Policy', ...COUNTS }] };
  it('every number opens its components, and back', async () => {
    bs.tracking.mockResolvedValue(T as never); open('/process?view=tracking');
    fireEvent.click(await screen.findByRole('button', { name: 'Ravi Kumar, Overdue: 1. Show them' })); await waitFor(() => expect(asked()).toMatchObject({ state: 'late', person: 'u2' }));
    await screen.findByText(/for Overdue \+ Ravi Kumar/); press(/Back to tracking/);
    fireEvent.click(await screen.findByRole('button', { name: 'Nobody assigned, Open: 1. Show them' })); await waitFor(() => expect(asked()).toMatchObject({ state: 'open', person: 'none' }));
    press(/Back to tracking/); await screen.findByText('Employee'); expect(document.activeElement?.textContent).toBe('By employee'); press('By component');
    press('Interest, MSME Policy, Unassigned: 1. Show them'); await waitFor(() => expect(asked()).toMatchObject({ state: 'nobody', componentId: 'c-Interest' }));
    expect(screen.queryByText('My filters')).toBeNull();
  });
  it('the list behind a number is a place of its own: back returns to the same figures', async () => {
    bs.tracking.mockResolvedValue(T as never); render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={['/process']}><ProcessQueuePage /><Url /><Back /></MemoryRouter></QueryClientProvider>);
    await screen.findByText('Interest'); fireEvent.click(screen.getByRole('tab', { name: 'Tracking' })); fireEvent.click(await screen.findByRole('button', { name: 'By component' }));
    press('Interest, MSME Policy, Overdue: 1. Show them'); await waitFor(() => expect(screen.getByTestId('url').textContent).toBe('/process?view=tracking&state=late')); expect(document.activeElement?.textContent).toMatch(/Back to tracking/);
    fireEvent.click(screen.getByText('go back')); await screen.findByRole('button', { name: 'Interest, MSME Policy, Overdue: 1. Show them' });
    fireEvent.click(screen.getByRole('tab', { name: 'Cases' })); await waitFor(() => expect(screen.getByTestId('url').textContent).toBe('/process'));
  });
  it('a link from the Overview opens the list; a failed one says so', async () => {
    open('/process?view=tracking&state=blocked'); await screen.findByText('Interest'); expect(asked()).toMatchObject({ state: 'blocked' }); cleanup();
    bs.tracking.mockRejectedValue(new Error('x')); open('/process?view=tracking'); expect((await screen.findByRole('alert')).textContent).toContain('These figures didn’t load');
  });
});

describe('own filters', () => {
  const field = (n: string) => screen.getByLabelText(n) as HTMLInputElement;
  it('a new one says what it finds, refuses blank and double names, and is then in use', async () => {
    bs.saveFilter.mockResolvedValue({ id: 'f2', name: 'Site', words: [], picks: [] }); open(); await screen.findByText('Interest'); press('+ New filter'); await screen.findByRole('dialog', { name: 'New filter' });
    const go = screen.getByRole('button', { name: 'Create filter' }) as HTMLButtonElement; expect(go.disabled).toBe(true);
    fireEvent.change(field('Name'), { target: { value: ' hARMIT ' } }); expect(screen.getByRole('alert').textContent).toBe('You already have a filter called “Harmit”.'); expect(go.disabled).toBe(true);
    fireEvent.change(field('Name'), { target: { value: '   ' } }); expect(screen.getByRole('alert').textContent).toBe('Enter a name.'); expect(go.disabled).toBe(true);
    fireEvent.change(field('Name'), { target: { value: 'My  site' } }); fireEvent.change(field('Words to look for'), { target: { value: 'interest, , PCC , pcc' } }); fireEvent.click(await screen.findByLabelText('Capital Subsidy'));
    await screen.findByText('Finds 2 components in 1 case now: Interest, PCC.', undefined, { timeout: 2000 });
    fireEvent.click(go); await waitFor(() => expect(bs.saveFilter).toHaveBeenCalledWith(undefined, { name: 'My site', words: ['interest', 'PCC'], picks: ['c2'] })); await waitFor(() => expect(asked()).toMatchObject({ filterId: 'f2' }));
  });
  it('one that finds nothing says what to do', async () => {
    bs.tryFilter.mockResolvedValue({ components: 0, cases: 0, names: [] }); open(); await screen.findByText('Interest'); press('+ New filter'); await screen.findByRole('dialog');
    fireEvent.change(field('Name'), { target: { value: 'Harmits' } }); await screen.findByText(/^Finds nothing now\. No component or policy on a case contains “Harmits”/, undefined, { timeout: 2000 });
  });
  it('they are renamed, moved and deleted; a refusal is said and the window stays', async () => {
    bs.saveFilter.mockRejectedValue({ isAxiosError: true, response: { status: 409, data: { message: 'You already have one.' } } }); bs.deleteFilter.mockResolvedValue(); bs.orderFilters.mockResolvedValue();
    open(); await screen.findByText('Interest'); press(/^Harmit/); press('Edit filters'); press('Move Harmit down'); await waitFor(() => expect(bs.orderFilters).toHaveBeenCalledWith(['f2', 'f1']));
    press('Edit Harmit'); fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Other' } }); press('Save filter'); await waitFor(() => expect(toast.error).toHaveBeenCalledWith('You already have one.'));
    expect(bs.saveFilter.mock.lastCall![0]).toBe('f1'); expect(screen.getByRole('dialog', { name: 'Edit filter' })).toBeTruthy(); press('Cancel');
    press('Edit filters'); press('Delete Harmit'); press('Delete filter'); await waitFor(() => expect(bs.deleteFilter).toHaveBeenCalledWith('f1')); await waitFor(() => expect(asked().filterId).toBeUndefined());
  });
});

describe('on the Overview', () => {
  const show = (all: boolean) => open('/overview', <ProcessComponents ready all={all} canAssign={all} />);
  it('the counts and the five most urgent lead to Process; staff to their own list', async () => {
    bs.board.mockResolvedValue(board({ rows: ROWS.slice(0, 4) })); show(true); await screen.findByText('Interest'); expect(asked()).toEqual({ state: 'open', pageSize: 5 });
    expect(screen.getAllByRole('link').map(a => [a.textContent, a.getAttribute('href')])).toEqual([['Overdue1', '/process?view=tracking&state=late'], ['Due in 7 days1', '/process?view=tracking&state=week'], ['Needs dates1', '/process?view=tracking&state=undated'], ['Unassigned1', '/process?view=tracking&state=nobody'], ['Blocked1', '/process?view=tracking&state=blocked'], ['Open tracking', '/process?view=tracking']]);
    press(/^Interest/); expect(screen.getByTestId('url').textContent).toBe('/process?component=s-Interest'); cleanup();
    show(false); await screen.findByText('Interest'); expect(screen.getAllByRole('link').map(a => a.getAttribute('href'))).toEqual(['/process?status=late', '/process?status=week', '/process?status=undated', '/process?status=blocked', '/process']);
  });
  it('asks nothing before the sections above have arrived', async () => {
    open('/overview', <ProcessComponents ready={false} all canAssign />); await new Promise(r => setTimeout(r, 30)); expect(bs.board).not.toHaveBeenCalled();
  });
  it('empty, failed, and a firm without components', async () => {
    bs.board.mockResolvedValue(board({ rows: [], total: 0 })); show(true); await screen.findByText('No open components'); cleanup();
    bs.board.mockRejectedValue(new Error('x')); show(true); await screen.findByRole('alert'); cleanup();
    bs.board.mockResolvedValue({ oldLists: true }); show(true); await waitFor(() => expect(screen.queryByRole('region')).toBeNull());
  });
});
