import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { LoginPage } from './LoginPage';
import { ForgotPasswordPage } from './ForgotPasswordPage';
import { firm, opened, serve } from '../account/testServer';
import { knownDevices, knownFirm, rememberDevice, rememberFirm } from '../auth/session';
import { tokenStorage } from '../auth/storage/tokenStorage';

const codeSent = (token = 'half') => [200, { success: true, data: { codeSent: true, token } }] as [number, unknown];
const wrongCode = (left: number) => refused(401, 'WRONG_CODE', { details: { fields: { code: `That code is not right. You have ${left} tries left.` } } });
const lacks = (...missing: string[]) => [200, { success: true, data: { missing, token: 'half', firm } }] as [number, unknown];
const refused = (status: number, code: string, more = {}) => [status, { code, message: `server says ${code}`, ...more }] as [number, unknown];
const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const press = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
let went: ReturnType<typeof vi.fn>;

const show = (state?: unknown) => render(
  <MemoryRouter initialEntries={[{ pathname: '/login', state }]}><Routes><Route path="/login" element={<LoginPage />} /><Route path="/forgot-password" element={<ForgotPasswordPage />} /></Routes></MemoryRouter>,
);
async function signIn(email = 'meera@v4ub.test', password = 'Rain-over-Pune-7') {
  if (email) await userEvent.type(field('Email'), email);
  if (password) await userEvent.type(field('Password'), password);
  await press('Sign in');
}

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); tokenStorage.clear();
  document.head.innerHTML = '<link rel="icon" type="image/svg+xml" href="/favicon.svg">';
  went = vi.fn(); vi.stubGlobal('location', { ...window.location, assign: went });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); delete (window as { turnstile?: unknown }).turnstile; });

describe('signing in', () => {
  it('opens the CRM at once and remembers the firm on this device', async () => {
    const sent = serve({ login: () => opened() });
    show();
    localStorage.setItem('hpx:active-department', 'someone-elses');
    await signIn(' Meera@V4UB.test ');
    expect(sent).toEqual([{ path: 'login', body: { email: 'meera@v4ub.test', password: 'Rain-over-Pune-7', asks: true, keep: false, devices: [] } }]);
    expect(went).toHaveBeenCalledWith('/overview');
    expect(tokenStorage.get()).toMatchObject({ accessToken: 'a', refreshToken: 'r', sessionId: 's', userId: 'u' });
    expect(localStorage.getItem('hpx:active-department')).toBeNull();
    expect(knownFirm()).toEqual({ name: 'V4UB Solutions', color: '#7F1D3A', logoUrl: null });
  });

  it('names what is missing and sends nothing', async () => {
    const sent = serve({ login: () => opened() });
    show();
    await signIn('', '');
    expect(field('Email').getAttribute('aria-invalid')).toBe('true');
    expect(field('Password').getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(field('Email'));
    expect(sent).toEqual([]);
  });

  it('says what the server says about wrong details, keeps the address, and lets the person try again', async () => {
    let tries = 0;
    serve({ login: () => (tries++ ? opened() : refused(401, 'INVALID_CREDENTIALS')) });
    show();
    await signIn();
    expect(screen.getByRole('alert').textContent).toBe('server says INVALID_CREDENTIALS');
    expect(field('Email').value).toBe('meera@v4ub.test');
    expect(went).not.toHaveBeenCalled();
    await press('Sign in');
    expect(went).toHaveBeenCalledTimes(1);
  });

  it('gives the time when there were too many tries', async () => {
    serve({ login: () => refused(429, 'TOO_MANY_ATTEMPTS', { details: { until: new Date(2026, 11, 24, 16, 35).toISOString() } }) });
    show();
    await signIn();
    expect(screen.getByRole('alert').textContent).toBe('Too many tries. Try again at 4:35 pm.');
  });

  it('takes the typed address along to a forgotten password', async () => {
    show();
    await userEvent.type(field('Email'), 'meera@v4ub.test');
    await userEvent.click(screen.getByRole('link', { name: 'Forgot password?' }));
    expect(screen.getByRole('heading', { name: 'Forgot your password?' })).toBeTruthy();
    expect(field('Email').value).toBe('meera@v4ub.test');
  });
});

describe('when the server wants to know whether it is a person', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'test-key');
    Object.assign(window, { turnstile: { render: (_: unknown, options: { callback(token: string): void }) => { setTimeout(() => options.callback('a person')); return 'w'; }, remove() {} } });
  });

  it('signing in goes on without another click', async () => {
    const sent = serve({ login: ({ captcha }) => (captcha ? opened() : refused(403, 'CAPTCHA_REQUIRED')) });
    show();
    await signIn();
    await vi.waitFor(() => expect(went).toHaveBeenCalledWith('/overview'));
    expect(sent.map(({ body }) => body.captcha)).toEqual([undefined, 'a person']);
  });

  it('so does a new link for an email that is not confirmed yet', async () => {
    serve({ login: () => refused(403, 'EMAIL_NOT_VERIFIED'), 'resend-verification': ({ captcha }) => (captcha ? [200, {}] : refused(403, 'CAPTCHA_REQUIRED')) });
    show();
    await signIn();
    await userEvent.click(await screen.findByRole('button', { name: 'Send a new link' }));
    expect(await screen.findByText(/A new link is on its way/)).toBeTruthy();
  });
});

