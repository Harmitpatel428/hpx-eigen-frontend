import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { publicApi } from '../services/http';
import { mandateService } from '../services/mandate.service';
import { MandateUploadPage } from './MandateUploadPage';

const TOKEN = '7c1e2b7a-6a5e-4a39-9f0e-3b1f4d8a2c55';
const firm = { name: 'V4UB Solutions', color: '#0F5B4F', logoUrl: null, casePrefix: 'V4UB', open: true, language: 'en', welcome: null, contact: { email: 'files@v4ub.test', phone: '+919825010001', address: null } };
const asked = (state = 'OPEN', over = {}) => ({ data: { success: true, data: { firm: { ...firm, ...over }, document: 'Letter of Authority', state, until: '2027-01-08T06:00:00.000Z' } } });
const no = (status: number, code = 'X') => Object.assign(new Error(`Request failed with status code ${status}`), { response: { status, data: { code } } });
const doc = (name = 'letter.pdf', type = 'application/pdf', size = 1_258_291) => { const f = new File(['%PDF-'], name, { type }); Object.defineProperty(f, 'size', { value: size }); return f; };

const post = vi.spyOn(publicApi, 'post');
const ask = vi.spyOn(mandateService, 'requestUploadUrl'), put = vi.spyOn(mandateService, 'uploadToPresigned'), confirm = vi.spyOn(mandateService, 'confirmUpload');

const visit = (query = `?token=${TOKEN}`) => { window.history.replaceState({}, '', `/mandate/upload${query}`); return render(<MandateUploadPage />); };
const choose = (file: File) => fireEvent.change(screen.getByLabelText(/^Your file/), { target: { files: [file] } });
const send = () => fireEvent.click(screen.getByRole('button', { name: 'Send to V4UB Solutions' }));
const ready = async (file?: File) => { visit(); await screen.findByText('Please send your Letter of Authority'); if (file) choose(file); };

beforeEach(() => {
  vi.clearAllMocks();
  post.mockResolvedValue(asked() as never);
  ask.mockResolvedValue({ uploadUrl: 'https://store.test/put', uploadId: 'u1', expiresAt: '' });
  put.mockResolvedValue(undefined);
  confirm.mockResolvedValue({ uploadId: 'u1', status: 'UPLOADED' });
});
afterEach(cleanup);

