import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PortalFile, PortalFirm } from '../FileView';
import { PortalApp } from './PortalApp';

const firm: PortalFirm & { open: boolean } = { name: 'V4UB Solutions', color: '#1F4E5F', logoUrl: null, language: 'en', welcome: null, open: true, contact: { email: 'office@v4ub.test', phone: '+919825010001', address: null } };
const file: PortalFile = { caseNumber: 'V4UB-7K3M-92QD', state: 'IN_REVIEW', done: 1, needed: 0, late: false, expected: null, history: [{ at: '2026-12-12T06:00:00Z', step: 'RECEIVED' }], documents: [], updates: [] };

/** A server in the page's own words: what each address answers. Every request is kept. */
type Answer = [status: number, body?: unknown] | 'offline' | Promise<[number, unknown?]>;
let server: Record<string, (body: Record<string, unknown>) => Answer>;
let asked: { path: string; body: Record<string, unknown>; token: string | null }[];
const wrong: Answer = [401, { code: 'VERIFICATION_FAILED', message: 'x' }];

beforeEach(() => {
  asked = [];
  server = {
    firm: () => [200, firm],
    open: ({ phone }) => (String(phone).endsWith('22001') ? [200, { token: 'the-token', endsIn: 900, firm, file }] : wrong),
    file: () => [200, { endsIn: 900, firm, file }],
    'sign-out': () => [204],
  };
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const path = /\/api\/v1\/portal\/([^?/]+)/.exec(url)![1];
    const body = init.body ? JSON.parse(String(init.body)) : Object.fromEntries(new URL(url, 'http://x').searchParams);
    asked.push({ path, body, token: new Headers(init.headers).get('authorization') });
    const answer = await server[path](body);
    if (answer === 'offline') throw new TypeError('Failed to fetch');
    return new Response(answer[1] === undefined ? null : typeof answer[1] === 'string' ? answer[1] : JSON.stringify(answer[1]), { status: answer[0] });
  });
  sessionStorage.clear(); localStorage.clear();
  history.replaceState({}, '', '/p/v4ub');
  document.title = 'HPX EIGEN CRM'; // as portal.html says
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

const user = () => userEvent.setup({ advanceTimers: (ms) => { if (vi.isFakeTimers()) vi.advanceTimersByTime(ms); } });
/** What the page says: under the name of the firm, or as the headline where no firm is known. */
const title = (text: string) => screen.findByRole('heading', { level: 2, name: text });
const headline = (text: string) => screen.findByRole('heading', { level: 1, name: text });
const banner = () => screen.getByRole('banner').textContent!.replaceAll('\u00A0', ' ');
const phoneField = () => screen.findByLabelText('Mobile number');
const requests = (path: string) => asked.filter((r) => r.path === path);
async function openFile(someone = user()) {
  render(<PortalApp />);
  await someone.type(await screen.findByLabelText('Case ID'), 'v4ub 7k3m 92qd');
  await someone.type(await phoneField(), '98250 22001');
  await someone.click(screen.getByRole('button', { name: 'Show my file' }));
  await title('Your documents are being checked');
  return someone;
}

describe('the first visit', () => {
  it('asks where the file is under the name of the firm', async () => {
    render(<PortalApp />);
    await title('Where is your file?');
    await headline('V4UB Solutions');
    expect(banner()).toContain('HPX EIGEN CRM');
    expect(screen.getByRole('contentinfo').textContent).toContain('+91 98250 10001');
    expect(document.title).toBe('HPX EIGEN CRM');
    expect(asked).toEqual([{ path: 'firm', body: { at: 'v4ub' }, token: null }]);
  });

  it('sends what was typed and whose page it is, then shows the file', async () => {
    await openFile();
    expect(requests('open')).toEqual([{ path: 'open', body: { at: 'v4ub', caseId: 'v4ub 7k3m 92qd', phone: '98250 22001' }, token: null }]);
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2 })); // a screen reader starts at the answer
    expect(location.pathname + location.search).toBe('/p/v4ub');
  });

  it('asks nothing of the server while something is missing, and goes to the first empty field', async () => {
    render(<PortalApp />);
    await title('Where is your file?');
    await user().click(screen.getByRole('button', { name: 'Show my file' }));
    expect(await screen.findByText('Enter your Case ID.')).toBeTruthy();
    expect(screen.getByText('Enter your mobile number.')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText('Case ID'));
    expect(requests('open')).toEqual([]);
  });

  it('takes the Case ID from a link', async () => {
    history.replaceState({}, '', '/p/v4ub?id=V4UB-7K3M-92QD');
    render(<PortalApp />);
    expect((await screen.findByLabelText<HTMLInputElement>('Case ID')).value).toBe('V4UB-7K3M-92QD');
  });

  it('works on the page that belongs to no firm, and then takes on the look of the firm', async () => {
    history.replaceState({}, '', '/client-portal?id=HPX-7K3M-92QD');
    render(<PortalApp />);
    await headline('Where is your file?');
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
    expect(banner()).toContain('HPX EIGEN CRM');
    expect(screen.queryByRole('contentinfo')).toBeNull();
    expect(requests('firm')).toEqual([]);
    const someone = user();
    await someone.type(await phoneField(), '9825022001{Enter}');
    await title('Your documents are being checked');
    expect(requests('open')[0].body.at).toBeNull();
    await headline('V4UB Solutions');
    expect(banner()).toContain('HPX EIGEN CRM');
  });

  it("asks for the firm by its own web address, where it has one", async () => {
    history.replaceState({}, '', '/file');
    render(<PortalApp />);
    await title('Where is your file?');
    expect(requests('firm')[0].body.at).toBe(location.hostname);
  });
});

