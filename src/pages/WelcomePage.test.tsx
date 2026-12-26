import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { WelcomePage } from './WelcomePage';
import { serve } from '../account/testServer';
import { tokenStorage } from '../auth/storage/tokenStorage';

vi.hoisted(() => { document.head.innerHTML = '<link rel="icon" type="image/svg+xml" href="/favicon.svg">'; }); // as index.html says

const link = () => [200, { companyName: 'V4UB Solutions', name: 'Meera Nair', email: 'meera@v4ub.test', color: '#7F1D3A' }] as [number, unknown];
const firm = { name: 'V4UB Solutions', color: '#7F1D3A', logoUrl: null, portalUrl: '/p/v4ub-solutions', held: false };
const opened = (more = {}) => [201, { success: true, data: { accessToken: 'a', refreshToken: 'r', sessionId: 's', user: { id: 'u' }, firm: { ...firm, ...more } } }] as [number, unknown];
const show = (at = '/welcome?token=abc') => render(<MemoryRouter initialEntries={[at]}><WelcomePage /></MemoryRouter>);
async function choose(password = 'Rain-over-Pune-7') {
  await userEvent.type(await screen.findByLabelText('Password'), password);
  await userEvent.click(screen.getByRole('button', { name: 'Open V4UB Solutions' }));
}

beforeEach(() => { sessionStorage.clear(); localStorage.clear(); tokenStorage.clear(); });
afterEach(cleanup);

it('opening the link changes nothing: only the chosen password opens the firm', async () => {
  const sent = serve({ 'signup/link': link, 'signup/finish': () => opened() });
  sessionStorage.setItem('hpx:signup', '{"companyName":"V4UB Solutions"}');
  show();
  await screen.findByText(/meera@v4ub\.test/);
  expect(sent.map((s) => s.path)).toEqual(['signup/link']);
  await choose();
  expect(await screen.findByRole('heading', { name: 'V4UB Solutions is open' })).toBeTruthy();
  expect(sent.at(-1)).toEqual({ path: 'signup/finish', body: { token: 'abc', password: 'Rain-over-Pune-7' } });
  expect(tokenStorage.get()).toMatchObject({ accessToken: 'a', refreshToken: 'r', sessionId: 's', userId: 'u' });
  expect(sessionStorage.getItem('hpx:signup')).toBeNull();
});

it('is HPX Eigen’s page on every step: the firm stands beside it, never in its corner or on the tab', async () => {
  serve({ 'signup/link': link, 'signup/finish': () => opened() });
  show();
  const seen = () => [screen.getByRole('banner').querySelector('img')?.getAttribute('src'), screen.getByRole('banner').textContent, document.title, ...[...document.head.querySelectorAll('link[rel="icon"]')].map((icon) => icon.getAttribute('href'))];
  const ours = ['/brand/hpx-lockup.png', '', 'HPX EIGEN CRM', '/favicon.svg'];
  await screen.findByLabelText('Password');
  expect(seen()).toEqual(ours);
  expect(screen.getByRole('complementary').textContent).toContain('V4UB Solutions');
  await choose();
  await screen.findByRole('heading', { name: 'V4UB Solutions is open' });
  expect(seen()).toEqual(ours);
  expect(screen.getByRole('complementary').textContent).toContain('V4UB Solutions');
});

it('ends with the portal address and one useful action, not a tour', async () => {
  serve({ 'signup/link': link, 'signup/finish': () => opened() });
  show();
  await choose();
  expect((await screen.findByRole('link', { name: /p\/v4ub-solutions/ })).getAttribute('href')).toMatch(/\/p\/v4ub-solutions$/);
  expect(screen.getByRole('link', { name: 'Add your first client' }).getAttribute('href')).toBe('/leads?new=1');
});

it('says so when the name waits for a check, and offers no portal address', async () => {
  serve({ 'signup/link': link, 'signup/finish': () => opened({ held: true, portalUrl: null }) });
  show();
  await choose();
  expect(await screen.findByText(/We are checking the firm.s name/)).toBeTruthy();
  expect(screen.queryByRole('link', { name: /\/p\// })).toBeNull();
});

it('copies the portal address', async () => {
  const user = userEvent.setup();
  serve({ 'signup/link': link, 'signup/finish': () => opened() });
  show();
  await choose();
  await user.click(await screen.findByRole('button', { name: 'Copy' }));
  expect(await navigator.clipboard.readText()).toBe(`${location.origin}/p/v4ub-solutions`);
  expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy();
});

it.each([
  ['a weak password', 'password', /at least 12/],
  ['a password that contains the name', 'Meera-in-Pune-77', /your name or email/],
])('refuses %s before sending it', async (_, password, message) => {
  const sent = serve({ 'signup/link': link, 'signup/finish': () => opened() });
  show();
  await choose(password);
  expect(screen.getByText(message)).toBeTruthy();
  expect(sent).toHaveLength(1);
});

describe('a link that does not work', () => {
  it('has run out: start again', async () => {
    serve({ 'signup/link': () => [410, { code: 'LINK_EXPIRED', message: 'x' }] });
    show();
    expect(await screen.findByRole('heading', { name: 'This link has run out' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Start again' }).getAttribute('href')).toBe('/signup');
    expect([screen.getByRole('banner').querySelector('img')!.alt, document.title]).toEqual(['HPX EIGEN', 'HPX EIGEN CRM']);
  });
  it('was used: sign in', async () => {
    serve({ 'signup/link': () => [409, { code: 'LINK_USED', message: 'x' }] });
    show();
    expect(await screen.findByRole('heading', { name: 'This link was used already' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/login');
  });
  it('is no link at all', async () => {
    const sent = serve({});
    show('/welcome');
    expect(await screen.findByRole('heading', { name: 'This link has run out' })).toBeTruthy();
    expect(sent).toEqual([]);
  });
  it('offline: tries again on a click', async () => {
    let online = false;
    serve({ 'signup/link': () => (online ? link() : 'offline') });
    show();
    await screen.findByText(/No connection/);
    online = true;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByLabelText('Password')).toBeTruthy();
  });
});
