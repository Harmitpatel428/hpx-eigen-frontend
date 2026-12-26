import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { SignupPage } from './SignupPage';
import { serve } from '../account/testServer';

const show = () => render(<MemoryRouter><SignupPage /></MemoryRouter>);
const field = (name: string | RegExp) => screen.getByLabelText<HTMLInputElement>(name);
const preview = () => screen.getByRole('complementary');
const go = () => userEvent.click(screen.getByRole('button', { name: 'Continue' }));
const good = { 'Company name': 'V4UB Solutions', 'Your name': 'Meera Nair', Email: 'Meera@V4UB.test', Phone: '98250 10001', Age: '34' };
async function fill(details: Partial<typeof good> = good) {
  for (const [name, text] of Object.entries(details)) { await userEvent.clear(field(name)); await userEvent.type(field(name), text); }
}
const accepted = () => [202, { email: 'meera@v4ub.test', emailSent: true }] as [number, unknown];

beforeEach(() => sessionStorage.clear());
afterEach(cleanup);

describe('the form', () => {
  it('lets nobody on until all five details are there: it names each missing one and goes to the first', async () => {
    const sent = serve({ signup: accepted });
    show();
    await fill({ 'Your name': 'Meera Nair' });
    await go();
    for (const name of ['Company name', 'Email', 'Phone', 'Age']) expect(field(name).getAttribute('aria-invalid')).toBe('true');
    expect(field('Your name').getAttribute('aria-invalid')).not.toBe('true');
    expect(document.activeElement).toBe(field('Company name'));
    expect(document.getElementById(field('Age').getAttribute('aria-describedby')!)!.textContent).toMatch(/18 to 100/);
    expect(sent).toEqual([]);
  });

  it('says why it asks for the age', () => {
    show();
    expect(document.getElementById(field('Age').getAttribute('aria-describedby')!)!.textContent).toBe('You must be 18 or over to open a firm account.');
  });

  it('goes from the name to the age, which stands beside it, and on to the email', async () => {
    show();
    field('Your name').focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(field('Age'));
    await userEvent.tab();
    expect(document.activeElement).toBe(field('Email'));
  });

  it('sends the tidy details, the colour, and nothing else', async () => {
    const sent = serve({ signup: accepted });
    show();
    await fill();
    await userEvent.click(screen.getByRole('radio', { name: 'Burgundy' }));
    await go();
    await screen.findByRole('heading', { name: 'Check your inbox' });
    expect(sent).toEqual([{ path: 'signup', body: { companyName: 'V4UB Solutions', name: 'Meera Nair', email: 'meera@v4ub.test', phone: '+919825010001', age: 34, color: '#7F1D3A' } }]);
  });

  it('shows how it understood the phone number', async () => {
    show();
    await fill({ Phone: '09825010001' });
    await userEvent.tab();
    expect(field('Phone').value).toBe('+91 98250 10001');
  });

  it('shows a mistake when the field is left, and forgets it when it is put right', async () => {
    show();
    await fill({ Email: 'meera@' });
    await userEvent.tab();
    expect(field('Email').getAttribute('aria-invalid')).toBe('true');
    await fill({ Email: 'meera@v4ub.test' });
    expect(field('Email').getAttribute('aria-invalid')).not.toBe('true');
  });

  it('counts two quick clicks as one request', async () => {
    let answer!: (a: [number, unknown]) => void;
    const sent = serve({ signup: () => new Promise((resolve) => { answer = resolve; }) });
    show();
    await fill();
    await userEvent.dblClick(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByRole('button', { name: 'Sending…' }).getAttribute('aria-busy')).toBe('true');
    answer(accepted());
    await screen.findByRole('heading', { name: 'Check your inbox' });
    expect(sent).toHaveLength(1);
  });
});

describe('whose page it is', () => {
  const corner = () => { const [top] = screen.getAllByRole('banner'); return [top.querySelector('img')!.getAttribute('src'), top.textContent, document.title]; }; // the second one is the miniature's

  it('HPX Eigen’s on every step, whatever the firm is called', async () => {
    serve({ signup: accepted });
    show();
    expect(screen.getByRole('heading', { name: 'Open a firm account' })).toBeTruthy();
    await fill();
    expect(corner()).toEqual(['/brand/hpx-lockup.png', '', 'HPX EIGEN CRM']);
    await go();
    await screen.findByRole('heading', { name: 'Check your inbox' });
    expect(corner()).toEqual(['/brand/hpx-lockup.png', '', 'HPX EIGEN CRM']);
  });

  it('does not promise that clients never see HPX Eigen', () => {
    show();
    expect(document.body.textContent).toContain('For firm owners only. Staff join by invitation.');
    expect(document.body.textContent).not.toContain('not ours');
  });
});

