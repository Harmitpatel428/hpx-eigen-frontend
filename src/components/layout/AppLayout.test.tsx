import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { AppLayout } from './AppLayout';

const firm = { name: 'V4UB Solutions', color: null, logoUrl: null };
vi.mock('../../auth/context/AuthContext', () => ({ useAuth: () => ({ user: { firm } }) }));
vi.mock('./Sidebar', () => ({ Sidebar: () => <Link to="/recycle-bin">Recycle Bin</Link> }));
vi.mock('./TopBar', () => ({ TopBar: () => null }));

const tab = () => [document.title, ...[...document.head.querySelectorAll('link[rel="icon"]')].map((link) => link.getAttribute('href'))];

it('the browser tab stays HPX Eigen’s on every CRM page, whichever firm is signed in', async () => {
  document.head.innerHTML = '<title>HPX EIGEN CRM</title><link rel="icon" href="/favicon.svg">';
  render(<MemoryRouter initialEntries={['/leads?new=1']}><Routes><Route element={<AppLayout />}><Route path="*" element={null} /></Route></Routes></MemoryRouter>);
  expect(tab()).toEqual(['HPX EIGEN CRM', '/favicon.svg']);
  await userEvent.click(screen.getByText('Recycle Bin'));
  expect(tab()).toEqual(['HPX EIGEN CRM', '/favicon.svg']);
});
