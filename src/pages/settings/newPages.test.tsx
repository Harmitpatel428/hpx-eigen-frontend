/** The pages of Settings that came with the account menu: devices, firm, client portal, activity log, data export. */
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ActivityLog } from './ActivityLog';
import { ClientPortalSettings } from './ClientPortalSettings';
import { DataExport } from './DataExport';
import { Devices, deviceName } from './Devices';
import { FirmSettings } from './FirmSettings';
import { sentence } from './logWords';
import { api } from '../../services/api';

const refreshUser = vi.fn();
vi.mock('../../services/api', () => ({ api: { get: vi.fn(), delete: vi.fn(), request: vi.fn() } }));
vi.mock('../../auth/public', () => ({ useAuth: () => ({ refreshUser }) }));

const newStore = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const show = (page: ReactElement, store = newStore()) => render(<QueryClientProvider client={store}>{page}</QueryClientProvider>);
const get = vi.mocked(api.get), request = vi.mocked(api.request);
const refused = (status: number, data: object) => Object.assign(new Error('refused'), { isAxiosError: true, response: { status, data } });
beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

it('names a device by its browser and system', () => {
  expect([CHROME, IPHONE, `${CHROME} Edg/142.0`, 'Mozilla/5.0 (Linux; Android 15) Chrome/142.0 Mobile Safari/537.36', 'curl/8', null].map(deviceName))
    .toEqual(['Chrome on Windows', 'Safari on iPhone', 'Edge on Windows', 'Chrome on Android', 'Unknown device', 'Unknown device']);
});

it('signs out one other device, and says so when that failed', async () => {
  const at = new Date().toISOString();
  get.mockResolvedValue({ data: [{ id: 'phone', userAgent: IPHONE, createdAt: at, lastActivityAt: at, isCurrent: false }, { id: 'here', userAgent: CHROME, createdAt: at, lastActivityAt: at, isCurrent: true }] });
  show(<Devices />);
  const rows = await screen.findAllByRole('listitem');
  expect(rows[0]).toHaveTextContent('This device');
  expect(within(rows[0]!).queryByRole('button')).toBeNull();
  vi.mocked(api.delete).mockRejectedValueOnce(new Error('Network Error')).mockResolvedValueOnce({});
  await userEvent.click(screen.getByRole('button', { name: 'Sign out Safari on iPhone' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Still signed in there.');
  await userEvent.click(screen.getByRole('button', { name: 'Sign out Safari on iPhone' }));
  await waitFor(() => expect(screen.queryByText('Safari on iPhone')).toBeNull());
  expect(api.delete).toHaveBeenLastCalledWith('/api/v1/sessions/phone');
});

const entry = (id: string, eventType: string, who: string | null, about: string | null, createdAt = new Date().toISOString()) => ({ id, eventType, who, about, createdAt });
const read = (eventType: string, who: string | null = 'Asha Rao', about: string | null = null) => sentence({ eventType, who, about }).filter(Boolean).join(' ').replace(/\s+/g, ' ');

it('reads as sentences', () => {
  expect(read('USER_LOGIN')).toBe('Asha Rao signed in');
  expect(read('LEAD_DELETED', 'Asha Rao', 'Indus Traders')).toBe('Asha Rao moved Indus Traders to the Recycle Bin');
  expect(read('INVOICE_CREATED', 'Asha Rao', 'INV-7')).toBe('Asha Rao wrote the invoice INV-7');
  expect(read('UserRoleAssigned', 'Asha Rao', 'Ravi Shah')).toBe('Asha Rao gave Ravi Shah a role');
  expect(read('LEAD_RESTORED')).toBe('Asha Rao brought a deleted record back from the Recycle Bin'); // the subject is gone, the sentence stays whole
  expect(read('DOCUMENT_CONTENT_DENIED_SCOPE', 'Asha Rao', 'Indus Traders')).toBe('Asha Rao was refused a document of Indus Traders');
  expect(read('MANDATE_UPLOADED', null, 'Indus Traders')).toBe('The client uploaded the signed mandate of Indus Traders');
  expect(read('MANDATE_EXPIRED_BATCH', null)).toBe('The system closed mandate links that ran out');
  expect(read('COMPONENT_DEADLINE_SET', 'Asha Rao', 'Indus Traders')).toBe('Asha Rao set the dates of a part of Indus Traders');
  expect(read('COMPONENT_DEADLINE_CHANGED', 'Asha Rao', 'Indus Traders')).toBe('Asha Rao changed the dates of a part of Indus Traders');
  expect(read('COMPONENT_FILING_CHECKED', 'Asha Rao', 'Indus Traders')).toBe('Asha Rao checked the filing of a part of Indus Traders');
  expect(read('PROCESS_CASE_REOPENED', 'Asha Rao', 'Indus Traders')).toBe('Asha Rao opened the file of Indus Traders again in Process');
  expect(read('SOMETHING_NEW', null, 'Indus Traders')).toBe('The system something new Indus Traders');
});

it('shows the log by day, asks for one person or kind, and brings earlier entries', async () => {
  const people = [{ id: 'u1', name: 'Asha Rao' }];
  get.mockImplementation((async (_url: string, { params }: { params: Record<string, string | undefined> }) => ({
    data: params.after ? { data: [entry('3', 'USER_LOGIN', 'Ravi Shah', null, '2026-01-05T06:00:00Z')], next: null, people }
      : { data: [entry('1', 'LEAD_CREATED', 'Asha Rao', 'Indus Traders'), entry('2', 'USER_LOGIN', 'Asha Rao', null, new Date(Date.now() - 86_400_000).toISOString())], next: 'cursor', people },
  })) as never);
  show(<ActivityLog />);
  expect(await screen.findByRole('heading', { name: 'Today' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Yesterday' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Show earlier' }));
  expect(await screen.findByRole('heading', { name: '05/01/2026' })).toBeInTheDocument();
  expect(get).toHaveBeenLastCalledWith('/api/v1/audit-logs', { params: { limit: 50, after: 'cursor', actorUserId: undefined, kind: undefined } });
  expect(screen.queryByRole('button', { name: 'Show earlier' })).toBeNull();
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Person' }), 'Asha Rao');
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'About' }), 'Invoices and payments');
  await waitFor(() => expect(get).toHaveBeenLastCalledWith('/api/v1/audit-logs', { params: { limit: 50, after: undefined, actorUserId: 'u1', kind: 'money' } }));
});

