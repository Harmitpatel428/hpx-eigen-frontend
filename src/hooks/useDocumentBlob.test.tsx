import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

vi.mock('../auth/storage/tokenStorage', () => ({ tokenStorage: { get: () => ({ accessToken: 't' }) } }));
vi.mock('../services/http', () => ({ API_BASE_URL: '' }));

import {
  useDocumentBlob, mimeEssence, filenameFromDisposition, isDocumentKind,
  VIEWER_BLOB_MAX_BYTES, streamToDisk,
} from './useDocumentBlob';

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46]); // %PDF

let lastBlob: { type: string; size: number } | null = null;
let aborted = false;
const reads = { arrayBuffer: 0, blob: 0 };

function res(opts: {
  status?: number;
  headers?: Record<string, string>;
  bytes?: Uint8Array;
  omitLength?: boolean;
}): Response {
  const bytes = opts.bytes ?? PDF;
  const headers = new Headers({
    'Content-Type': 'application/pdf',
    'Content-Disposition': 'inline; filename="statement.pdf"',
    ...(opts.omitLength ? {} : { 'Content-Length': String(bytes.length) }),
    ...opts.headers,
  });
  return {
    ok: (opts.status ?? 200) < 400,
    status: opts.status ?? 200,
    headers,
    arrayBuffer: async () => { reads.arrayBuffer++; return bytes.buffer; },
    blob: async () => { reads.blob++; return new Blob([bytes], { type: headers.get('Content-Type') ?? '' }); },
    body: null,
  } as unknown as Response;
}

