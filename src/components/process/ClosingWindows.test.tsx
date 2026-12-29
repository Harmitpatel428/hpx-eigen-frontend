import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ClosingWindow, type Part } from './ClosingWindows';
import { OpenComponentsModal } from './OpenComponentsModal';
import { ChangeDatesModal } from './ChangeDatesModal';
import { processKeys, processService } from '../../services/process.service';
import { uploadToPresigned } from '../../services/mandate.service';
import { toast } from '../notifications/notify';
import type { ClosingFacts } from '../../types';

vi.mock('../notifications/notify', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('../../services/mandate.service', () => ({ uploadToPresigned: vi.fn() }));
vi.mock('../../services/process.service', async (original) => ({
  ...await original<typeof import('../../services/process.service')>(),
  processService: { closing: vi.fn(), filingUploadUrl: vi.fn(), enterFiling: vi.fn(), checkFiling: vi.fn(), askToStop: vi.fn(), answerStop: vi.fn(), newRound: vi.fn() },
}));
const service = vi.mocked(processService), upload = vi.mocked(uploadToPresigned);
const cal = { safety: { suggested: 5, minimum: 3 }, today: '2027-01-18', workingWeekdays: [1, 2, 3, 4, 5], holidays: [] };
const facts = (over: Partial<ClosingFacts> = {}): ClosingFacts => ({ secondName: 'Meera Shah', agreesName: 'Anand Joshi', checkBy: '2027-01-19', filing: null, stop: null, usedOn: null, ...over });
const part = (over: Partial<Part> = {}): Part => ({ selectionId: 's1', name: 'Interest · Indus Traders', deadline: { actualDate: '2027-01-15', proposedDate: '2027-01-08', version: 1 }, closing: null, received: 1, total: 2, ...over });
const onClose = vi.fn(), onStale = vi.fn(), onDone = vi.fn();
const mount = (what: 'file' | 'check' | 'stop' | 'agree' | 'round', p = part()) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ClosingWindow what={what} part={p} cal={cal} onClose={onClose} onStale={onStale} onDone={onDone} /></QueryClientProvider>,
);
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const refused = (status: number, message: string, fields?: object) => ({ isAxiosError: true, response: { status, data: { message, ...(fields && { details: { fields } }) } } });
const pdf = new File(['x'], 'slip.pdf', { type: 'application/pdf' });
const add = (f = pdf) => fireEvent.change(document.querySelector('input[type=file]')!, { target: { files: [f] } });

beforeEach(() => { vi.resetAllMocks(); service.closing.mockResolvedValue(facts()); service.filingUploadUrl.mockResolvedValue({ uploadUrl: 'https://store/x', uploadId: 'u1' }); upload.mockResolvedValue(); });
afterEach(cleanup);