describe('details that open nothing', () => {
  const send = async (phone = '98250 99999') => {
    const someone = user();
    render(<PortalApp />);
    await someone.type(await screen.findByLabelText('Case ID'), 'V4UB-7K3M-92QD');
    await someone.type(await phoneField(), `${phone}{Enter}`);
    return someone;
  };

  it('are named without saying which one is wrong, and stay to be corrected', async () => {
    await send();
    expect((await screen.findByRole('alert')).textContent).toBe('These details don’t match a file at V4UB Solutions. Check both, then try again.');
    expect(screen.getByLabelText<HTMLInputElement>('Case ID').value).toBe('V4UB-7K3M-92QD');
    expect(screen.getByLabelText<HTMLInputElement>('Mobile number').value).toBe('98250 99999');
  });

  it('too often: until when, and whom to call', async () => {
    server.open = () => [429, { code: 'TOO_MANY_ATTEMPTS', details: { until: new Date(2026, 11, 24, 16, 35).toISOString() } }];
    await send();
    expect((await screen.findByRole('alert')).textContent).toBe('Too many tries. Try again at 4:35 pm, or call +91\u00A098250\u00A010001.');
  });

  it('too often, and the time to wait makes no sense: it is left out', async () => {
    server.open = () => [429, { code: 'TOO_MANY_ATTEMPTS', details: { until: 'soon' } }];
    await send();
    expect((await screen.findByRole('alert')).textContent).toBe('Too many tries. Wait a few minutes, then try again, or call +91\u00A098250\u00A010001.');
  });

  it.each<[string, Answer, string]>([
    ['no connection', 'offline', 'No connection. Check your internet, then try again.'],
    ['a server in trouble', [500, { code: 'INTERNAL' }], 'Something went wrong on our side. Try again in a moment.'],
    ['a CAPTCHA that is needed', [403, { code: 'CAPTCHA_REQUIRED' }], 'We could not check that you are a person. Try again, or switch off your ad blocker for this page.'],
  ])('%s', async (_, answer, sentence) => {
    server.open = () => answer;
    await send();
    expect((await screen.findByRole('alert')).textContent).toBe(sentence);
  });

  it('a file that is closed says so to its own client', async () => {
    server.open = () => [410, { code: 'CASE_CLOSED' }];
    await send();
    await title('This file is closed');
    expect(screen.getByText('Ask V4UB Solutions if you have a question about it.')).toBeTruthy();
    expect(screen.queryByLabelText('Mobile number')).toBeNull();
  });
});

describe('the language', () => {
  it('changes with one press, an open error included, and is remembered', async () => {
    const someone = user();
    render(<PortalApp />);
    await someone.type(await screen.findByLabelText('Case ID'), 'V4UB-7K3M-92QD');
    await someone.type(await phoneField(), '98250 99999{Enter}');
    await screen.findByRole('alert');
    await someone.click(screen.getByRole('button', { name: 'हिन्दी' }));
    await title('आपकी फ़ाइल कहाँ तक पहुँची?');
    expect(document.documentElement.lang).toBe('hi');
    expect(screen.getByRole('alert').textContent).toMatch(/^V4UB Solutions में .*[\u0900-\u097f]/);
    expect(screen.getByLabelText<HTMLInputElement>('मोबाइल नंबर').value).toBe('98250 99999');
    cleanup();
    render(<PortalApp />);
    await title('आपकी फ़ाइल कहाँ तक पहुँची?');
  });

  it('is the one the firm chose until the client chooses', async () => {
    server.firm = () => [200, { ...firm, language: 'hi' }];
    render(<PortalApp />);
    await title('आपकी फ़ाइल कहाँ तक पहुँची?');
    await user().click(screen.getByRole('button', { name: 'English' }));
    await title('Where is your file?');
  });
});

