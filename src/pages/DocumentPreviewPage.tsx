import { useContext, useEffect, useState } from 'react';
import { Busy } from '../loading/Busy';
import { Navigate, useLocation, useParams } from 'react-router-dom';
import { tokenStorage } from '../auth/storage/tokenStorage';
import { AuthContext } from '../auth/context/AuthContext';
import type { Wanted } from '../auth/session';
import {
  useDocumentBlob, isDocumentKind, canStreamToDisk, streamToDisk,
  type DocumentKind,
} from '../hooks/useDocumentBlob';

/**
 * Standalone document viewer, opened in a new tab at /documents/:kind/:id/preview.
 *
 * Replaces opening a presigned R2 URL directly. The address bar now holds a clean app route with
 * no credential in it: nothing to share, nothing useful in history, and a refresh re-fetches and
 * therefore re-authorizes. It renders outside AppLayout — this is a viewer tab, not a page in the
 * shell.
 */

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div style={{
      display: 'flex', flexDirection: 'column', gap: '12px', width: '100%', height: '100vh',
      alignItems: 'center', justifyContent: 'center', padding: '24px', textAlign: 'center',
      fontSize: 14, color: 'var(--text-secondary)',
    }}>
      {children}
    </div>
  );
}

const fmtMB = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

export function DocumentPreviewPage() {
  const { kind, id } = useParams<{ kind: string; id: string }>();
  const valid = isDocumentKind(kind);
  // This route sits OUTSIDE ProtectedRoute on purpose (App.tsx): under it, the fetch could not start
  // until the app booted and /users/me returned — ~0.6 s on every open, and ~10.7 s when /users/me
  // stalled (both measured in prod). Nothing is weakened: the server re-checks the Bearer token,
  // session, permission, tenant and case ACL on EVERY request. The client only needs a token to send.
  // Subscribe to auth state WITHOUT waiting on it (never gate on RESTORING — that was the slowdown).
  // A logout — here, in another tab, or a failed token refresh — changes this context and re-renders
  // the page; the token check below then sends the tab to /login and the document is discarded, as the
  // old guarded route did. Without this, an open document survived logout on a shared machine.
  useContext(AuthContext);
  const hasToken = !!tokenStorage.get()?.accessToken;
  const { pathname } = useLocation();
  const [whom] = useState(() => tokenStorage.get()?.userId ?? 'anyone');
  const state = useDocumentBlob(valid ? (kind as DocumentKind) : undefined, id, hasToken);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // The tab title is the filename — the one thing a blob: URL cannot show by itself.
  useEffect(() => {
    if (state.status === 'ready' || state.status === 'too-large') {
      document.title = state.fileName;
    }
  }, [state]);

  // A non-renderable type (Office, ZIP, anything the server marked attachment) downloads instead
  // of rendering. Done from the viewer tab so the user still gets the file they clicked.
  useEffect(() => {
    if (state.status !== 'ready' || state.inline) return;
    const a = document.createElement('a');
    a.href = state.blobUrl;
    a.download = state.fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }, [state]);

  const onSave = async () => {
    if (!valid || !id || state.status !== 'too-large') return;
    setSaving(true);
    setSaveError(null);
    try {
      await streamToDisk(kind as DocumentKind, id, state.fileName);
    } catch {
      setSaveError('The download could not be completed.');
    } finally {
      setSaving(false);
    }
  };

  // No session to send, or the server says the session is gone: go sign in, as ProtectedRoute did.
  // A 401 here means that the session itself is over: sessionFetch has refreshed an old token before.
  if (!hasToken || (state.status === 'error' && state.code === 'unauthorized')) {
    return <Navigate to="/login" replace state={{ to: pathname, for: whom } satisfies Wanted} />;
  }

  if (!valid) {
    return <Centered><strong style={{ color: 'var(--text-primary)' }}>This document link is not valid.</strong></Centered>;
  }

  if (state.status === 'loading') {
    return (
      <Centered>
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-gray-200 border-t-gray-900" />
        <span>Opening document…</span>
      </Centered>
    );
  }

  if (state.status === 'error') {
    return (
      <Centered>
        <strong style={{ color: 'var(--text-primary)' }}>{state.message}</strong>
        {(state.code === 'unavailable' || state.code === 'unknown') && <button type="button" className="btn btn-secondary" onClick={() => window.location.reload()}>Try again</button>}
      </Centered>
    );
  }

  if (state.status === 'too-large') {
    return (
      <Centered>
        <strong style={{ color: 'var(--text-primary)' }}>{state.fileName}</strong>
        <span>
          This file is {state.size !== null ? fmtMB(state.size) : 'of an unknown size'} and is too
          large to preview in the browser.
        </span>
        {canStreamToDisk()
          ? (
            <>
              <button type="button" className="btn btn-primary" onClick={onSave} disabled={saving}>
                <Busy on={saving} say="Saving">Save to disk</Busy>
              </button>
              {saveError && <span style={{ color: 'var(--color-danger)' }}>{saveError}</span>}
            </>
          )
          : <span>Use “{kind === 'process-file' ? 'Download' : 'Download All'}” on the case to download this document.</span>}
      </Centered>
    );
  }

  // state.status === 'ready'
  if (!state.inline) {
    return (
      <Centered>
        <strong style={{ color: 'var(--text-primary)' }}>{state.fileName}</strong>
        <span>This file type cannot be previewed, so it has been downloaded.</span>
        <a className="btn btn-secondary" href={state.blobUrl} download={state.fileName}>Download again</a>
      </Centered>
    );
  }

  if (state.contentType.startsWith('image/')) {
    return (
      <div style={{ display: 'flex', width: '100vw', height: '100vh', alignItems: 'center', justifyContent: 'center', background: '#111827' }}>
        <img src={state.blobUrl} alt={state.fileName} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
      </div>
    );
  }

  return (
    <iframe
      src={state.blobUrl}
      title={state.fileName}
      style={{ width: '100vw', height: '100vh', border: 'none', background: '#fff' }}
    />
  );
}

export default DocumentPreviewPage;