describe('Enter filing', () => {
  const fill = () => { type('Government reference number', ' GJ-1 '); type('Date it was filed', '2027-01-15'); add(); };
  it('three fields; says who checks it and by when, and which papers are missing', async () => {
    mount('file');
    expect(await screen.findByText('It is not Completed yet. Meera Shah checks it by 19/01/2027. The clock runs until then. 1 of 2 papers is still missing here.')).toBeTruthy();
    expect(button('Send for checking').disabled).toBe(true);
    type('Government reference number', 'GJ-1'); type('Date it was filed', '2027-01-15');
    expect(button('Send for checking').disabled).toBe(true);
    add();
    expect(button('Send for checking').disabled).toBe(false);
  });
  it('sends the file, then the filing', async () => {
    service.enterFiling.mockResolvedValue({ filingId: 'f1', holderName: 'Meera Shah' });
    mount('file'); fill();
    fireEvent.click(button('Send for checking'));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('filed, number GJ-1. Meera Shah checks it'));
    expect(service.filingUploadUrl).toHaveBeenCalledWith('s1', { fileName: 'slip.pdf', contentType: 'application/pdf', fileSizeBytes: 1 });
    expect(service.enterFiling).toHaveBeenCalledWith('s1', { number: 'GJ-1', filedOn: '2027-01-15', uploadId: 'u1', fileName: 'slip.pdf' });
    expect(toast.success).toHaveBeenCalledWith('Saved. Meera Shah is asked to check it.');
  });
  it('no answer to the save: everything typed stays, and pressing again sends the same upload', async () => {
    service.enterFiling.mockRejectedValueOnce(new Error('Network Error')).mockResolvedValue({ filingId: 'f1', holderName: 'Meera Shah' });
    mount('file'); fill();
    fireEvent.click(button('Send for checking'));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect((screen.getByLabelText('Government reference number') as HTMLInputElement).value).toBe(' GJ-1 ');
    fireEvent.click(button('Send for checking'));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(upload).toHaveBeenCalledTimes(1);
    expect(service.enterFiling.mock.calls.map(c => c[1].uploadId)).toEqual(['u1', 'u1']);
  });
  it('a refused proof is said at the field, and the next try uploads anew', async () => {
    service.enterFiling.mockRejectedValue(refused(400, 'Not a PDF.', { proof: 'The file is not a real PDF.' }));
    mount('file'); fill();
    fireEvent.click(button('Send for checking'));
    expect(await screen.findByText('The file is not a real PDF.')).toBeTruthy();
    fireEvent.click(button('Send for checking'));
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(2));
  });
  it.each([[422, 2, 'The file is not safe.'], [409, 2, 'Refresh and try again.'], [429, 1, 'Too many.'], [500, 1, 'Try again.']])('refused with %i and no field: the file is sent %i time(s) in all', async (status, times, message) => {
    service.enterFiling.mockRejectedValueOnce(refused(status, message)).mockResolvedValue({ filingId: 'f1', holderName: null });
    mount('file'); fill();
    fireEvent.click(button('Send for checking'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(message));
    fireEvent.click(button('Send for checking'));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(upload).toHaveBeenCalledTimes(times);
  });
  it('changed meanwhile: says so and loads again', async () => {
    service.enterFiling.mockRejectedValue(refused(409, 'Somebody changed it meanwhile.'));
    mount('file'); fill();
    fireEvent.click(button('Send for checking'));
    await waitFor(() => expect(onStale).toHaveBeenCalled());
    expect(toast.error).toHaveBeenCalledWith('Somebody changed it meanwhile.');
  });
  it('a wrong kind of file or one too large is refused before anything is sent', () => {
    mount('file'); type('Government reference number', 'GJ-1'); type('Date it was filed', '2027-01-15');
    add(new File(['x'], 'a.docx', { type: 'application/msword' }));
    expect(screen.getByText('File type not supported. Allowed: PDF, JPG, PNG.')).toBeTruthy();
    const big = new File(['x'], 'b.pdf', { type: 'application/pdf' });
    Object.defineProperty(big, 'size', { value: 26 * 1024 * 1024 });
    add(big);
    expect(screen.getByText('File is too large. Maximum size is 25 MB.')).toBeTruthy();
    expect(button('Send for checking').disabled).toBe(true);
    expect(service.filingUploadUrl).not.toHaveBeenCalled();
  });
  it('the day: not come yet, after the Actual Date, a mistyped year', () => {
    mount('file'); add(); type('Government reference number', 'GJ-1');
    type('Date it was filed', '2027-01-19');
    expect(screen.getByText('This day has not come yet')).toBeTruthy();
    expect(button('Send for checking').disabled).toBe(true);
    type('Date it was filed', '0202-01-15');
    expect(button('Send for checking').disabled).toBe(true);
    type('Date it was filed', '2027-01-18');
    expect(screen.getByText('After the Actual Date 15/01/2027: it will read “Completed late”')).toBeTruthy();
    expect(button('Send for checking').disabled).toBe(false);
  });
  it.each([[{ componentName: 'SGST', clientName: 'Om Agro' }, 'Already used on SGST, Om Agro. Check the number.'], ['OTHER' as const, 'Already used on another component. Check the number.']])('a number used elsewhere warns: %s', async (usedOn, words) => {
    service.closing.mockImplementation(async (_, n) => facts({ usedOn: n === 'GJ-9' ? usedOn : null }));
    mount('file');
    type('Government reference number', 'GJ-9'); fireEvent.blur(screen.getByLabelText('Government reference number'));
    expect(await screen.findByText(words)).toBeTruthy();
  });
  it('sent back before: the reason stands on top', () => {
    mount('file', part({ closing: { sentBack: 'No such number' } }));
    expect(screen.getByText('Sent back.').parentElement!.textContent).toBe('Sent back. No such number');
  });
});