describe('an open file', () => {
  it('is still there after a refresh, without asking again', async () => {
    await openFile();
    cleanup();
    render(<PortalApp />);
    await title('Your documents are being checked');
    expect(requests('open')).toHaveLength(1);
    expect(requests('file')[0].token).toBe('Bearer the-token');
  });

  it('gives way to another file whose link is opened in the same tab', async () => {
    await openFile();
    cleanup();
    history.replaceState({}, '', '/p/v4ub?id=V4UB-AAAA-2222');
    render(<PortalApp />);
    expect((await screen.findByLabelText<HTMLInputElement>('Case ID')).value).toBe('V4UB-AAAA-2222');
  });

  it('is hidden after 15 minutes and comes back for the mobile number alone', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    server.file = () => 'offline'; // even without a connection
    const someone = await openFile();
    await act(() => vi.advanceTimersByTimeAsync(15 * 60_000));
    await title('Your file is hidden again');
    expect(document.body.textContent).not.toContain('are being checked');
    expect(document.body.textContent).toContain('V4UB-7K3M-92QD');
    expect(sessionStorage.getItem('portal')).not.toContain('the-token');
    expect(screen.queryByLabelText('Case ID')).toBeNull();
    await someone.type(await phoneField(), '9825022001{Enter}');
    await title('Your documents are being checked');
    expect(requests('open')[1].body).toMatchObject({ at: 'v4ub', caseId: 'V4UB-7K3M-92QD', phone: '9825022001' });
  });

  it('asks for news once a minute, only while someone looks, and says what changed', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await openFile();
    const look = vi.spyOn(document, 'visibilityState', 'get');
    look.mockReturnValue('hidden');
    await act(() => vi.advanceTimersByTimeAsync(5 * 60_000));
    expect(requests('file')).toHaveLength(0);
    server.file = () => [200, { endsIn: 500, firm, file: { ...file, state: 'VERIFIED', done: 3 } }];
    look.mockReturnValue('visible');
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    await title('Your documents are verified');
    expect(screen.getByRole('status').textContent).toContain('Your documents are verified');
    await act(() => vi.advanceTimersByTimeAsync(3 * 60_000));
    expect(requests('file').length).toBeGreaterThanOrEqual(3);
    expect(requests('file').length).toBeLessThanOrEqual(5);
  });

  it('stays without a connection, says since when, and catches up on its own', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(2026, 11, 24, 16, 5) });
    await openFile();
    server.file = () => 'offline';
    await act(async () => { window.dispatchEvent(new Event('offline')); });
    expect(await screen.findByText('You are offline. Last checked at 4:05 pm.')).toBeTruthy();
    await title('Your documents are being checked');
    server.file = () => [200, { endsIn: 500, firm, file: { ...file, state: 'COMPLETED', done: 5 } }];
    await act(async () => { window.dispatchEvent(new Event('online')); });
    await title('Your file is complete');
    expect(screen.queryByText(/You are offline/)).toBeNull();
  });

  it.each<[string, Answer, string]>([
    ['its time is over on the server', [401, { code: 'SESSION_EXPIRED' }], 'Your file is hidden again'],
    ['the firm closes its page', [403, { code: 'PORTAL_CLOSED' }], 'This page is not open right now'],
  ])('goes away when %s', async (_, answer, sentence) => {
    await openFile();
    server.file = () => answer;
    await act(async () => { window.dispatchEvent(new Event('online')); });
    await title(sentence);
    expect(document.body.textContent).not.toContain('are being checked');
  });

  it('is gone the moment the client closes it, and the server is told', async () => {
    const someone = await openFile();
    let done = (_: [number]) => {};
    server['sign-out'] = () => new Promise<[number]>((resolve) => { done = resolve; });
    await someone.click(screen.getByRole('button', { name: 'Close file' }));
    expect(document.body.textContent).not.toContain('are being checked'); // the server has not answered yet
    await title('Where is your file?');
    expect(screen.getByRole('status').textContent).toBe('Your file is closed on this device.');
    expect(screen.getByLabelText<HTMLInputElement>('Case ID').value).toBe('');
    expect(sessionStorage.getItem('portal')).toBeNull();
    expect(requests('sign-out')[0].token).toBe('Bearer the-token');
    done([204]);
  });
});

