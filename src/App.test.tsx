import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { App } from './App';

vi.mock('./pages/ForgotPasswordPage', () => ({ ForgotPasswordPage: () => { throw new Error('secret detail of the program'); } }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('shows one clear page when a page breaks, with a way on and nothing technical', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  window.history.replaceState({}, '', '/forgot-password');
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'Something went wrong' })).toBeTruthy();
  expect(screen.getByRole('banner').querySelector('img')!.getAttribute('src')).toBe('/brand/hpx-lockup.png');
  expect(screen.getByRole('button', { name: 'Reload the page' })).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Go to the start' }).getAttribute('href')).toBe('/');
  expect(document.body.textContent).not.toMatch(/secret detail/);
});