describe('Check the filing', () => {
  const filing = { id: 'f1', number: 'GJ-1', filedOn: '2027-01-18', byName: 'Ravi Kumar', mine: false, file: 'slip.pdf' };
  const check = async (over: Partial<ClosingFacts> = {}) => { service.closing.mockResolvedValue(facts({ filing, ...over })); mount('check', part({ closing: { filed: { on: '2027-01-18', number: 'GJ-1', byName: 'Ravi Kumar', mine: false, late: true } } })); await screen.findByText('GJ-1'); };
  it('shows who, the number, the day against the Actual Date, the papers, and opens the proof', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    await check();
    expect(service.closing).toHaveBeenCalledWith('s1', 'GJ-1');
    const text = screen.getByRole('dialog').textContent!;
    for (const w of ['Filed byRavi Kumar', 'Not used on any other component', '18/01/2027', 'After the Actual Date 15/01/2027: it will read “Completed late”', '1 of 2', 'Look the number up on the government site. Then choose.']) expect(text).toContain(w);
    fireEvent.click(button('slip.pdf'));
    expect(open).toHaveBeenCalledWith('/documents/process-file/f1/preview', '_blank', 'noopener');
  });
  it('a number used twice is said', async () => {
    await check({ usedOn: { componentName: 'SGST', clientName: 'Om Agro' } });
    expect(screen.getByText('Also used on SGST, Om Agro')).toBeTruthy();
  });
  it('right: completed', async () => {
    service.checkFiling.mockResolvedValue({ right: true, holderName: null });
    await check();
    fireEvent.click(button('Right, complete it'));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('right. Completed'));
    expect(service.checkFiling).toHaveBeenCalledWith('s1', { filingId: 'f1', right: true });
  });
  it('wrong needs a reason first', async () => {
    service.checkFiling.mockResolvedValue({ right: false, holderName: 'Ravi Kumar' });
    await check();
    fireEvent.click(button('Wrong, send back'));
    expect(screen.getByText('Say what is wrong first. The person who filed it will read it.')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText('If something is wrong, what?'));
    expect(service.checkFiling).not.toHaveBeenCalled();
    type('If something is wrong, what?', ' No such number ');
    fireEvent.click(button('Wrong, send back'));
    await waitFor(() => expect(service.checkFiling).toHaveBeenCalledWith('s1', { filingId: 'f1', right: false, wrong: 'No such number' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('sent back to Ravi Kumar. No such number'));
  });
  it('checked by somebody else meanwhile: nothing left to press', async () => {
    mount('check');
    expect(await screen.findByText('Nothing waits for a check here any more.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Right|Wrong/ })).toBeNull();
  });
});

describe('Stop', () => {
  it('names who has to agree and needs a reason', async () => {
    service.askToStop.mockResolvedValue({ stopId: 'x', answererName: 'Anand Joshi' });
    mount('stop');
    expect(await screen.findByText('Anand Joshi has to agree. Until then nothing changes and the clock runs.')).toBeTruthy();
    expect(screen.getByText(/It still says the Actual Date had passed\./)).toBeTruthy();
    expect(button('Ask Anand to agree').disabled).toBe(true);
    type('Why will it not be filed?', 'Withdrew');
    fireEvent.click(button('Ask Anand to agree'));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('Anand Joshi is asked to agree to stop'));
  });
  it('asked after this reader looked before: the request shows, not the old answer', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 300_000 } } }); // as in the app
    client.setQueryData(processKeys.closing('s1', ''), facts());
    service.closing.mockResolvedValue(facts({ stop: { id: 'x1', reason: 'Withdrew', byName: 'Anand Joshi', at: '2027-01-18T05:00:00Z' } as ClosingFacts['stop'] }));
    render(<QueryClientProvider client={client}><ClosingWindow what="agree" part={part()} cal={cal} onClose={onClose} onStale={onStale} onDone={onDone} /></QueryClientProvider>);
    expect(await screen.findByText('Withdrew')).toBeTruthy();
  });
  it('agree: the request, and "No, keep it open" needs a reason', async () => {
    service.closing.mockResolvedValue(facts({ stop: { id: 'x', reason: 'Withdrew', byName: 'Meera Shah', mine: false } }));
    service.answerStop.mockResolvedValue({ stopped: false });
    mount('agree');
    await screen.findByText('Withdrew');
    expect(screen.getByRole('dialog').textContent).toContain('Asked byMeera Shah');
    fireEvent.click(button('No, keep it open'));
    expect(screen.getByText('Say why first. Meera Shah will read it.')).toBeTruthy();
    type('If you do not agree, why?', 'They want it');
    fireEvent.click(button('No, keep it open'));
    await waitFor(() => expect(service.answerStop).toHaveBeenCalledWith('s1', { stopId: 'x', agree: false, refusal: 'They want it' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('kept open. They want it'));
    service.answerStop.mockResolvedValue({ stopped: true });
    fireEvent.click(button('Agree, stop it'));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('agreed. Stopped'));
  });
  it('from "Change a date": "Will not be filed", only where stopping is offered', () => {
    const onStop = vi.fn(), at = (over: object) => render(<QueryClientProvider client={new QueryClient()}><ChangeDatesModal selectionId="s1" name="x" deadline={{ actualDate: '2027-01-29', proposedDate: '2027-01-21', version: 1 }} cal={cal} onClose={onClose} onStale={onStale} onDone={onDone} {...over} /></QueryClientProvider>);
    at({}); expect(screen.queryByRole('button', { name: 'Will not be filed' })).toBeNull(); cleanup();
    at({ onStop }); fireEvent.click(button('Will not be filed')); expect(onStop).toHaveBeenCalled();
  });
});

