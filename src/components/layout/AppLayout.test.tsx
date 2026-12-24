import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { AppLayout } from './AppLayout';

const firm = { name: 'V4UB Solutions', color: null, logoUrl: null };
vi.mock('../../auth/context/AuthContext', () => ({ useAuth: () => ({ user: { firm } }) }));
vi.mock('./Sidebar', () => ({ Sidebar: () => <Link to="/recycle-bin">Recycle Bin</Link> }));
vi.mock('./TopBar', () => ({ TopBar: () => null }));

it('the browser tab says which page of which firm is open', async () => {
  render(<MemoryRouter initialEntries={['/leads?new=1']}><Routes><Route element={<AppLayout />}><Route path="*" element={null} /></Route></Routes></MemoryRouter>);
  expect(document.title).toBe('Leads · V4UB Solutions');
  await userEvent.click(screen.getByText('Recycle Bin'));
  expect(document.title).toBe('Recycle bin · V4UB Solutions');
});
