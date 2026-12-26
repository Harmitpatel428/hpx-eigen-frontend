import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ForgotPasswordPage } from './ForgotPasswordPage';
import { ResetPasswordPage } from './ResetPasswordPage';
import { VerifyEmailPage } from './VerifyEmailPage';
import { serve } from '../account/testServer';
import { knownDevices, rememberFirm } from '../auth/session';

const at = (path: string, page: React.ReactNode) => render(<MemoryRouter initialEntries={[path]}>{page}</MemoryRouter>);
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));
afterEach(cleanup);

it.each([
  ['/forgot-password', <ForgotPasswordPage />, 'Forgot your password?'],
  ['/reset-password?token=abc', <ResetPasswordPage />, 'Choose a new password'],
  ['/verify-email?token=abc', <VerifyEmailPage />, 'Your email is confirmed'],
])('%s is HPX Eigen’s page and guesses no firm, because one address can have several', async (path, page, title) => {
  rememberFirm({ name: 'V4UB Solutions', color: '#1F4E5F', logoUrl: null });
  serve({ 'verify-email': () => [200, { success: true }] });
  at(path, page);
  await screen.findByRole('heading', { name: title });
  expect(screen.getByRole('banner').querySelector('img')!.getAttribute('src')).toBe('/brand/hpx-lockup.png');
  expect(document.title).toBe('HPX EIGEN CRM');
  expect(document.body.textContent).not.toMatch(/V4UB/);
});

describe('a forgotten password', () => {
  it('says the same whether the address is known or not, and for how long the link works', async () => {
    const sent = serve({ 'forgot-password': () => [200, { message: 'same for all' }] });
    at('/forgot-password', <ForgotPasswordPage />);
    await userEvent.type(screen.getByLabelText('Email'), 'Meera@v4ub.test');
    await press('Send the link');
    expect(await screen.findByRole('heading', { name: 'Check your inbox' })).toBeTruthy();
    expect(screen.getByText(/If/).textContent).toBe('If meera@v4ub.test has an account, a link is on its way. It works for 15 minutes.');
    await press('Send again');
    expect(sent.map((s) => s.body)).toEqual([{ email: 'meera@v4ub.test' }, { email: 'meera@v4ub.test' }]);
    expect(screen.getByRole('status').textContent).toMatch(/Sent again/);
  });

  it('refuses an address that cannot be one, and says so when nothing was sent', async () => {
    const sent = serve({ 'forgot-password': () => 'offline' });
    at('/forgot-password', <ForgotPasswordPage />);
    await userEvent.type(screen.getByLabelText('Email'), 'meera');
    await press('Send the link');
    expect(sent).toEqual([]);
    await userEvent.type(screen.getByLabelText('Email'), '@v4ub.test');
    await press('Send the link');
    expect(screen.getByRole('alert').textContent).toMatch(/No connection/);
    expect(screen.queryByText('Check your inbox')).toBeNull();
  });
});

describe('the link in the letter', () => {
  it('sets a strong password, then sends the person to sign in', async () => {
    const sent = serve({ 'reset-password': () => [200, { message: 'ok' }] });
    at('/reset-password?token=abc', <ResetPasswordPage />);
    await userEvent.type(screen.getByLabelText('New password'), 'short');
    await press('Save password');
    expect(screen.getByText(/at least 12/)).toBeTruthy();
    expect(sent).toEqual([]);
    await userEvent.clear(screen.getByLabelText('New password'));
    await userEvent.type(screen.getByLabelText('New password'), 'Rain-over-Pune-7');
    await press('Save password');
    expect(await screen.findByRole('heading', { name: 'Your password is changed' })).toBeTruthy();
    expect(sent).toEqual([{ path: 'reset-password', body: { token: 'abc', newPassword: 'Rain-over-Pune-7' } }]);
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/login');
  });

  it('keeps this device known, so that signing in with the new password needs no code', async () => {
    localStorage.clear();
    serve({ 'reset-password': () => [200, { message: 'ok', user: { id: 'u' }, device: 'known-now' }] });
    at('/reset-password?token=abc', <ResetPasswordPage />);
    await userEvent.type(screen.getByLabelText('New password'), 'Rain-over-Pune-7');
    await press('Save password');
    await screen.findByRole('heading', { name: 'Your password is changed' });
    expect(knownDevices()).toEqual(['known-now']);
  });

  it('shows the server’s own reason beside the password', async () => {
    serve({ 'reset-password': () => [400, { code: 'VALIDATION_ERROR', message: 'x', details: { fields: { password: 'Leave out your name.' } } }] });
    at('/reset-password?token=abc', <ResetPasswordPage />);
    await userEvent.type(screen.getByLabelText('New password'), 'Rain-over-Pune-7');
    await press('Save password');
    expect(await screen.findByText('Leave out your name.')).toBeTruthy();
    expect(screen.getByLabelText('New password').getAttribute('aria-invalid')).toBe('true');
  });

  it.each([['used or too old', '?token=abc'], ['without its code', '']])('offers a new one when it is %s', async (_, query) => {
    serve({ 'reset-password': () => [400, { code: 'INVALID_TOKEN', message: 'x' }] });
    at(`/reset-password${query}`, <ResetPasswordPage />);
    if (query) { await userEvent.type(screen.getByLabelText('New password'), 'Rain-over-Pune-7'); await press('Save password'); }
    expect(await screen.findByRole('heading', { name: 'This link has run out' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Get a new link' }).getAttribute('href')).toBe('/forgot-password');
  });
});

describe('an older letter that confirms an address', () => {
  it('confirms it and goes on to sign-in', async () => {
    const sent = serve({ 'verify-email': () => [200, { success: true, data: { email: 'meera@v4ub.test' } }] });
    at('/verify-email?token=abc', <VerifyEmailPage />);
    expect(await screen.findByRole('heading', { name: 'Your email is confirmed' })).toBeTruthy();
    expect(sent).toEqual([{ path: 'verify-email', body: { token: 'abc' } }]);
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/login');
  });

  it('explains a link that has run out', async () => {
    serve({ 'verify-email': () => [400, { code: 'INVALID_TOKEN', message: 'x' }] });
    at('/verify-email?token=abc', <VerifyEmailPage />);
    expect(await screen.findByRole('heading', { name: 'This link has run out' })).toBeTruthy();
    expect(screen.getByText(/we offer you a new one/)).toBeTruthy();
  });
});
