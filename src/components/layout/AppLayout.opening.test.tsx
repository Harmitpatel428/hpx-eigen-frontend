import { expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppLayout } from './AppLayout';

vi.mock('./Sidebar', () => ({ Sidebar: () => null }));
vi.mock('./TopBar', () => ({ TopBar: () => null }));

it('ends the opening frame for good, so that it cannot blink when someone signs out', () => {
  document.documentElement.setAttribute('data-opening', '');
  render(<MemoryRouter><AppLayout /></MemoryRouter>);
  expect(document.documentElement.hasAttribute('data-opening')).toBe(false);
});