describe('whose page it is', () => {
  const badge = () => screen.getByRole('banner').querySelector('img')!;

  it('HPX Eigen’s: the original badge in the corner, the original name and icon on the tab, the tagline beside the circle', () => {
    show();
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeTruthy();
    expect([badge().getAttribute('src'), badge().alt, badge().height]).toEqual(['/brand/hpx-lockup.png', 'HPX EIGEN', 26]);
    expect(document.title).toBe('HPX EIGEN CRM');
    expect([...document.head.querySelectorAll('link[rel="icon"]')].map((icon) => icon.getAttribute('href'))).toEqual(['/favicon.svg']);
    const side = screen.getByRole('complementary');
    expect(side.textContent).toContain('Relationship intelligence for the modern enterprise.');
    expect(side.querySelector('svg.seal')).toBeTruthy();
  });

  it('stays HPX Eigen’s on a device that knows a firm, which is only named, and can be forgotten', async () => {
    rememberFirm(firm);
    show();
    expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeTruthy();
    expect(screen.getByRole('main').textContent).toMatch(/^Welcome backV4UB Solutions/);
    expect(badge().getAttribute('src')).toBe('/brand/hpx-lockup.png');
    expect(screen.getByRole('banner').textContent).not.toMatch(/V4UB/);
    expect(document.title).toBe('HPX EIGEN CRM');
    expect(screen.queryByText(/New here/)).toBeNull();
    await press('Not your firm?');
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeTruthy();
    expect(screen.queryByText('V4UB Solutions')).toBeNull();
    expect(knownFirm()).toBeNull();
  });

  it('sends staff to their admin, never to the form that asks for a firm’s name', async () => {
    show();
    expect(screen.getByText('New here? Your firm’s admin sends you an invitation by email.')).toBeTruthy();
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/forgot-password']);
  });
});

describe('staying signed in', () => {
  it('is a choice nobody has made for the person, and is sent along', async () => {
    const sent = serve({ login: () => opened() });
    show();
    const box = screen.getByRole('checkbox', { name: 'Keep me signed in for 30 days' }) as HTMLInputElement;
    expect(box.checked).toBe(false);
    await userEvent.click(box);
    await signIn();
    expect(sent[0].body.keep).toBe(true);
  });
});