describe('a page that cannot be shown', () => {
  it.each<[string, Answer, string, string]>([
    ['an address nobody has', [404, { code: 'NOT_FOUND' }], 'There is no page at this address', 'Check the link you were sent, or find your file without it.'],
    ['a firm that closed its page', [200, { ...firm, open: false }], 'This page is not open right now', 'Please ask V4UB Solutions about your file.'],
  ])('%s', async (_, answer, heading, line) => {
    server.firm = () => answer;
    render(<PortalApp />);
    await screen.findByRole('heading', { name: heading });
    expect(screen.getByText(line)).toBeTruthy();
    expect(screen.queryByLabelText('Mobile number')).toBeNull();
  });

  it('for want of a connection can be tried again', async () => {
    server.firm = () => 'offline';
    render(<PortalApp />);
    await headline('This page could not load');
    server.firm = () => [200, firm];
    await user().click(screen.getByRole('button', { name: 'Try again' }));
    await title('Where is your file?');
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2 })); // not lost with the button that is gone
  });

  it('says that the page is closed, not that it could not load, when that happened before a refresh', async () => {
    history.replaceState({}, '', '/client-portal');
    sessionStorage.setItem('portal', JSON.stringify({ at: null, caseId: 'V4UB-7K3M-92QD', token: 'the-token' }));
    server.file = () => [403, { code: 'PORTAL_CLOSED' }];
    render(<PortalApp />);
    await headline('This page is not open right now');
  });
});

describe('the answer that the page asked for before the program was there', () => {
  it('is used, so that nobody waits for a second one', async () => {
    vi.stubEnv('VITE_API_URL', '');
    vi.stubGlobal('firm', Promise.resolve(firm));
    render(<PortalApp />);
    await title('Where is your file?');
    expect(asked).toEqual([]);
  });

  it('is used once: "Try again" asks the server, not the old failure', async () => {
    vi.stubEnv('VITE_API_URL', '');
    vi.stubGlobal('firm', Promise.reject({ code: 'OFFLINE' }));
    render(<PortalApp />);
    await headline('This page could not load');
    expect(asked).toEqual([]);
    await user().click(screen.getByRole('button', { name: 'Try again' }));
    await title('Where is your file?');
    expect(requests('firm')).toHaveLength(1);
  });

  it('knows an address that nobody has', async () => {
    vi.stubEnv('VITE_API_URL', '');
    vi.stubGlobal('firm', Promise.reject({ code: 'NOT_FOUND' }));
    render(<PortalApp />);
    await headline('There is no page at this address');
  });

  it('is not used where the server has an address of its own, which the page could not ask', async () => {
    vi.stubGlobal('firm', Promise.reject({ code: 'OTHER' }));
    (window as unknown as { firm: Promise<unknown> }).firm.catch(() => {}); // as portal.html does
    render(<PortalApp />);
    await title('Where is your file?');
    expect(requests('firm')).toHaveLength(1);
  });
});

describe('a program that breaks', () => {
  it('leaves a page that says so, without the data that broke it, and loads again on request', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    server.open = () => [200, { token: 'the-token', endsIn: 900, firm, file: { ...file, state: 'SOMETHING_NEW' } }];
    const reload = vi.fn(), someone = user();
    render(<PortalApp />);
    await someone.type(await screen.findByLabelText('Case ID'), 'V4UB-7K3M-92QD');
    await someone.type(await phoneField(), '9825022001{Enter}');
    await headline('This page could not load');
    expect(banner()).toContain('HPX EIGEN CRM');
    expect(document.body.textContent).not.toMatch(/V4UB/);
    expect(document.querySelector('.portal-seal.is-wide svg')).toBeTruthy(); // the same two halves as every other screen
    vi.stubGlobal('location', { reload });
    await someone.click(screen.getByRole('button', { name: 'Try again' }));
    expect(reload).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls.map((call) => call.map(String)))).not.toMatch(/V4UB|22001|the-token/);
  });

  it('says it in the language of the page', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    localStorage.setItem('portal:language', 'hi');
    server.firm = () => [200, { ...firm, name: { not: 'a name' } }];
    render(<PortalApp />);
    await headline('यह पेज खुल नहीं पाया');
    expect(screen.getByRole('button', { name: 'फिर कोशिश करें' })).toBeTruthy();
  });
});