it('downloads a list once, offers no empty one, and says when a download stopped', async () => {
  request.mockResolvedValue({ data: { clients: 1200, files: 3, invoices: 0, payments: 1 } });
  URL.createObjectURL = vi.fn(() => 'blob:x'); URL.revokeObjectURL = vi.fn();
  const clicked = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  let arrive!: (reply: object) => void;
  get.mockReturnValueOnce(new Promise((ok) => { arrive = ok; }) as never).mockRejectedValueOnce(new Error('Network Error'));
  show(<DataExport />);
  const clients = await screen.findByRole('button', { name: 'Download clients' });
  expect(screen.getByText('1,200')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Download invoices' })).toBeDisabled();
  await userEvent.dblClick(clients);
  expect(get).toHaveBeenCalledTimes(1);
  arrive({ data: new Blob(['x']) });
  await waitFor(() => expect(clicked).toHaveBeenCalledOnce());
  await userEvent.click(screen.getByRole('button', { name: 'Download files' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('The download stopped.');
  expect(clicked).toHaveBeenCalledOnce();
});

const FIRM = {
  id: 'f', name: 'V4UB Solutions', color: '#1F4E5F', logoUrl: null, casePrefix: 'V4UB', portalUrl: '/p/v4ub-solutions',
  contact: { phone: null, email: 'desk@v4ub.test', address: null }, portal: { open: true, showExpected: true, showDocuments: true, showUpdates: true, welcome: null, language: 'en' },
};
/** The server keeps what it is sent, like the real one. */
const server = () => request.mockImplementation((async ({ method, url, data }: { method: string; url: string; data?: Record<string, unknown> }) => {
  if (url.endsWith('case-prefix')) return { data: { others: 0 } };
  if (method === 'get') return { data: FIRM };
  const { showDocuments, address, contactPhone, ...rest } = data as never;
  return { data: { ...FIRM, ...(rest as object), ...(address ? { portalUrl: `/p/${address}` } : {}), portal: { ...FIRM.portal, ...(showDocuments === undefined ? {} : { showDocuments }) }, contact: { ...FIRM.contact, ...(contactPhone ? { phone: contactPhone } : {}) } } };
}) as never);
const sent = () => request.mock.calls.filter(([call]) => call.method === 'patch').map(([call]) => call.data);

it('saves only what was changed in the firm, and the name in the corner follows', async () => {
  server();
  show(<FirmSettings />);
  const name = await screen.findByLabelText('Firm’s name'), save = screen.getByRole('button', { name: 'Save changes' });
  expect(save).toBeDisabled();
  await userEvent.clear(name); await userEvent.type(name, 'V4UB Consulting');
  expect(screen.getByText('Not saved yet. Only you see it.')).toBeInTheDocument();
  await userEvent.click(save);
  await waitFor(() => expect(sent()).toEqual([{ name: 'V4UB Consulting' }]));
  expect(await screen.findByText('Saved')).toBeInTheDocument();
  expect(refreshUser).toHaveBeenCalledOnce();
});

it('saves a bank’s or HPX Eigen’s name like any other, with no approval step', async () => {
  server();
  show(<FirmSettings />);
  const name = await screen.findByLabelText('Firm’s name');
  await userEvent.clear(name); await userEvent.type(name, 'HPX Eigen Technologies');
  request.mockResolvedValueOnce({ data: { ...FIRM, name: 'HPX Eigen Technologies', pendingName: 'HPX Eigen Technologies' } }); // even with what an older server sends
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText('Saved')).toBeInTheDocument();
  expect(screen.queryByText(/approval/i)).toBeNull();
});

it('is done as soon as the server has answered, without waiting for the name in the corner', async () => {
  server();
  refreshUser.mockReturnValueOnce(new Promise(() => {})); // a slow line
  show(<FirmSettings />);
  await userEvent.type(await screen.findByLabelText('Firm’s name'), ' LLP');
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText('Saved')).toBeInTheDocument();
});

it('never sends back what a colleague changed meanwhile', async () => {
  server();
  show(<FirmSettings />);
  await userEvent.type(await screen.findByLabelText('Office address'), 'Ahmedabad');
  request.mockResolvedValueOnce({ data: { ...FIRM, logoUrl: '/logo.png', contact: { ...FIRM.contact, email: 'new@v4ub.test' } } }); // the answer to the upload carries the colleague's new email
  await userEvent.upload(screen.getByLabelText('Upload logo'), new File(['x'], 'logo.png', { type: 'image/png' }));
  await screen.findByText('Change logo');
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(sent()).toEqual([{ contactAddress: 'Ahmedabad' }]));
});

it.each([[FirmSettings, 'Office address', { contact: { ...FIRM.contact, address: 'Surat' } }], [ClientPortalSettings, 'Welcome line', { portal: { ...FIRM.portal, welcome: 'Surat' } }]])('shows what a colleague saved since the last visit', async (PageOf, label, theirs) => {
  const store = newStore(); store.setQueryData(['firm'], { ...FIRM, ...theirs });
  server();
  show(<PageOf />, store);
  expect(screen.getByLabelText(label)).toHaveValue('Surat');
  await waitFor(() => expect(screen.getByLabelText(label)).toHaveValue('')); // the server's record is newer than the kept one
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
});

it('says beside the field what is wrong, whether the page or the server found it, and can undo', async () => {
  server();
  show(<FirmSettings />);
  const name = await screen.findByLabelText('Firm’s name');
  await userEvent.clear(name);
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(sent()).toEqual([]);
  expect(name).toBeInvalid();
  await userEvent.type(name, 'Reserved');
  request.mockRejectedValueOnce(refused(400, { message: '', details: { fields: { name: 'This name is taken.' } } }));
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText('This name is taken.')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
  expect(name).toHaveValue('V4UB Solutions');
  expect(screen.queryByText('This name is taken.')).toBeNull();
});

it('shows a switched-off part leaving the client page before it is saved', async () => {
  server();
  show(<ClientPortalSettings />);
  const mini = within(await screen.findByRole('complementary', { name: 'What your clients see' }));
  expect(mini.getByText('PAN card')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('switch', { name: /^Documents/ }));
  expect(mini.queryByText('PAN card')).toBeNull();
  expect(sent()).toEqual([]);
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(sent()).toEqual([{ showDocuments: false }]));
});