describe('the live miniature', () => {
  it('takes on the name, the colour and the contact details while they are typed', async () => {
    show();
    await fill();
    expect(within(preview()).getByRole('heading', { level: 1 }).textContent).toBe('V4UB Solutions');
    expect(within(preview()).getByText('Your file is being worked on')).toBeTruthy();
    expect(preview().textContent).toContain('V4UB-7K3M-92QD');
    expect(preview().textContent).toContain('+91 98250 10001');
    expect(preview().textContent).toContain('meera@v4ub.test');
    await userEvent.click(screen.getByRole('radio', { name: 'Burgundy' }));
    expect(preview().querySelector<HTMLElement>('.portal')!.style.getPropertyValue('--firm-line-light').toUpperCase()).toBe('#7F1D3A');
  });

  it('shows what was typed as text, whatever was typed', async () => {
    show();
    await fill({ 'Company name': '<img src=x onerror=alert(1)>' });
    expect(within(preview()).getByRole('heading', { level: 1 }).textContent).toBe('<img src=x onerror=alert(1)>');
    expect([...preview().querySelectorAll('img')].map((img) => img.alt)).toEqual(['HPX EIGEN']); // the mark in the corner, nothing typed
  });

  it('cannot be reached by keyboard: its links lead nowhere yet', () => {
    show();
    expect(preview().querySelector('[inert] .portal')).toBeTruthy();
  });
});

describe('a refresh', () => {
  it('loses nothing that was typed', async () => {
    show();
    await fill();
    cleanup();
    show();
    expect(Object.keys(good).map((name) => field(name).value)).toEqual(['V4UB Solutions', 'Meera Nair', 'Meera@V4UB.test', '+91 98250 10001', '34']);
  });

  it('comes back to "Check your inbox" once the letter is out', async () => {
    serve({ signup: accepted });
    show();
    await fill();
    await go();
    await screen.findByRole('heading', { name: 'Check your inbox' });
    cleanup();
    show();
    expect(screen.getByRole('heading', { name: 'Check your inbox' })).toBeTruthy();
    expect(document.body.textContent).toContain('meera@v4ub.test');
  });
});

describe('after sending', () => {
  const send = async (signup: Parameters<typeof serve>[0]['signup']) => { const sent = serve({ signup }); show(); await fill(); await go(); return sent; };

  it('puts a refusal of the server beside its field and keeps every detail', async () => {
    await send(() => [400, { message: 'Some details are missing or not right.', details: { fields: { companyName: 'Use letters and digits.' } } }]);
    await waitFor(() => expect(field('Company name').getAttribute('aria-invalid')).toBe('true'));
    expect(document.activeElement).toBe(field('Company name'));
    expect(document.body.textContent).toContain('Use letters and digits.');
    expect(field('Your name').value).toBe('Meera Nair');
  });

  it('says so when the letter could not be sent, and tries again with the same details', async () => {
    let mail = false;
    const sent = await send(() => [202, { email: 'meera@v4ub.test', emailSent: mail }]);
    await screen.findByText(/could not send the letter/);
    mail = true;
    await userEvent.click(screen.getByRole('button', { name: 'Send again' }));
    await screen.findByText(/Sent again/);
    expect(sent[1]).toEqual(sent[0]);
  });

  it('goes back to a full form to change the address', async () => {
    await send(accepted);
    await userEvent.click(await screen.findByRole('button', { name: 'Change address' }));
    expect(field('Email').value).toBe('meera@v4ub.test');
    expect(field('Age').value).toBe('34');
  });

  it('gives the time when there were too many tries', async () => {
    const until = new Date(2026, 11, 24, 16, 35);
    await send(() => [429, { code: 'TOO_MANY_ATTEMPTS', message: 'x', details: { until: until.toISOString() } }]);
    expect((await screen.findByRole('alert')).textContent).toBe('Too many tries. Try again at 4:35 pm.');
  });

  it('keeps everything when the connection is gone', async () => {
    await send(() => 'offline');
    expect((await screen.findByRole('alert')).textContent).toMatch(/No connection/);
    expect(field('Phone').value).toBe('+91 98250 10001');
  });
});