describe('the page after signing in', () => {
  const to = '/leads?stage=NEW#top';

  it.each([
    ['the one the person wanted, when nobody was signed in before', { to, for: 'anyone' }, to],
    ['the one where their own session ended', { to, for: 'u' }, to],
    ['never the one where someone else was', { to, for: 'somebody-else' }, '/overview'],
    ['the Overview when nothing was wanted', null, '/overview'],
    ['the Overview when the state is not ours', { to: { a: 1 }, for: 'anyone' }, '/overview'],
    ['never another website', { to: '//evil.test/x', for: 'anyone' }, '/overview'],
    ['never another website, spelled differently', { to: '/\\evil.test', for: 'anyone' }, '/overview'],
    ['never another website, behind a character that browsers drop', { to: '/\t/evil.test', for: 'anyone' }, '/overview'],
  ])('is %s', async (_, state, expected) => {
    serve({ login: () => opened() });
    show(state);
    await signIn();
    expect(went).toHaveBeenCalledWith(expected);
  });

  it('opens by itself when the person signs in on another tab, but not when that tab signs out', () => {
    show({ to, for: 'u' });
    const otherTab = (newValue: string | null) => act(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'auth:tokens', newValue })); });
    otherTab(null);
    expect(went).not.toHaveBeenCalled();
    tokenStorage.set({ accessToken: 'a', refreshToken: 'r', sessionId: 's', userId: 'u' });
    otherTab('the new session');
    expect(went).toHaveBeenCalledWith(to);
  });
});

