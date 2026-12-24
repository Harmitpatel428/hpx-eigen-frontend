import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { LoginPage } from './LoginPage';
import { ForgotPasswordPage } from './ForgotPasswordPage';
import { firm, opened, serve } from '../account/testServer';
import { knownFirm, rememberFirm } from '../auth/session';
import { tokenStorage } from '../auth/storage/tokenStorage';

const lacks = (...missing: string[]) => [200, { success: true, data: { missing, token: 'half', firm } }] as [number, unknown];
const refused = (status: number, code: string, more = {}) => [status, { code, message: `server says ${code}`, ...more }] as [number, unknown];
const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const press = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
let went: ReturnType<typeof vi.fn>;

const show = () => render(
  <MemoryRouter initialEntries={['/login']}><Routes><Route path="/login" element={<LoginPage />} /><Route path="/forgot-password" element={<ForgotPasswordPage />} /></Routes></MemoryRouter>,
);
async function signIn(email = 'meera@v4ub.test', password = 'Rain-over-Pune-7') {
  if (email) await userEvent.type(field('Email'), email);
  if (password) await userEvent.type(field('Password'), password);
  await press('Sign in');
}

beforeEach(() => {
  localStorage.clear(); tokenStorage.clear();
  went = vi.fn(); vi.stubGlobal('location', { ...window.location, assign: went });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('signing in', () => {
  it('opens the CRM at once and remembers the firm on this device', async () => {
    const sent = serve({ login: () => opened() });
    show();
    localStorage.setItem('hpx:active-department', 'someone-elses');
    await signIn(' Meera@V4UB.test ');
    expect(sent).toEqual([{ path: 'login', body: { email: 'meera@v4ub.test', password: 'Rain-over-Pune-7', asks: true } }]);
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

describe('a device that knows the firm', () => {
  it('leads with the firm, and can forget it', async () => {
    rememberFirm(firm);
    show();
    expect(screen.getByRole('heading', { name: 'Sign in to V4UB Solutions' })).toBeTruthy();
    expect(screen.getByRole('banner').textContent).not.toMatch(/HPX/);
    await press('Not V4UB Solutions?');
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeTruthy();
    expect(knownFirm()).toBeNull();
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
    expect(screen.getByRole('banner').textContent).toMatch(/V4UB Solutions$/); // shown, never a field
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
    await userEvent.type(field('Age'), '34');
    await press('Continue');
    expect((await screen.findByRole('alert')).textContent).toMatch(/Sign in again/);
    expect(field('Email').value).toBe('meera@v4ub.test');
  });
});
