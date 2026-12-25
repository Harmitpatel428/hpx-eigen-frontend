import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useState, type ReactNode } from 'react';
import { render, screen, waitFor, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Token presence is the only client-side input to this page; the server authorizes every byte.
const auth = vi.hoisted(() => ({ token: 't' as string | null }));
vi.mock('../auth/storage/tokenStorage', () => ({
  tokenStorage: { get: () => (auth.token ? { accessToken: auth.token, userId: 'u1' } : null) },
}));
vi.mock('../services/http', () => ({ API_BASE_URL: '' }));

import { DocumentPreviewPage } from './DocumentPreviewPage';
import { AuthContext } from '../auth/context/AuthContext';

function res(status: number): Response {
  const bytes = new Uint8Array([0x25, 0x50, 0x44, 0x46]);
  return {
    ok: status < 400, status,
    headers: new Headers({ 'Content-Type': 'application/pdf', 'Content-Length': String(bytes.length),
      'Content-Disposition': 'inline; filename="statement.pdf"' }),
    blob: async () => new Blob([bytes], { type: 'application/pdf' }),
    arrayBuffer: async () => bytes.buffer, body: null,
  } as unknown as Response;
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/documents/:kind/:id/preview" element={<DocumentPreviewPage />} />
        <Route path="/login" element={<div>LOGIN PAGE</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  auth.token = 't';
  (URL as unknown as { createObjectURL: unknown }).createObjectURL = vi.fn(() => 'blob:fake');
  (URL as unknown as { revokeObjectURL: unknown }).revokeObjectURL = vi.fn();
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('viewer route placement', () => {
  it('is registered in App.tsx, NOT behind ProtectedApp/ProtectedRoute (no /users/me wait)', () => {
    const app = readFileSync(resolve(__dirname, '../App.tsx'), 'utf8');
    const prot = readFileSync(resolve(__dirname, '../ProtectedApp.tsx'), 'utf8');
    expect(app).toContain('path="/documents/:kind/:id/preview"');
    expect(prot).not.toContain('/documents/:kind/:id/preview');
  });
});

describe('DocumentPreviewPage outside the guard', () => {
  it('with no token, goes to /login and issues no request', async () => {
    auth.token = null;
    const fetchMock = vi.fn(async () => res(200));
    vi.stubGlobal('fetch', fetchMock);
    renderAt('/documents/file/doc-1/preview');
    await waitFor(() => expect(screen.getByText('LOGIN PAGE')).toBeTruthy());
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([['anyone, when nobody was signed in', null, 'anyone'], ['the same person, when their session is over', 't', 'u1']])('the document waits for %s', async (_, token, whom) => {
    auth.token = token;
    vi.stubGlobal('fetch', vi.fn(async () => res(401)));
    const Login = () => <output>{JSON.stringify(useLocation().state)}</output>;
    render(
      <MemoryRouter initialEntries={['/documents/file/doc-1/preview']}>
        <Routes><Route path="/documents/:kind/:id/preview" element={<DocumentPreviewPage />} /><Route path="/login" element={<Login />} /></Routes>
      </MemoryRouter>,
    );
    expect(JSON.parse((await screen.findByRole('status')).textContent!)).toEqual({ to: '/documents/file/doc-1/preview', for: whom });
  });

  it('on a 401 from the server, goes to /login', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => res(401)));
    renderAt('/documents/file/doc-1/preview');
    await waitFor(() => expect(screen.getByText('LOGIN PAGE')).toBeTruthy());
  });

  it('starts the content request immediately on mount — no AuthProvider or /users/me needed', async () => {
    const fetchMock = vi.fn(async () => res(200));
    vi.stubGlobal('fetch', fetchMock);
    renderAt('/documents/file/doc-1/preview');           // rendered with NO AuthProvider at all
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/v1/documentation/files/doc-1/content');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer t');
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/users/me'))).toBe(false);
  });

  it('logging out while a document is open sends the tab to /login, discarding the document', async () => {
    // Mirror the real AuthProvider: its STATE changes while `children` is the same element, so React
    // re-renders only AuthContext consumers. (A top-level rerender would re-run the page regardless and
    // pass without the fix.)
    let setAuthValue: (v: unknown) => void = () => {};
    function TestAuthProvider({ children }: { children: ReactNode }) {
      const [value, set] = useState<unknown>({ status: 'AUTHENTICATED' });
      setAuthValue = set;
      return <AuthContext.Provider value={value as never}>{children}</AuthContext.Provider>;
    }
    vi.stubGlobal('fetch', vi.fn(async () => res(200)));
    render(
      <TestAuthProvider>
        <MemoryRouter initialEntries={['/documents/file/doc-1/preview']}>
          <Routes>
            <Route path="/documents/:kind/:id/preview" element={<DocumentPreviewPage />} />
            <Route path="/login" element={<div>LOGIN PAGE</div>} />
          </Routes>
        </MemoryRouter>
      </TestAuthProvider>,
    );
    await waitFor(() => expect(document.querySelector('iframe')).toBeTruthy());   // document is showing
    auth.token = null;                                       // logout clears stored tokens...
    act(() => setAuthValue({ status: 'UNAUTHENTICATED' }));  // ...and AuthContext moves to UNAUTHENTICATED
    await waitFor(() => expect(screen.getByText('LOGIN PAGE')).toBeTruthy());
    expect(document.querySelector('iframe')).toBeNull();     // the document is gone from the tab
  });

  it('a Process file is fetched from the Process route, not Documentation', async () => {
    const fetchMock = vi.fn(async () => res(200));
    vi.stubGlobal('fetch', fetchMock);
    renderAt('/documents/process-file/doc-1/preview');
    await waitFor(() => expect(document.querySelector('iframe')).toBeTruthy());
    expect((fetchMock.mock.calls[0] as unknown[])[0]).toBe('/api/v1/process/files/doc-1/content');
  });

  it.each([
    [404, 'This file is missing or no longer available.', false],
    [503, 'Document storage is temporarily unavailable. Please try again shortly.', true],
    [500, 'The document could not be loaded. Please try again.', true],
  ])('on a %i says what happened; a retry is offered only when it can help', async (status, message, retry) => {
    vi.stubGlobal('fetch', vi.fn(async () => res(status)));
    renderAt('/documents/process-file/doc-1/preview');
    await waitFor(() => expect(screen.getByText(message)).toBeTruthy());
    expect(!!screen.queryByRole('button', { name: 'Try again' })).toBe(retry);
  });

  it('on a 403 shows the permission message (the server enforces doc:view)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => res(403)));
    renderAt('/documents/file/doc-1/preview');
    await waitFor(() => expect(screen.getByText('You do not have permission to view this document.')).toBeTruthy());
  });
});
