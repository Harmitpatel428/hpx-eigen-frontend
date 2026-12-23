import { useEffect, useRef, useState } from 'react';
import { API_BASE_URL } from '../services/http';
import { tokenStorage } from '../auth/storage/tokenStorage';

/**
 * Fetch a document's bytes from the authenticated content endpoint and expose them as a blob: URL.
 *
 * Why a blob and not a URL the browser loads directly: the API authenticates with an
 * `Authorization: Bearer` header (there are no cookies anywhere in this app), so a plain
 * `<iframe src>` or a new-tab navigation would arrive unauthenticated. Fetching with the header and
 * wrapping the result in a Blob keeps the credential out of the URL entirely — nothing is
 * shareable, nothing lands in history, and the blob dies with the tab. Same pattern as
 * DownloadAllButton, which already does this for the ZIP.
 *
 * Security note: a blob: URL inherits the app's origin, so an HTML or SVG blob would be
 * same-origin script execution. The server already forces `attachment` for anything outside its
 * inline whitelist, and this hook re-enforces the same whitelist and builds the Blob with the
 * whitelisted type rather than the response's — so an inline HTML blob is structurally impossible
 * even if the server were wrong.
 */

/** Same stored files, two doors: 'file' needs Documentation access, 'process-file' Process access to the case. */
export type DocumentKind = 'file' | 'process-file';

/**
 * Closed map of kind -> content path. The client never builds an API path from a raw route param,
 * and an unknown kind fails before any request is issued.
 *
 * 'mandate-upload' is added here together with the mandate content endpoint, which is gated on the
 * mandate-scope sign-off (see scripts/mandate-scope-impact.sql).
 */
const CONTENT_PATH: Record<DocumentKind, (id: string) => string> = {
  file: (id) => `/api/v1/documentation/files/${encodeURIComponent(id)}/content`,
  'process-file': (id) => `/api/v1/process/files/${encodeURIComponent(id)}/content`,
};

export function isDocumentKind(v: string | undefined): v is DocumentKind {
  return v !== undefined && Object.prototype.hasOwnProperty.call(CONTENT_PATH, v);
}

/** Must match the server's inline whitelist in src/routes/document-content.helper.ts. */
const INLINE_OK = new Set([
  'application/pdf', 'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'text/plain',
]);

/** Never inline on the app origin, whatever the server says. */
const NEVER_INLINE = new Set(['text/html', 'image/svg+xml', 'application/xhtml+xml']);

/** The MIME essence: parameters stripped, trimmed, lowercased. A parameter must not smuggle a type
 *  past the whitelist, and "Application/PDF" must match. */
export function mimeEssence(v: string | null | undefined): string {
  return String(v ?? '').split(';')[0].trim().toLowerCase();
}

/** Mirrors DOCUMENT_POLICY.MAX_FILE_SIZE_BYTES. Above this we never buffer into a Blob. */
export const VIEWER_BLOB_MAX_BYTES = 25 * 1024 * 1024;

/** RFC 6266: prefer filename*, fall back to the ASCII filename. */
export function filenameFromDisposition(cd: string | null): string | null {
  if (!cd) return null;
  const star = /filename\*=UTF-8''([^;]+)/i.exec(cd);
  if (star) { try { return decodeURIComponent(star[1]); } catch { /* fall through */ } }
  const plain = /filename="([^"]*)"/i.exec(cd);
  return plain ? plain[1] : null;
}

export type DocumentBlobState =
  | { status: 'loading' }
  | { status: 'ready'; blobUrl: string; fileName: string; contentType: string; inline: boolean }
  | { status: 'too-large'; fileName: string; size: number | null }
  | { status: 'error'; code: 'unauthorized' | 'forbidden' | 'not-found' | 'empty' | 'unavailable' | 'unknown'; message: string };

type ErrorCode = (DocumentBlobState & { status: 'error' })['code'];

const MESSAGES: Record<ErrorCode, string> = {
  unauthorized: 'Your session has ended. Please sign in again.',
  forbidden: 'You do not have permission to view this document.',
  'not-found': 'This file is missing or no longer available.',
  empty: 'This file is empty.',
  unavailable: 'Document storage is temporarily unavailable. Please try again shortly.',
  unknown: 'The document could not be loaded. Please try again.',
};

/** Why this response is not a document, or null. The API never serves text/html, so HTML means a page
 *  (the app itself, a proxy error) answered in its place, and a 200 on it is not success. */
const refusal = (res: Response): ErrorCode | null =>
  res.status === 401 ? 'unauthorized' :
  res.status === 403 ? 'forbidden' :
  res.status === 404 || res.status === 400 ? 'not-found' :
  res.status === 503 ? 'unavailable' :
  !res.ok || mimeEssence(res.headers.get('Content-Type')) === 'text/html' ? 'unknown' : null;