describe('a new device', () => {
  const typeCode = async (code: string) => { await userEvent.type(field('Code'), code); await press('Sign in'); };

  it('asks for the code from the email, then opens the CRM and is known from then on', async () => {
    const sent = serve({ login: () => codeSent(), 'login/code': () => opened(200, { device: 'known-now' }) });
    show({ to: '/invoices', for: 'anyone' });
    await userEvent.click(screen.getByRole('checkbox'));
    await signIn();
    expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeTruthy();
    expect(screen.getByRole('main').textContent).toContain('We sent a 6-digit code to meera@v4ub.test. We ask once on every new device.');
    expect(document.activeElement).toBe(field('Code'));
    expect(field('Code').getAttribute('autocomplete')).toBe('one-time-code');
    expect(document.getElementById(field('Code').getAttribute('aria-describedby')!)!.textContent).toMatch(/6-digit code/);
    expect(tokenStorage.get()).toBeNull();
    await typeCode(' 482 913 ');
    expect(sent.at(-1)).toEqual({ path: 'login/code', body: { token: 'half', code: '482913', keep: true } });
    expect(went).toHaveBeenCalledWith('/invoices');
    expect(knownDevices()).toEqual(['known-now']);
    expect(sessionStorage).toHaveLength(0);
  });

  it('shows what it was told last time, so that the server does not ask again', async () => {
    rememberDevice('u', 'known');
    rememberDevice('someone-else', 'theirs');
    const sent = serve({ login: () => opened() });
    show();
    await signIn();
    expect(sent[0].body.devices).toEqual(['known', 'theirs']);
  });

  it('sends nothing that is not six digits', async () => {
    const sent = serve({ login: () => codeSent() });
    show();
    await signIn();
    for (const typed of ['', '12345', 'abcdef']) {
      if (typed) await userEvent.type(field('Code'), typed);
      await press('Sign in');
      expect(screen.getByText('Enter the 6 digits from the email.')).toBeTruthy();
      expect(field('Code').getAttribute('aria-invalid')).toBe('true');
      await userEvent.clear(field('Code'));
    }
    expect(sent.map((s) => s.path)).toEqual(['login']);
  });

  it('says how many tries are left and empties the field for the next one', async () => {
    serve({ login: () => codeSent(), 'login/code': () => wrongCode(4) });
    show();
    await signIn();
    await typeCode('111111');
    expect(await screen.findByText('That code is not right. You have 4 tries left.')).toBeTruthy();
    expect(field('Code').value).toBe('');
    expect(document.activeElement).toBe(field('Code'));
    expect(went).not.toHaveBeenCalled();
  });

  it('goes back to the filled-in form when the code is worthless, and says why', async () => {
    serve({ login: () => codeSent(), 'login/code': () => refused(401, 'CODE_GONE') });
    show();
    await signIn();
    await typeCode('111111');
    expect((await screen.findByRole('alert')).textContent).toBe('server says CODE_GONE');
    expect([field('Email').value, field('Password').value]).toEqual(['meera@v4ub.test', 'Rain-over-Pune-7']);
    expect(sessionStorage).toHaveLength(0);
  });

  it('keeps what was typed when the connection drops', async () => {
    serve({ login: () => codeSent(), 'login/code': () => 'offline' });
    show();
    await signIn();
    await typeCode('482913');
    expect((await screen.findByRole('alert')).textContent).toMatch(/No connection/);
    expect(field('Code').value).toBe('482913');
  });

  it('gets a new code on request; the old one is no longer used', async () => {
    let letters = 0;
    const sent = serve({ login: () => codeSent(`half-${++letters}`), 'login/code': () => opened() });
    show();
    await signIn();
    await userEvent.type(field('Code'), '111');
    await press('Send a new code');
    expect((await screen.findByRole('status')).textContent).toBe('A new code is on its way.');
    expect(field('Code').value).toBe('');
    expect(sent[1]).toEqual(sent[0]);
    await typeCode('482913');
    expect(sent.at(-1)!.body.token).toBe('half-2');
  });

  it('offers another letter after half a minute, in case the second did not arrive either', async () => {
    serve({ login: () => codeSent() });
    show();
    await signIn();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await press('Send a new code');
      await screen.findByText('A new code is on its way.');
      await act(() => vi.advanceTimersByTimeAsync(31_000));
      expect(screen.getByRole('button', { name: 'Send a new code' })).toBeTruthy();
    } finally { vi.useRealTimers(); }
  });

  it('says so when the letter could not be sent, first or second', async () => {
    let letters = 0;
    serve({ login: () => (++letters === 2 ? codeSent() : refused(503, 'LETTER_NOT_SENT')) });
    show();
    await signIn();
    expect(screen.getByRole('alert').textContent).toBe('server says LETTER_NOT_SENT');
    await press('Sign in');
    await press('Send a new code');
    expect((await screen.findByRole('alert')).textContent).toBe('server says LETTER_NOT_SENT');
    expect(screen.getByRole('button', { name: 'Send a new code' })).toBeTruthy();
  });

  it.each([['the password was changed', 'INVALID_CREDENTIALS'], ['the account was closed', 'ACCOUNT_DISABLED']])('goes back to the form when %s before the new code', async (_, code) => {
    let letters = 0;
    serve({ login: () => (letters++ ? refused(401, code) : codeSent()) });
    show();
    await signIn();
    await press('Send a new code');
    expect((await screen.findByRole('alert')).textContent).toBe(`server says ${code}`);
    expect(field('Email').value).toBe('meera@v4ub.test');
  });

  it('lets someone start over with another address, and leaves the old trouble behind', async () => {
    serve({ login: () => codeSent(), 'login/code': () => 'offline' });
    show();
    await signIn();
    await typeCode('482913');
    await screen.findByRole('alert');
    await press('Use another email');
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeTruthy();
    expect([field('Email').value, field('Password').value]).toEqual(['', '']);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(sessionStorage).toHaveLength(0);
  });

  it('still waits for the code when the phone dropped the page while its owner read the email', async () => {
    const sent = serve({ login: () => codeSent(), 'login/code': () => opened() });
    show();
    await userEvent.click(screen.getByRole('checkbox'));
    await signIn();
    expect(JSON.stringify(sessionStorage)).not.toContain('Rain-over-Pune-7'); // the password is never kept
    cleanup();
    show();
    expect(screen.getByRole('heading', { name: 'Check your email' })).toBeTruthy();
    expect(screen.getByRole('main').textContent).toContain('meera@v4ub.test');
    await typeCode('482913');
    expect(sent.at(-1)!.body).toEqual({ token: 'half', code: '482913', keep: true });
  });

  it('needs the password again for a new code after that, and forgets a step older than its code', async () => {
    const sent = serve({ login: () => codeSent() });
    show();
    await signIn();
    cleanup();
    show();
    await press('Send a new code');
    expect((await screen.findByRole('alert')).textContent).toBe('Enter your password again to get a new code.');
    expect([field('Email').value, field('Password').value]).toEqual(['meera@v4ub.test', '']);
    expect(sent).toHaveLength(1);

    await signIn('');
    cleanup();
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 11 * 60_000);
    try { show(); expect(screen.getByRole('heading', { name: 'Sign in' })).toBeTruthy(); } finally { vi.restoreAllMocks(); }
  });

  it('asks for missing details after the code', async () => {
    const sent = serve({ login: () => codeSent(), 'login/code': () => lacks('age'), 'complete-details': () => opened() });
    show();
    await signIn();
    await typeCode('482913');
    await userEvent.type(await screen.findByLabelText('Age'), '34');
    await press('Continue');
    expect(sent.at(-1)).toEqual({ path: 'complete-details', body: { token: 'half', age: 34 } });
    expect(went).toHaveBeenCalledWith('/overview');
  });
});

