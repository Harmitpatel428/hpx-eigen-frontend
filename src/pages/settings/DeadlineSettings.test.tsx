import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DeadlineSettings } from './DeadlineSettings';
import { sentence } from './logWords';
import { api } from '../../services/api';
import { toast } from '../../components/notifications/notify';

vi.mock('../../components/notifications/notify', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('../../services/api', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
const { get, post, put, delete: del } = vi.mocked(api);

const person = (id: string, name: string, holds = 0, able = true) => ({ id, name, able, holds });
const settings = (over: object = {}) => ({
  since: '2027-01-04', today: '2027-01-18', open: 9,
  people: { keeperId: person('m', 'Meera Shah', 4), deputyId: person('s', 'Sunita Rao'), administratorId: person('a', 'Anand Joshi', 1) },
  candidates: [{ id: 'a', name: 'Anand Joshi' }, { id: 'k', name: 'Kiran Patel' }, { id: 'm', name: 'Meera Shah' }, { id: 's', name: 'Sunita Rao' }],
  staff: [{ id: 'p', name: 'Priya Nair' }, { id: 'm', name: 'Meera Shah' }], workingWeekdays: [1, 2, 3, 4, 5], safety: { suggested: 5, minimum: 3 },
  holidays: [{ id: 'h1', date: '2027-01-14', name: 'Uttarayan' }, { id: 'h2', date: '2027-01-26', name: 'Republic Day' }, { id: 'h3', date: '2028-01-26', name: 'Republic Day' }],
  years: [{ year: 2027, confirmedBy: 'Meera Shah', confirmedAt: '2027-01-04T04:00:00.000Z' }, { year: 2028, confirmedBy: null, confirmedAt: null }],
  leave: [{ id: 'l1', userId: 'p', name: 'Priya Nair', from: '2027-01-15', to: '2027-01-20' }, { id: 'l2', userId: 'm', name: 'Meera Shah', from: '2027-02-01', to: '2027-02-03' }], ...over,
});
const answer = (data: object) => ({ data: { success: true, data } }) as never;
const refused = (message: string) => Object.assign(new Error('x'), { isAxiosError: true, response: { status: 422, data: { message } } });
const mount = async (over: object = {}) => {
  get.mockResolvedValue(answer(settings(over)));
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><DeadlineSettings /></QueryClientProvider>);
  await screen.findByRole('heading', { name: 'Deadlines' });
  await screen.findByText(/are being watched/);
};
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
const press = (name: string | RegExp) => fireEvent.click(button(name));
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const box = () => within(screen.getByRole('dialog'));

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe('switching on', () => {
  const off = { since: null, open: 0 };
  it('off: says so, and asks once more before anything is sent', async () => {
    get.mockResolvedValue(answer(settings(off)));
    post.mockResolvedValue(answer({ ...settings(), moved: 0 }));
    const client = new QueryClient();
    client.setQueryData(['crm-settings'], { deadlinesOn: false }); // kept for the whole visit otherwise
    render(<QueryClientProvider client={client}><DeadlineSettings /></QueryClientProvider>);
    expect(await screen.findByText('Deadlines are off for your firm')).toBeInTheDocument();
    expect(screen.queryByText(/being watched/)).toBeNull();
    press('Switch on deadlines');
    expect(box().getByText('This cannot be switched off.')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(box().getByRole('button', { name: 'Switch on' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/v1/settings/deadlines/on'));
    expect(await screen.findByText(/On since 04\/01\/2027/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Switch on deadlines' })).toBeNull();
    expect(toast.success).toHaveBeenCalledWith('Deadlines are on.');
    expect(client.getQueryState(['crm-settings'])?.isInvalidated).toBe(true);
  });
  it('cannot be pressed until all three are named', async () => {
    get.mockResolvedValue(answer(settings({ ...off, people: { keeperId: null, deputyId: null, administratorId: null } })));
    render(<QueryClientProvider client={new QueryClient()}><DeadlineSettings /></QueryClientProvider>);
    expect(await screen.findByText(/Name the Keeper, the Deputy and the Administrator first/)).toBeInTheDocument();
    expect(button('Switch on deadlines').disabled).toBe(true);
  });
  it('the activity log has words for it', () => expect(sentence({ eventType: 'DEADLINES_SWITCHED_ON' } as never)).toContain('switched deadlines on'));
});

describe('the three people', () => {
  it('the window also lists who cannot be chosen, and what each one lacks', async () => {
    await mount({ others: [{ id: 'r', name: 'Ravi Kumar', lacks: ['see every Documentation case', 'complete a case'] }] });
    press('Change the Keeper');
    expect(box().getByText('Cannot be chosen yet')).toBeInTheDocument();
    expect(box().getByText('Ravi Kumar').parentElement).toHaveTextContent('Cannot see every Documentation case or complete a case.');
    expect(box().queryByRole('button', { name: /Ravi Kumar/ })).toBeNull();
  });

  it('a place is moved away from an empty one: the old place is sent as empty, and said so', async () => {
    put.mockResolvedValue(answer({ ...settings(), moved: 0 }));
    get.mockResolvedValue(answer(settings({ since: null, open: 0, people: { keeperId: person('m', 'Meera Shah'), deputyId: null, administratorId: null } })));
    render(<QueryClientProvider client={new QueryClient()}><DeadlineSettings /></QueryClientProvider>);
    await screen.findByText('Deadlines are off for your firm');
    press('Change the Deputy');
    fireEvent.click(box().getByRole('button', { name: /Meera Shah/ }));
    expect(box().getByText('The Keeper place becomes empty.')).toBeInTheDocument();
    fireEvent.click(box().getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(put).toHaveBeenCalledWith('/api/v1/settings/deadlines/people', { keeperId: null, deputyId: 'm', administratorId: undefined }));
  });

  it('says who they are, what they hold, and when one is away or can no longer do it', async () => {
    await mount({ leave: [{ id: 'l', userId: 'm', name: 'Meera Shah', from: '2027-01-18', to: '2027-01-20' }], people: { ...settings().people, deputyId: person('s', 'Sunita Rao', 0, false) } });
    expect(screen.getByText('On since 04/01/2027. 9 open components are being watched. Every change here is kept in the Activity log.')).toBeInTheDocument();
    expect(screen.getByText('Keeper: Meera Shah').parentElement).toHaveTextContent('On leave until 20/01/2027; the next person stands in.');
    expect(screen.getByText('Deputy: Sunita Rao').parentElement).toHaveTextContent('Cannot see every case any more. Name another person.');
    expect(screen.getByText('Administrator: Anand Joshi').parentElement).toHaveTextContent('Holds 1 component now.');
  });
  it('one is replaced; only people who see every case are offered; how many components moved is said', async () => {
    await mount();
    press('Change the Keeper');
    expect(box().getAllByRole('button', { pressed: false }).map(b => b.textContent)).toEqual(['Anand JoshiAdministrator now', 'Kiran Patel', 'Meera ShahNow', 'Sunita RaoDeputy now']);
    expect(box().getByRole('button', { name: /Meera Shah/ })).toBeDisabled();
    fireEvent.click(box().getByRole('button', { name: /Kiran Patel/ }));
    put.mockResolvedValue(answer({ ...settings({ people: { ...settings().people, keeperId: person('k', 'Kiran Patel', 4) } }), moved: 4 }));
    press('Save');
    expect(await screen.findByText('Keeper: Kiran Patel')).toBeInTheDocument();
    expect(put).toHaveBeenCalledWith('/api/v1/settings/deadlines/people', { keeperId: 'k', deputyId: 's', administratorId: 'a' });
    expect(toast.success).toHaveBeenCalledWith('Kiran Patel is now the Keeper. 4 components have a new Holder.');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  it('picking another of the three swaps them', async () => {
    await mount();
    press('Change the Keeper');
    fireEvent.click(box().getByRole('button', { name: /Sunita Rao/ }));
    expect(box().getByRole('status')).toHaveTextContent('Meera Shah becomes the Deputy.');
    put.mockResolvedValue(answer({ ...settings(), moved: 0 }));
    press('Save');
    await waitFor(() => expect(put).toHaveBeenCalledWith('/api/v1/settings/deadlines/people', { keeperId: 's', deputyId: 'm', administratorId: 'a' }));
    expect(toast.success).toHaveBeenCalledWith('Sunita Rao is now the Keeper.');
  });
  it('a refusal of the server stands in the window, which stays open', async () => {
    await mount();
    press('Change the Keeper');
    fireEvent.click(box().getByRole('button', { name: /Kiran Patel/ }));
    put.mockRejectedValue(refused('On 01/02/2027 nobody would be left to hold the deadlines. Name another person first.'));
    press('Save');
    await waitFor(() => expect(box().getByRole('status')).toHaveTextContent('On 01/02/2027 nobody would be left'));
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe('how days are counted', () => {
  it('office days', async () => {
    await mount();
    expect(screen.getByText('Office days: Monday to Friday')).toBeInTheDocument();
    press('Change the office days');
    fireEvent.click(box().getByLabelText('Saturday'));
    put.mockResolvedValue(answer({ ...settings({ workingWeekdays: [1, 2, 3, 4, 5, 6] }), moved: 1 }));
    press('Save');
    expect(await screen.findByText('Office days: Monday to Saturday')).toBeInTheDocument();
    expect(put).toHaveBeenCalledWith('/api/v1/settings/deadlines/office-days', { workingWeekdays: [1, 2, 3, 4, 5, 6] });
    expect(toast.success).toHaveBeenCalledWith('Office days saved. 1 component has a new Holder.');
  });
  it('at least one day must stay', async () => {
    await mount({ workingWeekdays: [1] });
    press('Change the office days');
    fireEvent.click(box().getByLabelText('Monday'));
    expect(button('Save')).toBeDisabled();
  });
  it('safety days: 3 is the lowest, and we never suggest fewer than the minimum', async () => {
    await mount();
    expect(screen.getByText('Safety days: we suggest 5, never fewer than 3')).toBeInTheDocument();
    press('Change the safety days');
    type(/Never fewer than/, '2');
    expect(box().getByRole('status')).toHaveTextContent('Choose a whole number from 3 to 30.');
    type(/Never fewer than/, '6');
    expect(box().getByRole('status')).toHaveTextContent('Suggest at least the 6 days that must stay.');
    expect(button('Save')).toBeDisabled();
    type('We suggest', '7');
    put.mockResolvedValue(answer({ ...settings({ safety: { suggested: 7, minimum: 6 } }), moved: 0 }));
    press('Save');
    await waitFor(() => expect(put).toHaveBeenCalledWith('/api/v1/settings/deadlines/safety-days', { suggested: 7, minimum: 6 }));
  });
});

describe('holidays', () => {
  it('a confirmed year names who confirmed it; only a coming holiday can be removed', async () => {
    await mount();
    expect(screen.getByText('Confirmed as complete by Meera Shah on 04/01/2027.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove Uttarayan' })).toBeNull();
    del.mockResolvedValue(answer({ ...settings(), moved: 0 }));
    press('Remove Republic Day');
    await waitFor(() => expect(del).toHaveBeenCalledWith('/api/v1/settings/deadlines/holidays/h2'));
  });
  it('an unconfirmed year says that the Keeper holds its components, and is confirmed after a look at the list', async () => {
    await mount();
    press('2028, not confirmed');
    expect(screen.getByText('Not confirmed yet.').parentElement).toHaveTextContent('The Keeper holds every component with an Actual Date in 2028 until somebody confirms that the list is complete.');
    press('Confirm 2028');
    expect(box().getByRole('listitem')).toHaveTextContent('26/01/2028Republic Day');
    post.mockResolvedValue(answer({ ...settings(), moved: 2 }));
    press('Yes, it is complete');
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/v1/settings/deadlines/years/2028/confirm'));
    expect(toast.success).toHaveBeenCalledWith('2028 is confirmed. 2 components have a new Holder.');
  });
  it('add one: a day after today, and a name', async () => {
    await mount();
    press('Add holiday');
    type('Day', '2027-01-18'); type('Name', 'Test');
    expect(button('Add')).toBeDisabled();
    type('Day', '2027-03-22'); type('Name', ' Holi ');
    post.mockResolvedValue(answer({ ...settings(), moved: 0 }));
    press('Add');
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/v1/settings/deadlines/holidays', { date: '2027-03-22', name: 'Holi' }));
  });
});

describe('leave', () => {
  it('who is away now comes back today; a coming leave is removed', async () => {
    await mount();
    expect(screen.getByText('Priya Nair').parentElement).toHaveTextContent('15/01/2027 to 20/01/2027, away now');
    post.mockResolvedValue(answer({ ...settings(), moved: 0 }));
    press('Back today: Priya Nair');
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/v1/settings/deadlines/leave/l1/end'));
    expect(button('Remove leave: Meera Shah')).toBeInTheDocument();
  });
  it('add: who, first and last day', async () => {
    await mount({ leave: [] });
    expect(screen.getByText('Nobody has leave recorded.')).toBeInTheDocument();
    press('Add leave');
    type('Who', 'p'); type('First day', '2027-02-05'); type('Last day', '2027-02-04');
    expect(box().getByRole('status')).toHaveTextContent('The last day is before the first.');
    type('Last day', '2027-02-08');
    post.mockResolvedValue(answer({ ...settings(), moved: 0 }));
    fireEvent.click(box().getByRole('button', { name: 'Add leave' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/v1/settings/deadlines/leave', { userId: 'p', from: '2027-02-05', to: '2027-02-08' }));
  });
});

it.each([
  ['DEADLINE_PEOPLE_CHANGED', 'Asha Rao changed who stands behind the deadlines'], ['DEADLINE_SAFETY_DAYS_CHANGED', 'Asha Rao changed the safety days'], ['DEADLINE_YEAR_CONFIRMED', 'Asha Rao confirmed the holidays of a year'],
  ['LEAVE_ADDED', 'Asha Rao added a leave'], ['LEAVE_ENDED', 'Asha Rao ended a leave'], ['DEADLINE_LIST_CLOSED', 'Asha Rao closed the deadline list of the day'],
])('the Activity log has words for %s', (eventType, words) => {
  expect(sentence({ who: 'Asha Rao', eventType, about: null }).filter(Boolean).join(' ')).toBe(words);
});