describe('New government date', () => {
  const over = (o: Partial<Part> = {}) => part({ name: 'Duty · Indus Traders', closing: { checkedByName: 'Meera Shah', round: 1 }, does: 'Ravi Kumar', reopens: true, ...o });
  const fill = () => { type('Government: Actual Date', '2027-03-31'); type('Our Proposed Date', '2027-03-19'); type('Where did you read the Actual Date?', ' Letter 118 '); };
  it('says what happens, takes both dates and the source, and asks for a last yes', async () => {
    service.newRound.mockResolvedValue({ round: 2, holderName: 'Ravi Kumar' });
    mount('round', over());
    expect(screen.getByText('This starts a new round. The old round stays in the history as it is. The case opens again.')).toBeTruthy();
    expect(screen.getByText('Ravi Kumar does the work again and is asked to press “I have it”.')).toBeTruthy();
    expect(button('Start new round').disabled).toBe(true);
    fill();
    fireEvent.click(button('Start new round'));
    expect(service.newRound).not.toHaveBeenCalled();
    fireEvent.click(button('Yes, this is right'));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('new round, Actual Date 31/03/2027'));
    expect(service.newRound).toHaveBeenCalledWith('s1', { actualDate: '2027-03-31', proposedDate: '2027-03-19', source: 'Letter 118', round: 1 });
    expect(toast.success).toHaveBeenCalledWith('New round started.');
  });
  it('a case still being processed does not "open again"; nobody to ask: no line about it', () => {
    mount('round', over({ reopens: false, does: null }));
    expect(screen.getByText('This starts a new round. The old round stays in the history as it is.')).toBeTruthy();
    expect(screen.queryByText(/does the work again/)).toBeNull();
  });
  it('refused: the reason, the window stays, the page loads again', async () => {
    service.newRound.mockRejectedValue(refused(409, 'Somebody changed it meanwhile.'));
    mount('round', over());
    fill();
    fireEvent.click(button('Start new round')); fireEvent.click(button('Yes, this is right'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Somebody changed it meanwhile.'));
    expect(onStale).toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
  });
});

it('a case that cannot be completed lists each open component and who holds it', () => {
  render(<OpenComponentsModal open={[{ selectionId: 'a', componentName: 'Interest', clientName: 'Indus Traders', state: 'PAST_ACTUAL', holderName: 'Meera Shah' }, { selectionId: 'b', componentName: 'SGST', clientName: 'Indus Traders', state: 'FILED', holderName: null }]} onClose={onClose} />);
  const text = screen.getByRole('dialog', { name: 'This case cannot be completed yet' }).textContent!;
  for (const w of ['Indus Traders still has 2 open components.', 'InterestPast Actual. Held by Meera Shah', 'SGSTFiled, to be checked', 'File each one and have it checked, or stop it with a reason.']) expect(text).toContain(w);
  fireEvent.click(button('Back to the case'));
  expect(onClose).toHaveBeenCalled();
});
it('keyboard: Escape closes the window', () => { mount('stop'); fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' }); expect(onClose).toHaveBeenCalled(); });
