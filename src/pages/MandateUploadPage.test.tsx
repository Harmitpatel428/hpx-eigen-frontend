import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MandateUploadPage } from './MandateUploadPage';

afterEach(cleanup);

it('carries HPX Eigen’s mark and name like the Client Portal, names no firm, and keeps the token out of the address', () => {
  window.history.replaceState({}, '', '/mandate/upload?token=secret');
  render(<MandateUploadPage />);
  const corner = screen.getByRole('banner');
  expect(corner.querySelector('img')!.getAttribute('src')).toBe('/brand/hpx-mark.png');
  expect(corner.textContent!.replace(/\s/g, ' ')).toBe('HPX EIGEN CRM');
  expect(screen.getByRole('heading', { name: 'Upload your document' })).toBeTruthy();
  expect(window.location.search).toBe('');
});
