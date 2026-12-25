import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Field, PasswordField } from './Field';

afterEach(cleanup);

it('goes from the email straight into the password with the Tab key, and only then to "Show"', async () => {
  render(<><Field label="Email" /><PasswordField label="Password" /></>);
  const order = [];
  for (let i = 0; i < 3; i++) { await userEvent.tab(); order.push(document.activeElement); }
  expect(order).toEqual([screen.getByLabelText('Email'), screen.getByLabelText('Password'), screen.getByRole('button', { name: 'Show password' })]);
  await userEvent.keyboard('{Enter}');
  expect(screen.getByLabelText<HTMLInputElement>('Password').type).toBe('text');
});

it('reads out the help from outside together with its own line', () => {
  render(<Field label="Code" aria-describedby="lead" error="Enter the 6 digits." />);
  const [own, outside] = screen.getByLabelText('Code').getAttribute('aria-describedby')!.split(' ');
  expect(document.getElementById(own)!.textContent).toBe('Enter the 6 digits.');
  expect(outside).toBe('lead');
});