describe('whose page it is', () => {
  it('carries HPX Eigen’s mark in the corner and the firm’s name as the headline', async () => {
    await ready();
    const corner = screen.getByRole('banner');
    expect(corner.querySelector('img')!.getAttribute('src')).toBe('/brand/hpx-mark.png');
    expect(corner.textContent!.replace(/\s/g, ' ')).toContain('HPX EIGEN CRM');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('V4UB Solutions');
    expect(screen.getByText('This link works until 08/01/2027.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'files@v4ub.test' })).toBeTruthy();
  });

  it('takes the token out of the address at once and only ever sends it in the body', async () => {
    visit();
    expect(window.location.search).toBe('');
    await screen.findByText('V4UB Solutions');
    expect(post).toHaveBeenCalledWith('/api/v1/mandate/upload-page', { token: TOKEN });
  });

  it.each([['', undefined], [`?token=${TOKEN}`, no(404)]])('names no firm when the link is not known (%s)', async (query, error) => {
    if (error) post.mockRejectedValue(error);
    visit(query);
    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe('This link does not work');
    expect(post).toHaveBeenCalledTimes(error ? 1 : 0);
    expect(screen.queryByText('Questions?')).toBeNull();
  });

  it('says so when it could not load, and tries again', async () => {
    post.mockRejectedValueOnce(new Error('Network Error'));
    visit();
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('V4UB Solutions')).toBeTruthy();
  });

  it('speaks Hindi for a firm that chose it, and switches', async () => {
    post.mockResolvedValue(asked('OPEN', { language: 'hi' }) as never);
    visit();
    expect(await screen.findByRole('button', { name: 'V4UB Solutions को भेजें' })).toBeTruthy();
    await waitFor(() => expect(document.documentElement.lang).toBe('hi'));
    fireEvent.click(screen.getByRole('button', { name: 'English' }));
    expect(screen.getByRole('button', { name: 'Send to V4UB Solutions' })).toBeTruthy();
    expect(document.documentElement.lang).toBe('en');
  });
});

it.each([
  ['RECEIVED', 'This document has already arrived', 'V4UB Solutions has it. There is nothing more to send here.'],
  ['EXPIRED', 'This link has expired', 'Use the link in the newest email from V4UB Solutions, or ask for a new one.'],
  ['OVER', 'This link no longer works', 'Use the link in the newest email from V4UB Solutions, or ask for a new one.'],
])('a link that is %s offers nothing to send', async (state, title, line) => {
  post.mockResolvedValue(asked(state) as never);
  visit();
  expect(await screen.findByRole('heading', { name: title })).toBeTruthy();
  expect(screen.getByText(line)).toBeTruthy();
  expect(screen.queryByLabelText(/^Your file/)).toBeNull();
});

describe('choosing a file', () => {
  it('asks for one first', async () => {
    await ready();
    send();
    expect(screen.getByRole('alert').textContent).toBe('Choose your file first.');
    expect(document.activeElement).toBe(screen.getByLabelText(/^Your file/));
    expect(ask).not.toHaveBeenCalled();
  });

  it.each([
    [doc('letter.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'), 'This kind of file cannot be sent here. Choose a PDF, JPG or PNG.'],
    [doc('empty.pdf', 'application/pdf', 0), 'This kind of file cannot be sent here. Choose a PDF, JPG or PNG.'],
    [doc('scan.pdf', 'application/pdf', 9_200_000), 'This file is 8.8 MB. The limit is 5 MB.'],
    [doc('scan.pdf', 'application/pdf', 5_242_881), 'This file is 5.1 MB. The limit is 5 MB.'],
  ])('refuses the wrong one before anything is sent (%#)', async (file, line) => {
    await ready(file);
    expect(screen.getByRole('alert').textContent).toBe(line);
    send();
    expect(ask).not.toHaveBeenCalled();
    choose(doc());
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('takes a file of exactly 5 MB', async () => {
    await ready(doc('scan.pdf', 'application/pdf', 5_242_880));
    expect(screen.queryByRole('alert')).toBeNull();
    send();
    await waitFor(() => expect(ask).toHaveBeenCalledWith({ token: TOKEN, fileName: 'scan.pdf', contentType: 'application/pdf', fileSizeBytes: 5_242_880 }));
  });
});

describe('sending', () => {
  it('sends it once, however often the button is pressed, and says what happens next', async () => {
    let arrive = () => {};
    put.mockImplementation((_url, _file, onProgress) => { onProgress(40); return new Promise((done) => { arrive = () => done(); }); });
    const file = doc();
    await ready(file);
    const button = screen.getByRole('button', { name: 'Send to V4UB Solutions' });
    act(() => { button.click(); button.click(); }); // before the page had time to change
    expect(await screen.findByRole('button', { name: 'Sending… 40%' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Sending…'); // read aloud once, not at every per cent
    fireEvent.click(screen.getByRole('button', { name: /Sending/ }));
    arrive();
    expect(await screen.findByRole('heading', { name: 'Your document has arrived' })).toBeTruthy();
    expect(screen.getByText('V4UB Solutions will check it and tell you if it needs anything else.')).toBeTruthy();
    expect([ask, put, confirm].map((f) => f.mock.calls.length)).toEqual([1, 1, 1]);
    expect(put.mock.calls[0].slice(0, 2)).toEqual(['https://store.test/put', file]);
    expect(confirm).toHaveBeenCalledWith({ token: TOKEN, uploadId: 'u1', fileName: 'letter.pdf' });
    expect(document.activeElement!.textContent).toBe('Your document has arrived'); // the button that had the focus is gone
  });

  it.each([
    ['no connection', () => put.mockRejectedValueOnce(new Error('Network error during upload.')), 'No connection. Your file is still chosen. Check your internet, then send it again.'],
    ['the store refuses', () => put.mockRejectedValueOnce(new Error('Upload failed (403)')), 'That did not go through. Please try again in a moment.'],
    ['the safety check is silent', () => confirm.mockRejectedValueOnce(no(503, 'SCANNER_UNAVAILABLE')), 'The safety check is not answering. Your file is still chosen. Wait a moment, then send it again.'],
    ['too many tries', () => ask.mockRejectedValueOnce(no(429, 'RATE_LIMIT_EXCEEDED')), 'Too many tries. Your file is still chosen. Wait an hour, then send it again.'],
    ['a server error', () => ask.mockRejectedValueOnce(no(500)), 'That did not go through. Please try again in a moment.'],
  ])('%s: says so, keeps the file, and the next try works', async (_, fail, line) => {
    fail();
    await ready(doc());
    send();
    expect((await screen.findByRole('alert')).textContent).toBe(line);
    expect(screen.getByText('letter.pdf')).toBeTruthy();
    send();
    expect(await screen.findByRole('heading', { name: 'Your document has arrived' })).toBeTruthy();
  });

  it('a file that is not what its name says needs another file', async () => {
    confirm.mockRejectedValueOnce(no(400, 'VALIDATION_ERROR'));
    await ready(doc());
    send();
    expect((await screen.findByRole('alert')).textContent).toBe('This kind of file cannot be sent here. Choose a PDF, JPG or PNG.');
    send();
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('a file refused by the safety check closes the link, and the page says how to go on', async () => {
    confirm.mockRejectedValueOnce(no(422, 'FILE_REJECTED'));
    await ready(doc());
    send();
    expect(await screen.findByRole('heading', { name: 'This file did not pass the safety check' })).toBeTruthy();
    expect(screen.getByText('Ask V4UB Solutions for a new link, then send a different file.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Send/ })).toBeNull();
  });

  it('says so when documents cannot be stored at all', async () => {
    ask.mockRejectedValueOnce(no(503, 'STORAGE_NOT_CONFIGURED'));
    await ready(doc());
    send();
    expect(await screen.findByRole('heading', { name: 'Documents cannot be sent here right now' })).toBeTruthy();
  });

  it.each([[422, 'BUSINESS_RULE_VIOLATION', 'RECEIVED', 'This document has already arrived'], [410, 'GONE', 'EXPIRED', 'This link has expired'], [410, 'CASE_CLOSED', 'OVER', 'This link no longer works'], [409, 'CONFLICT', 'RECEIVED', 'This document has already arrived']])(
    'asks again how the link stands after %i %s', async (status, code, state, title) => {
      ask.mockRejectedValueOnce(no(status, code));
      await ready(doc());
      post.mockResolvedValue(asked(state) as never);
      send();
      expect(await screen.findByRole('heading', { name: title })).toBeTruthy();
    });

  it('says the try failed when the link turns out to be still open', async () => {
    confirm.mockRejectedValueOnce(no(409, 'CONFLICT'));
    await ready(doc());
    send();
    expect((await screen.findByRole('alert')).textContent).toBe('That did not go through. Please try again in a moment.');
    expect(screen.getByText('letter.pdf')).toBeTruthy();
  });

  it('stops when the page is left', async () => {
    let signal: AbortSignal | undefined;
    put.mockImplementation((_url, _file, _progress, s) => { signal = s; return new Promise(() => {}); });
    await ready(doc());
    send();
    await waitFor(() => expect(signal?.aborted).toBe(false));
    cleanup();
    expect(signal!.aborted).toBe(true);
  });
});
