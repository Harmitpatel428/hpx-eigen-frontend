import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AcceptInvitePage } from './AcceptInvitePage';
import { firm, opened, serve } from '../account/testServer';
import { tokenStorage } from '../auth/storage/tokenStorage';

const invited = (more = {}) => [200, { email: 'r***@v4ub.test', roleName: 'Sales Executive', expiresAt: '2027-01-01T00:00:00Z', userExists: false, firm, ...more }] as [number, unknown];
const show = (at = '/accept-invite?token=abc') => render(<MemoryRouter initialEntries={[at]}><AcceptInvitePage /></MemoryRouter>);
const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
let went: ReturnType<typeof vi.fn>;
beforeEach(() => { localStorage.clear(); tokenStorage.clear(); went = vi.fn(); vi.stubGlobal('location', { ...window.location, assign: went }); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('joins the firm that invited: its name is shown and cannot be typed', async () => {
  const sent = serve({ 'invite/abc': () => invited(), 'accept-invite': () => opened() });
  show();
  expect(await screen.findByRole('heading', { name: 'Join V4UB Solutions' })).toBeTruthy();
  expect(screen.getByText(/Sales Executive/)).toBeTruthy();
  expect(screen.queryByLabelText('Company name')).toBeNull();
  for (const [name, text] of Object.entries({ 'Your name': 'Rohan Shah', Phone: '98250 10002', Age: '27', Password: 'Rain-over-Pune-7' })) await userEvent.type(field(name), text);
  await userEvent.click(screen.getByRole('button', { name: 'Join V4UB Solutions' }));
  expect(sent.at(-1)).toEqual({ path: 'accept-invite', body: { token: 'abc', name: 'Rohan Shah', phone: '+919825010002', age: 27, password: 'Rain-over-Pune-7' } });
  expect(tokenStorage.get()?.accessToken).toBe('a');
  expect(went).toHaveBeenCalledWith('/overview');
});

it('is HPX Eigen’s page, and the firm stands beside it', async () => {
  serve({ 'invite/abc': () => invited() });
  show();
  await screen.findByRole('heading', { name: 'Join V4UB Solutions' });
  expect(screen.getByRole('banner').querySelector('img')!.getAttribute('src')).toBe('/brand/hpx-lockup.png');
  expect(screen.getByRole('banner').textContent).toBe('');
  expect(document.title).toBe('HPX EIGEN CRM');
  expect(screen.getByRole('complementary').textContent).toMatch(/V4UB Solutions$/);
});

it('lets nobody in without all details and a strong password', async () => {
  const sent = serve({ 'invite/abc': () => invited(), 'accept-invite': () => opened() });
  show();
  await userEvent.type(await screen.findByLabelText('Your name'), 'Rohan Shah');
  await userEvent.type(field('Password'), 'Rohan-in-Pune-77');
  await userEvent.click(screen.getByRole('button', { name: 'Join V4UB Solutions' }));
  for (const name of ['Age', 'Phone', 'Password']) expect(field(name).getAttribute('aria-invalid')).toBe('true');
  expect(document.activeElement).toBe(field('Age'));
  expect(sent.map((s) => s.path)).toEqual(['invite/abc']);
});

it('asks an existing colleague only to accept', async () => {
  const sent = serve({ 'invite/abc': () => invited({ userExists: true }), 'accept-invite': () => opened() });
  show();
  await userEvent.click(await screen.findByRole('button', { name: 'Accept' }));
  expect(screen.queryByLabelText('Password')).toBeNull();
  expect(sent.at(-1)).toEqual({ path: 'accept-invite', body: { token: 'abc' } });
});

it.each([
  ['INVITATION_EXPIRED', 'This invitation has run out', /Ask .* for a new one/],
  ['INVITATION_REVOKED', 'This invitation was withdrawn', /Ask/],
  ['INVITATION_ALREADY_ACCEPTED', 'This invitation was used already', /Sign in with the password/],
  ['INVITATION_NOT_FOUND', 'We do not know this invitation', /whole link/],
])('explains a dead link: %s', async (code, title, lead) => {
  serve({ 'invite/abc': () => [410, { code, message: 'x' }] });
  show();
  expect(await screen.findByRole('heading', { name: title })).toBeTruthy();
  expect(screen.getByText(lead)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/login');
});

it('says so when the invitation was used while the form was open', async () => {
  serve({ 'invite/abc': () => invited({ userExists: true }), 'accept-invite': () => [409, { code: 'INVITATION_ALREADY_ACCEPTED', message: 'x' }] });
  show();
  await userEvent.click(await screen.findByRole('button', { name: 'Accept' }));
  expect(await screen.findByRole('heading', { name: 'This invitation was used already' })).toBeTruthy();
});

it('can try again after a lost connection, and treats a link without its code as unknown', async () => {
  let up = false;
  serve({ 'invite/abc': () => (up ? invited() : 'offline') });
  show();
  const again = await screen.findByRole('button', { name: 'Try again' });
  up = true;
  await userEvent.click(again);
  expect(await screen.findByRole('heading', { name: 'Join V4UB Solutions' })).toBeTruthy();
  cleanup();
  show('/accept-invite');
  expect(screen.getByRole('heading', { name: 'We do not know this invitation' })).toBeTruthy();
});