describe('answers that are not what they should be', () => {
  const HTML = '<img src=x onerror="window.owned=1"><script>window.owned=1</script>';
  const typeAndSend = async (someone = user()) => {
    render(<PortalApp />);
    await someone.type(await screen.findByLabelText('Case ID'), 'V4UB-7K3M-92QD');
    await someone.type(await phoneField(), '9825022001{Enter}');
    return someone;
  };

  it('markup in every text of the server stays text', async () => {
    const bad = { ...firm, name: `Firm ${HTML}`, welcome: HTML, logoUrl: 'javascript:window.owned=1', color: 'red;background:url(//evil.test)', contact: { email: `a"onclick="x@v4ub.test${HTML}`, phone: `+91${HTML}`, address: HTML } };
    server.firm = () => [200, bad];
    server.open = () => [200, { token: 't', endsIn: 900, firm: bad, file: { ...file, needed: 1, documents: [{ name: HTML, state: 'SEND' }, { name: HTML, state: 'ACCEPTED' }], updates: [{ at: HTML, text: HTML }] } }];
    await typeAndSend();
    await title('1 document is needed from you');
    const drawn = [...document.querySelectorAll('img')].map((i) => i.getAttribute('src'));
    expect(drawn).toEqual(['/brand/hpx-mark.png', 'javascript:window.owned=1']); // our mark, and as the source of a picture a script never runs
    expect(document.querySelector('.portal script, [onerror], [onclick]')).toBeNull();
    expect((window as { owned?: unknown }).owned).toBeUndefined();
    expect(document.body.textContent!.split(HTML)).toHaveLength(10); // nine places
    for (const { protocol } of screen.getAllByRole<HTMLAnchorElement>('link')) expect(protocol).toMatch(/^(mailto|tel):$/);
    expect(document.body.innerHTML).not.toContain('evil.test');
  });

  it.each<[string, Answer]>([['a web page instead of data', [200, '<!doctype html>']], ['nothing', [200, null]], ['no file', [200, { token: 't', endsIn: 900, firm }]], ['no firm', [200, { token: 't', endsIn: 900, file }]]])('%s says that it did not work, and keeps what was typed', async (_, answer) => {
    server.open = () => answer;
    await typeAndSend();
    expect((await screen.findByRole('alert')).textContent).toBe('Something went wrong on our side. Try again in a moment.');
    expect(screen.getByLabelText<HTMLInputElement>('Case ID').value).toBe('V4UB-7K3M-92QD');
    expect(sessionStorage.getItem('portal')).toBeNull();
  });

  it('a file that is open stays when the next answer is not one', async () => {
    await openFile();
    server.file = () => [200, {}];
    await act(async () => { window.dispatchEvent(new Event('online')); });
    expect(screen.getByRole('status').textContent).toMatch(/^Last checked at /);
    await title('Your documents are being checked');
  });

  it.each<[string, Answer]>([['nothing', [200, null]], ['no contacts', [200, { name: 'V4UB Solutions', open: true }]]])('a firm of which the server sends %s can be tried again', async (_, answer) => {
    server.firm = () => answer;
    render(<PortalApp />);
    await headline('This page could not load');
  });
});

