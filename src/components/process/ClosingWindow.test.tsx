import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ClosingWindow } from './ClosingWindow';

vi.mock('./ClosingWindows', () => { throw new Error('Failed to fetch dynamically imported module'); });

it('the window cannot be fetched (a new version came out meanwhile): only the window says so, the page stays', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const onClose = vi.fn(), nothing = vi.fn();
  render(<><p>The list</p><ClosingWindow what="check" part={{ selectionId: 's1', name: 'Interest', received: 0, total: 0 }} cal={{ safety: { suggested: 5, minimum: 3 }, today: '2027-01-18', workingWeekdays: [1], holidays: [] }} onClose={onClose} onStale={nothing} onDone={nothing} /></>);
  expect(screen.getByRole('dialog')).toBeTruthy(); // something answers the press at once
  expect(await screen.findByText('This window could not open. Reload the page and try again.')).toBeTruthy();
  expect(screen.getByText('The list')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Close modal' }));
  expect(onClose).toHaveBeenCalled();
});
