import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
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
      display: 'flex', flexDirection: 'column', gap: '12px', height: '100vh',
      alignItems: 'center', justifyContent: 'center', padding: '24px', textAlign: 'center',
      font: '14px/1.5 system-ui, sans-serif', color: '#374151',
    }}>
      {children}
    </div>
  );
}

const fmtMB = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

export function DocumentPreviewPage() {
  const { kind, id } = useParams<{ kind: string; id: string }>();
  const valid = isDocumentKind(kind);
  const state = useDocumentBlob(valid ? (kind as DocumentKind) : undefined, id);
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

  if (!valid) {
    return <Centered><strong>This document link is not valid.</strong></Centered>;
  }

  if (state.status === 'loading') {
    return (
      <Centered>
        <div style={{
          width: 32, height: 32, border: '2px solid #e5e7eb', borderTopColor: '#111827',
          borderRadius: '50%', animation: 'spin 1s linear infinite',
        }} />
        <span>Opening document…</span>
      </Centered>
    );
  }

  if (state.status === 'error') {
    return (
      <Centered>
        <strong>{state.message}</strong>
        {state.code === 'unavailable' && <button onClick={() => window.location.reload()}>Try again</button>}
      </Centered>
    );
  }

  if (state.status === 'too-large') {
    return (
      <Centered>
        <strong>{state.fileName}</strong>
        <span>
          This file is {state.size !== null ? fmtMB(state.size) : 'of an unknown size'} and is too
          large to preview in the browser.
        </span>
        {canStreamToDisk()
          ? (
            <>
              <button onClick={onSave} disabled={saving}>
                {saving ? 'Saving…' : 'Save to disk'}
              </button>
              {saveError && <span style={{ color: '#b91c1c' }}>{saveError}</span>}
            </>
          )
          : <span>Use “Download All” on the case to download this document.</span>}
      </Centered>
    );
  }

  // state.status === 'ready'
  if (!state.inline) {
    return (
      <Centered>
        <strong>{state.fileName}</strong>
        <span>This file type cannot be previewed, so it has been downloaded.</span>
        <a href={state.blobUrl} download={state.fileName}>Download again</a>
      </Centered>
    );
  }

  if (state.contentType.startsWith('image/')) {
    return (
      <div style={{ display: 'flex', height: '100vh', alignItems: 'center', justifyContent: 'center', background: '#111827' }}>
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