describe('a password that fits several firms', () => {
  const choice = (...names: string[]) => [200, { success: true, data: { firms: names.map((name, i) => ({ id: `u${i}`, name, token: `for ${name}`, device: `proof ${i}`, lastSignedIn: i ? null : new Date(2026, 11, 24, 15).toISOString() })) } }] as [number, unknown];
  const two = () => choice('HPX Tech', 'Second Firm');

  it('asks which one, says when each was used last, and one press opens it', async () => {
    const sent = serve({ login: two, 'login/firm': () => opened() });
    show();
    await signIn(' Meera@V4UB.test ');
    const heading = await screen.findByRole('heading', { name: 'Which firm?' });
    expect(document.activeElement).toBe(heading);
    expect(document.querySelector('#lead')!.textContent).toBe('meera@v4ub.test has an account in two firms.');
    expect(screen.getAllByRole('listitem').map((item) => item.querySelector('button')!.textContent)).toEqual(['HPX TechLast signed in 24/12/2026', 'Second FirmNot signed in yet']);
    expect(went).not.toHaveBeenCalled();
    await press(/Second Firm/);
    expect(sent.at(-1)).toEqual({ path: 'login/firm', body: { token: 'for Second Firm' } });
    expect(went).toHaveBeenCalledWith('/overview');
  });

  it('asks after the code, and never needs a code for either firm on this device again', async () => {
    serve({ login: () => codeSent(), 'login/code': () => choice('A', 'B', 'C', 'D', 'E'), 'login/firm': () => opened() });
    show();
    await signIn();
    await userEvent.type(await screen.findByLabelText('Code'), '482913');
    await press('Sign in');
    expect(await screen.findByText(/has an account in five firms/)).toBeTruthy();
    expect(knownDevices()).toEqual(['proof 0', 'proof 1', 'proof 2', 'proof 3', 'proof 4']);
    expect(sessionStorage.length).toBe(0);
  });

  it('asks for a missing detail after the choice', async () => {
    const sent = serve({ login: two, 'login/firm': () => lacks('age'), 'complete-details': () => opened() });
    show();
    await signIn();
    await press(/HPX Tech/);
    await userEvent.type(await screen.findByLabelText('Age'), '34');
    await press('Continue');
    expect(sent.at(-1)).toEqual({ path: 'complete-details', body: { token: 'half', age: 34 } });
    expect(went).toHaveBeenCalledWith('/overview');
  });

  it('keeps the list when one firm is closed or the line is down, so that the other one can be chosen', async () => {
    let tries = 0;
    serve({ login: two, 'login/firm': () => [refused(403, 'FIRM_CLOSED'), 'offline' as const, opened()][tries++] });
    show();
    await signIn();
    await press(/Second Firm/);
    expect((await screen.findByRole('alert')).textContent).toBe('server says FIRM_CLOSED');
    await press(/HPX Tech/);
    await press(/HPX Tech/);
    expect(went).toHaveBeenCalledWith('/overview');
  });

  it('starts again when the choice took too long, and for another email', async () => {
    serve({ login: two, 'login/firm': () => refused(401, 'AUTHENTICATION_FAILED') });
    show();
    await signIn();
    await press(/HPX Tech/);
    expect((await screen.findByRole('alert')).textContent).toBe('That took longer than ten minutes. Sign in again.');
    expect(field('Email').value).toBe('meera@v4ub.test');
    await signIn('', '');
    await press('Use another email');
    expect([field('Email').value, field('Password').value]).toEqual(['', '']);
  });
});

