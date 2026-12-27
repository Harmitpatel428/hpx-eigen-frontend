import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import type { PortalFile } from '../portal/FileView';
import { api } from '../services/api';
import { PortalPreviewPage } from './PortalPreviewPage';

vi.mock('../services/api', () => ({ api: { get: vi.fn() } }));

const firm = { name: 'V4UB Solutions', color: '#0F5B4F', logoUrl: null, casePrefix: 'V4UB', open: true, language: 'en', welcome: null, contact: { email: 'files@v4ub.test', phone: '+919825010001', address: null } };
const file: PortalFile = {
  caseNumber: 'V4UB-7K3M-92QD', state: 'IN_REVIEW', done: 1, needed: 0, late: false, expected: null,
  history: [{ at: '2026-12-12T08:00:00Z', step: 'RECEIVED' }], documents: [], updates: [],
};
const open = { firm, file, live: true, phoneEnds: '2001' };

function show(answer: () => Promise<unknown>, entries = ['/documentation?caseId=1', '/portal-preview/V4UB-7K3M-92QD']) {
  vi.mocked(api.get).mockImplementation(answer as never);
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
        <Routes>
          <Route path="/portal-preview/:caseId" element={<PortalPreviewPage />} />
          <Route path="/documentation" element={<><p>The case workspace</p><Link to="/portal-preview/V4UB-7K3M-92QD">Portal preview</Link></>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const refuse = (status?: number) => async () => { throw status ? { response: { status } } : new Error('Network Error'); };
/** The staff's bar and the client's page: both have a header of their own. */
const [bar, page] = [() => screen.getAllByRole('banner')[0], () => screen.getByRole('main')];

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe('the staff preview', () => {
  it('shows the client’s own page under the staff’s bar', async () => {
    show(async () => ({ data: open }));
    expect(within(await screen.findByRole('main')).getByRole('heading', { level: 1 }).textContent).toBe('V4UB Solutions');
    expect(page().textContent).toContain('Your documents are being checked');
    expect(page().textContent).toContain('V4UB-7K3M-92QD');
    expect(screen.getAllByRole('banner')[1].textContent!.replace(/\s/g, ' ')).toContain('HPX EIGEN CRM');
    expect(within(bar()).getByRole('heading').textContent).toBe('Portal preview');
    expect(api.get).toHaveBeenCalledWith('/api/v1/portal/file/V4UB-7K3M-92QD');
  });

  it.each([
    [open, 'The client can open this with the mobile number ending 2001.'],
    [{ ...open, live: false }, 'The client cannot open this yet. It opens with the first message or document you show them.'],
    [{ ...open, live: false, phoneEnds: null }, 'The client cannot open this yet. This file has no mobile number.'],
    [{ ...open, live: false, firm: { ...firm, open: false } }, 'Clients cannot open files now. Your Client Portal is closed in Settings.'],
    [{ ...open, live: false, file: null }, 'This file is closed. The client reads this page.'],
  ])('says whether the client can open it now (%#)', async (answer, line) => {
    show(async () => ({ data: answer }));
    expect(await within(bar()).findByText(line)).toBeTruthy();
    expect(page().textContent).toContain(answer.file ? 'Your documents are being checked' : 'This file is closed');
  });

  it('switches between a phone and a computer', async () => {
    const { container } = show(async () => ({ data: open }));
    const pressed = () => screen.getAllByRole('button', { pressed: true }).map((b) => b.textContent);
    await screen.findByRole('button', { name: 'Computer' });
    expect([container.querySelector('[data-size]')!.getAttribute('data-size'), pressed()]).toEqual(['phone', ['Phone']]);
    fireEvent.click(screen.getByRole('button', { name: 'Computer' }));
    expect([container.querySelector('[data-size]')!.getAttribute('data-size'), pressed()]).toEqual(['computer', ['Computer']]);
  });

  it('can be scrolled without a mouse: the client’s page is a key stop with a name', async () => {
    show(async () => ({ data: open }));
    expect((await screen.findByRole('region', { name: 'The client’s page' })).tabIndex).toBe(0);
  });

  it('shows the client’s other language, and the bar stays in the staff’s', async () => {
    show(async () => ({ data: open }));
    fireEvent.click(await screen.findByRole('button', { name: 'हिन्दी' }));
    expect(page().textContent).toMatch(/[\u0900-\u097F]/);
    expect(bar().textContent).toContain('The client can open this');
  });

  it('goes back to the case it was opened from, and to Documentation when there is none', async () => {
    show(async () => ({ data: open }), ['/documentation']);
    fireEvent.click(screen.getByRole('link', { name: 'Portal preview' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Back' }));
    expect(await screen.findByText('The case workspace')).toBeTruthy();
    cleanup();
    show(async () => ({ data: open }), ['/portal-preview/V4UB-7K3M-92QD']);
    fireEvent.click(await screen.findByRole('button', { name: 'Back' }));
    expect(await screen.findByText('The case workspace')).toBeTruthy();
  });

  it('asks once: each answer is a line in the activity log', async () => {
    show(async () => ({ data: open }));
    await screen.findByRole('main');
    focusManager.setFocused(false); focusManager.setFocused(true); focusManager.setFocused(undefined);
    await new Promise((r) => setTimeout(r, 30));
    expect(api.get).toHaveBeenCalledTimes(1);
  });

  it.each([
    [404, 'There is no file with this Case ID', false],
    [403, 'You cannot preview this file', false],
    [500, 'The preview could not load', true],
    [undefined, 'The preview could not load', true],
  ])('says what went wrong after %s', async (status, title, again) => {
    show(refuse(status));
    expect(await screen.findByRole('heading', { name: title })).toBeTruthy();
    expect(!!screen.queryByRole('button', { name: 'Try again' })).toBe(again);
    if (!again) return;
    vi.mocked(api.get).mockResolvedValue({ data: open } as never);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(page().textContent).toContain('Your documents are being checked'));
  });
});