describe('unusual visitors', () => {
  it.each(['{"at":"v4ub","caseId', '"v4ub"', '{"at":"v4ub"}', '{"at":"v4ub","caseId":7,"token":"t"}'])('what this tab kept is damaged: %s', async (kept) => {
    sessionStorage.setItem('portal', kept);
    history.replaceState({}, '', '/p/v4ub?id=V4UB-7K3M-92QD');
    render(<PortalApp />);
    await title('Where is your file?');
  });

  it.each([['markup', '"><img src=x onerror=alert(1)>'], ['10,000 characters', 'A1'.repeat(5000)]])('a link whose Case ID is %s only fills the field', async (_, id) => {
    history.replaceState({}, '', `/p/v4ub?id=${encodeURIComponent(id)}`);
    render(<PortalApp />);
    expect((await screen.findByLabelText<HTMLInputElement>('Case ID')).value).toBe(id);
    expect(document.querySelector('[onerror]')).toBeNull();
    await user().type(await phoneField(), '98250 99999{Enter}');
    expect((await screen.findByRole('alert')).textContent).toMatch(/^These details don’t match/);
  });

  it('two quick presses send one request', async () => {
    let answer = (_: [number, unknown]) => {};
    server.open = () => new Promise((resolve) => { answer = resolve; });
    const someone = user();
    render(<PortalApp />);
    await someone.type(await screen.findByLabelText('Case ID'), 'V4UB-7K3M-92QD');
    await someone.type(await phoneField(), '9825022001');
    await someone.dblClick(screen.getByRole('button', { name: 'Show my file' }));
    expect(requests('open')).toHaveLength(1);
    answer([200, { token: 'the-token', endsIn: 900, firm, file }]);
    await title('Your documents are being checked');
  });

  it('a CAPTCHA is sent along once the server asks for one', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'test-key');
    vi.stubGlobal('turnstile', { render: (_: unknown, { callback }: { callback(token: string): void }) => { setTimeout(() => callback('a person')); return 'w1'; }, remove: () => {} });
    server.open = ({ captcha }) => (captcha ? [200, { token: 'the-token', endsIn: 900, firm, file }] : [403, { code: 'CAPTCHA_REQUIRED' }]);
    await openFile();
    expect(requests('open').map((r) => r.body.captcha)).toEqual([undefined, 'a person']);
  });
});

describe('answers that come too late', () => {
  it('an answer about a file that was closed meanwhile does not bring it back', async () => {
    const someone = await openFile();
    let answer = (_: [number, unknown]) => {};
    server.file = () => new Promise((resolve) => { answer = resolve; });
    await act(async () => { window.dispatchEvent(new Event('online')); });
    await someone.click(screen.getByRole('button', { name: 'Close file' }));
    await act(async () => { answer([200, { endsIn: 900, firm, file }]); });
    await title('Where is your file?');
    expect(document.body.textContent).not.toContain('are being checked');
    expect(sessionStorage.getItem('portal')).toBeNull();
  });

  it.each<[string, [number, unknown]]>([['the file', [200, { token: 'late', endsIn: 900, firm, file }]], ['a refusal', wrong as [number, unknown]]])('%s that was asked for before "Open another file" is not shown any more', async (_, late) => {
    sessionStorage.setItem('portal', JSON.stringify({ at: 'v4ub', caseId: 'V4UB-7K3M-92QD' }));
    let answer = (_: [number, unknown]) => {};
    server.open = () => new Promise((resolve) => { answer = resolve; });
    const someone = user();
    render(<PortalApp />);
    await title('Your file is hidden again');
    await someone.type(await phoneField(), '9825022001{Enter}');
    await someone.click(screen.getByRole('button', { name: 'Open another file' }));
    await act(async () => { answer(late); });
    await title('Where is your file?');
    expect(document.body.textContent).not.toMatch(/are being checked|V4UB-7K3M-92QD/);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(sessionStorage.getItem('portal')).toBeNull();
  });

  it('"Open another file" starts clean: what was wrong before is not said again', async () => {
    sessionStorage.setItem('portal', JSON.stringify({ at: 'v4ub', caseId: 'V4UB-7K3M-92QD' }));
    const someone = user();
    render(<PortalApp />);
    await title('Your file is hidden again');
    await someone.type(await phoneField(), '9825000000{Enter}');
    await screen.findByRole('alert');
    await someone.click(screen.getByRole('button', { name: 'Open another file' }));
    await title('Where is your file?');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('the page comes back with the Back button, as it was left', () => {
  const back = () => act(async () => { window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); });

  it('after its time ran out: hidden, before anything is asked', async () => {
    vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
    await openFile();
    vi.setSystemTime(Date.now() + 16 * 60_000); // the page slept, and its clock with it
    await back();
    await title('Your file is hidden again');
    expect(requests('file')).toEqual([]);
  });

  it('after the file was closed on a later page: closed, even without a connection', async () => {
    await openFile();
    sessionStorage.removeItem('portal');
    server.file = () => 'offline';
    await back();
    await title('Where is your file?');
    expect(document.body.textContent).not.toMatch(/are being checked|7K3M/);
  });

  it('after nothing happened: the file, and the newest news', async () => {
    await openFile();
    server.file = () => [200, { endsIn: 500, firm, file: { ...file, state: 'VERIFIED', done: 3 } }];
    await back();
    await title('Your documents are verified');
    expect(requests('file')).toHaveLength(1);
  });
});