beforeEach(() => {
  lastBlob = null;
  aborted = false;
  reads.arrayBuffer = 0; reads.blob = 0;
  // Capture the Blob that actually becomes the object URL — its TYPE is the security-critical bit,
  // whichever way the hook builds it.
  (URL as unknown as { createObjectURL: unknown }).createObjectURL = vi.fn((b: Blob) => {
    lastBlob = { type: b.type, size: b.size }; return 'blob:fake'; });
  (URL as unknown as { revokeObjectURL: unknown }).revokeObjectURL = vi.fn();
  const RealAbort = AbortController;
  vi.stubGlobal('AbortController', class extends RealAbort {
    abort() { aborted = true; super.abort(); }
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('pure helpers', () => {
  it('mimeEssence strips parameters, trims and lowercases', () => {
    expect(mimeEssence('Application/PDF; charset=utf-8')).toBe('application/pdf');
    expect(mimeEssence('  IMAGE/PNG ')).toBe('image/png');
    expect(mimeEssence(null)).toBe('');
  });

  it('filenameFromDisposition prefers filename* over the ASCII fallback', () => {
    expect(filenameFromDisposition(`inline; filename="f_e.pdf"; filename*=UTF-8''f%C3%A9e.pdf`)).toBe('fée.pdf');
    expect(filenameFromDisposition('attachment; filename="plain.pdf"')).toBe('plain.pdf');
    expect(filenameFromDisposition(null)).toBeNull();
  });

  it('isDocumentKind accepts only known kinds', () => {
    expect(isDocumentKind('file')).toBe(true);
    expect(isDocumentKind('mandate-upload')).toBe(false); // added with the gated mandate endpoint
    expect(isDocumentKind('../../etc')).toBe(false);
    expect(isDocumentKind(undefined)).toBe(false);
  });
});

describe('useDocumentBlob', () => {
  it('renders a pdf inline and stamps the whitelisted type on the Blob', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => res({})));
    const { result } = renderHook(() => useDocumentBlob('file', 'doc-1'));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current).toMatchObject({ status: 'ready', inline: true, fileName: 'statement.pdf', contentType: 'application/pdf' });
    expect(lastBlob!.type).toBe('application/pdf');
  });

  it('never inlines svg or an unknown type, and stamps octet-stream regardless of the response type', async () => {
    for (const ct of ['image/svg+xml', 'application/xhtml+xml', 'image/svg+xml; charset=utf-8']) {
      vi.stubGlobal('fetch', vi.fn(async () => res({ headers: { 'Content-Type': ct } })));
      const { result } = renderHook(() => useDocumentBlob('file', 'doc-h'));
      await waitFor(() => expect(result.current.status).toBe('ready'));
      expect({ ct, inline: (result.current as { inline: boolean }).inline }).toEqual({ ct, inline: false });
      expect({ ct, type: lastBlob!.type }).toEqual({ ct, type: 'application/octet-stream' });
    }
  });

  it('a 200 carrying a web page is an error, not a document', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => res({ headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
    const { result } = renderHook(() => useDocumentBlob('process-file', 'doc-page'));
    await waitFor(() => expect(result.current).toMatchObject({ status: 'error', code: 'unknown' }));
    expect(reads.blob).toBe(0);
  });

  it('an empty file says it is empty instead of handing the viewer nothing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => res({ bytes: new Uint8Array() })));
    const { result } = renderHook(() => useDocumentBlob('process-file', 'doc-empty'));
    await waitFor(() => expect(result.current).toMatchObject({ status: 'error', code: 'empty', message: 'This file is empty.' }));
  });

  it('builds the Blob in a single copy: reads res.blob(), never res.arrayBuffer()', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => res({})));
    const { result } = renderHook(() => useDocumentBlob('file', 'doc-copy'));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(reads.blob).toBe(1);
    expect(reads.arrayBuffer).toBe(0);                 // no extra copy into the JS heap
    expect(lastBlob).toMatchObject({ type: 'application/pdf', size: PDF.length });
  });

  it('honours an attachment disposition even for a whitelisted type', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => res({
      headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="r.pdf"' },
    })));
    const { result } = renderHook(() => useDocumentBlob('file', 'doc-a'));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect((result.current as { inline: boolean }).inline).toBe(false);
    expect(lastBlob!.type).toBe('application/octet-stream');
  });

  it('matches the whitelist on the essence, so a charset parameter still renders inline', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => res({ headers: { 'Content-Type': 'Application/PDF; charset=utf-8' } })));
    const { result } = renderHook(() => useDocumentBlob('file', 'doc-p'));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect((result.current as { inline: boolean }).inline).toBe(true);
  });

  it('aborts without reading the body when over the cap', async () => {
    const arrayBuffer = vi.fn(async () => PDF.buffer);
    vi.stubGlobal('fetch', vi.fn(async () => {
      const r = res({ headers: { 'Content-Length': String(VIEWER_BLOB_MAX_BYTES + 1) } });
      return { ...r, headers: r.headers, arrayBuffer } as unknown as Response;
    }));
    const { result } = renderHook(() => useDocumentBlob('file', 'doc-big'));
    await waitFor(() => expect(result.current.status).toBe('too-large'));
    expect(result.current).toMatchObject({ size: VIEWER_BLOB_MAX_BYTES + 1 });
    expect(arrayBuffer).not.toHaveBeenCalled();
    expect(reads.blob).toBe(0);
    expect(aborted).toBe(true);
  });

  it('fails closed when Content-Length is missing, negative or non-numeric', async () => {
    const cases: Array<Record<string, string> | 'omit'> = ['omit', { 'Content-Length': '-1' }, { 'Content-Length': 'abc' }];
    for (const c of cases) {
      const arrayBuffer = vi.fn(async () => PDF.buffer);
      vi.stubGlobal('fetch', vi.fn(async () => {
        const r = c === 'omit' ? res({ omitLength: true }) : res({ headers: c });
        return { ...r, headers: r.headers, arrayBuffer } as unknown as Response;
      }));
      const { result } = renderHook(() => useDocumentBlob('file', 'doc-nolen'));
      await waitFor(() => expect(result.current.status).toBe('too-large'));
      expect(arrayBuffer).not.toHaveBeenCalled();
      expect(reads.blob).toBe(0);
    }
  });

  it('maps status codes to explicit messages, never a blank state', async () => {
    const expected: Array<[number, string]> = [
      [400, 'not-found'], [401, 'unauthorized'], [403, 'forbidden'], [404, 'not-found'], [503, 'unavailable'], [500, 'unknown'],
    ];
    for (const [status, code] of expected) {
      vi.stubGlobal('fetch', vi.fn(async () => res({ status })));
      const { result } = renderHook(() => useDocumentBlob('file', 'doc-e'));
      await waitFor(() => expect(result.current.status).toBe('error'));
      const s = result.current as { code: string; message: string };
      expect({ status, code: s.code }).toEqual({ status, code });
      expect(s.message.length).toBeGreaterThan(0);
    }
  });

  it('issues no request for an unknown kind', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useDocumentBlob(undefined, 'doc-1'));
    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('issues no request until enabled', async () => {
    const fetchMock = vi.fn(async () => res({}));
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useDocumentBlob('file', 'doc-1', false));
    expect(result.current.status).toBe('loading');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('aborts and revokes the blob on unmount', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => res({})));
    const { result, unmount } = renderHook(() => useDocumentBlob('file', 'doc-1'));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:fake');
    expect(aborted).toBe(true);
  });

  it('sends the Bearer token', async () => {
    const fetchMock = vi.fn(async () => res({}));
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useDocumentBlob('file', 'doc-1'));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/documentation/files/doc-1/content');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer t');
  });
});