describe('an address that was never confirmed', () => {
  it('explains it and sends a new link on request', async () => {
    const sent = serve({ login: () => refused(403, 'EMAIL_NOT_VERIFIED'), 'resend-verification': () => [200, { message: 'same for all' }] });
    show();
    await signIn();
    expect(await screen.findByRole('heading', { name: 'Confirm your email first' })).toBeTruthy();
    await press('Send a new link');
    expect(sent.at(-1)).toEqual({ path: 'resend-verification', body: { email: 'meera@v4ub.test' } });
    expect((await screen.findByRole('status')).textContent).toMatch(/on its way/);
    await press('Back to sign in');
    expect(field('Email').value).toBe('meera@v4ub.test');
  });
});

describe('an account that lacks a detail', () => {
  it('asks once, and only for what is missing', async () => {
    const sent = serve({ login: () => lacks('phone', 'age'), 'complete-details': () => opened() });
    show();
    await signIn();
    expect(await screen.findByRole('heading', { name: 'Two details are missing' })).toBeTruthy();
    expect(screen.queryByLabelText('Your name')).toBeNull();
    expect(screen.getByRole('main').textContent).toMatch(/V4UB Solutions needs them from everyone/); // shown, never a field
    expect(screen.queryByLabelText('Company name')).toBeNull();
    await userEvent.type(field('Phone'), '98250 10001');
    await userEvent.type(field('Age'), '34');
    await press('Continue');
    expect(sent.at(-1)).toEqual({ path: 'complete-details', body: { token: 'half', phone: '+919825010001', age: 34 } });
    expect(went).toHaveBeenCalledWith('/overview');
  });

  it('lets nobody on without them', async () => {
    const sent = serve({ login: () => lacks('name', 'phone', 'age'), 'complete-details': () => opened() });
    show();
    await signIn();
    await userEvent.type(await screen.findByLabelText('Age'), '17');
    await press('Continue');
    for (const name of ['Your name', 'Phone', 'Age']) expect(field(name).getAttribute('aria-invalid')).toBe('true');
    expect(sent.map((s) => s.path)).toEqual(['login']);
    expect(tokenStorage.get()).toBeNull();
  });

  it('goes back to sign-in when the person took longer than ten minutes', async () => {
    serve({ login: () => lacks('age'), 'complete-details': () => refused(401, 'AUTHENTICATION_FAILED') });
    show();
    await signIn();
    expect(await screen.findByRole('heading', { name: 'One detail is missing' })).toBeTruthy();
    expect(screen.getByRole('main').textContent).toMatch(/V4UB Solutions needs it from everyone/);
    await userEvent.type(field('Age'), '34');
    await press('Continue');
    expect((await screen.findByRole('alert')).textContent).toMatch(/Sign in again/);
    expect(field('Email').value).toBe('meera@v4ub.test');
  });
});