function authHeader(): Record<string, string> {
  const token = tokenStorage.get()?.accessToken;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export function contentUrl(kind: DocumentKind, id: string): string {
  return `${API_BASE_URL}${CONTENT_PATH[kind](id)}`;
}

/**
 * `enabled` must be false until auth has finished restoring — ProtectedRoute renders null while
 * RESTORING, but a component that mounts with a stale/absent token would otherwise fire a request
 * that 401s for the wrong reason.
 */
export function useDocumentBlob(
  kind: DocumentKind | undefined,
  id: string | undefined,
  enabled = true,
): DocumentBlobState {
  const [state, setState] = useState<DocumentBlobState>({ status: 'loading' });
  const urlRef = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    if (!kind || !isDocumentKind(kind) || !id) {
      setState({ status: 'error', code: 'not-found', message: MESSAGES['not-found'] });
      return;
    }

    const controller = new AbortController();
    let cancelled = false;

    const revoke = () => {
      if (urlRef.current) { URL.revokeObjectURL(urlRef.current); urlRef.current = null; }
    };

    (async () => {
      setState({ status: 'loading' });
      try {
        const res = await fetch(contentUrl(kind, id), {
          headers: authHeader(),
          signal: controller.signal,
        });

        const code = refusal(res);
        if (code) {
          controller.abort();
          if (!cancelled) setState({ status: 'error', code, message: MESSAGES[code] });
          return;
        }

        const cd = res.headers.get('Content-Disposition');
        const fileName = filenameFromDisposition(cd) ?? 'document';

        // Decide on Content-Length BEFORE touching the body, and abort rather than buffer an
        // unbounded or oversized response. Missing / negative / non-numeric all fail closed.
        const len = res.headers.get('Content-Length');
        const size = len === null ? null : Number(len);
        if (size === null || !Number.isFinite(size) || size < 0 || size > VIEWER_BLOB_MAX_BYTES) {
          controller.abort();
          if (!cancelled) setState({ status: 'too-large', fileName, size: Number.isFinite(size as number) ? (size as number) : null });
          return;
        }

        const essence = mimeEssence(res.headers.get('Content-Type'));
        const serverWantsAttachment = (cd ?? '').trim().toLowerCase().startsWith('attachment');
        const inline = !serverWantsAttachment && INLINE_OK.has(essence) && !NEVER_INLINE.has(essence);

        // One copy: the network layer fills the Blob directly. Reading an arrayBuffer and then
        // wrapping it in `new Blob([...])` copied every byte a second time — 65-657 ms on a 4.7 MB
        // PDF, measured in prod.
        const raw = await res.blob();
        if (cancelled) return;
        if (raw.size === 0) { setState({ status: 'error', code: 'empty', message: MESSAGES.empty }); return; }

        // The Blob type comes from OUR whitelist, never from the response: this is what makes an
        // inline html/svg blob on the app origin impossible.
        const safeType = inline
          ? (essence === 'text/plain' ? 'text/plain; charset=utf-8' : essence)
          : 'application/octet-stream';

        revoke();
        // Re-type WITHOUT copying: slice() shares the underlying bytes but takes our type.
        const blobUrl = URL.createObjectURL(raw.slice(0, raw.size, safeType));
        urlRef.current = blobUrl;
        setState({ status: 'ready', blobUrl, fileName, contentType: safeType, inline });
      } catch (err) {
        if ((err as DOMException)?.name === 'AbortError') return; // ours, or an unmount
        if (!cancelled) setState({ status: 'error', code: 'unknown', message: MESSAGES.unknown });
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
      revoke();
    };
  }, [kind, id, enabled]);

  return state;
}

/** Hand bytes to the browser's own save. */
export function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * Save a document to the user's device under its original name, whatever its type. Rejects with a
 * message ready to show.
 *
 * ponytail: held in memory until saved, fine under the 25 MB upload cap; use streamToDisk if it grows.
 */
export async function saveDocument(kind: DocumentKind, id: string): Promise<void> {
  let code: ErrorCode = 'unknown';
  try {
    const res = await fetch(contentUrl(kind, id), { headers: authHeader() });
    const refused = refusal(res);
    if (refused) { code = refused; throw new Error(); }
    saveBlob(await res.blob(), filenameFromDisposition(res.headers.get('Content-Disposition')) ?? 'document');
  } catch {
    throw new Error(MESSAGES[code]);
  }
}

/**
 * Stream a document straight to disk, bypassing the Blob entirely. Used for a file above the
 * viewer cap, and for an explicit download of one that is not inline-renderable.
 *
 * Issues a FRESH request: the oversize path aborts its response before reading the body, so there
 * is nothing left to reuse.
 *
 * ponytail: File System Access API is Chromium-only. Callers fall back to Download All elsewhere —
 * a cross-browser streaming save needs a service worker, a whole subsystem for a path no stored
 * file reaches under the 25 MB upload cap.
 */
export function canStreamToDisk(): boolean {
  return typeof (window as { showSaveFilePicker?: unknown }).showSaveFilePicker === 'function';
}

export async function streamToDisk(kind: DocumentKind, id: string, fileName: string): Promise<void> {
  type Picker = (o: { suggestedName?: string }) => Promise<{ createWritable: () => Promise<WritableStream<Uint8Array> & { abort: () => Promise<void> }> }>;
  const picker = (window as unknown as { showSaveFilePicker: Picker }).showSaveFilePicker;

  // The picker rejects path separators and control characters; send the sanitized ASCII name.
  const suggestedName = (fileName || 'document').replace(/[/\\:*?"<>|]/g, '_').replace(/[^\x20-\x7e]/g, '_');

  let handle: Awaited<ReturnType<Picker>>;
  try {
    handle = await picker({ suggestedName });
  } catch (err) {
    if ((err as DOMException)?.name === 'AbortError') return; // user cancelled: silent, not an error
    throw err;
  }

  const writable = await handle.createWritable();
  try {
    const res = await fetch(contentUrl(kind, id), { headers: authHeader() });
    if (refusal(res) || !res.body) throw new Error('Could not start the download.');
    await res.body.pipeTo(writable);
  } catch (err) {
    // createWritable() already created/truncated the target file. Without abort() the user is left
    // with a zero-length or half-written file that looks like a successful download.
    await writable.abort().catch(() => {});
    throw err;
  }
}