describe('streamToDisk', () => {
  it('is silent when the user cancels the picker', async () => {
    const err = new DOMException('cancel', 'AbortError');
    vi.stubGlobal('showSaveFilePicker', vi.fn(async () => { throw err; }));
    await expect(streamToDisk('file', 'doc-1', 'big.pdf')).resolves.toBeUndefined();
  });

  it('aborts the writable when the fetch fails, so no truncated file is left behind', async () => {
    const abort = vi.fn(async () => {});
    const writable = { abort } as unknown as WritableStream<Uint8Array> & { abort: () => Promise<void> };
    vi.stubGlobal('showSaveFilePicker', vi.fn(async () => ({ createWritable: async () => writable })));
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 503, body: null } as unknown as Response)));
    await expect(streamToDisk('file', 'doc-1', 'big.pdf')).rejects.toThrow();
    expect(abort).toHaveBeenCalled();
  });

  it('sanitizes the suggested filename to ASCII without path separators', async () => {
    const picker = vi.fn(async () => ({ createWritable: async () => ({ abort: async () => {} } as never) }));
    vi.stubGlobal('showSaveFilePicker', picker);
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, body: null } as unknown as Response)));
    await streamToDisk('file', 'doc-1', 'a/b\\c:fée*.pdf').catch(() => {});
    expect(picker).toHaveBeenCalledWith({ suggestedName: 'a_b_c_f_e_.pdf' });
  });

  it('streams a fresh request to disk on success', async () => {
    const chunks: Uint8Array[] = [];
    const writable = {
      abort: vi.fn(async () => {}),
    } as unknown as WritableStream<Uint8Array> & { abort: () => Promise<void> };
    const body = { pipeTo: vi.fn(async (w: unknown) => { chunks.push(PDF); expect(w).toBe(writable); }) };
    vi.stubGlobal('showSaveFilePicker', vi.fn(async () => ({ createWritable: async () => writable })));
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, headers: new Headers(), body } as unknown as Response));
    vi.stubGlobal('fetch', fetchMock);
    await streamToDisk('file', 'doc-1', 'big.pdf');
    expect(fetchMock).toHaveBeenCalledTimes(1); // a FRESH request, not a reused aborted one
    expect(body.pipeTo).toHaveBeenCalled();
    expect(writable.abort).not.toHaveBeenCalled();
    expect(chunks).toHaveLength(1);
  });
});
