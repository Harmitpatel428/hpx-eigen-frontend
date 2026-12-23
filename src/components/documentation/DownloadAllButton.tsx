import { useState } from 'react';
import { Download } from 'lucide-react';
import { toast } from '../notifications/notify';
import { tokenStorage } from '../../auth/storage/tokenStorage';
import { API_BASE_URL } from '../../services/http';
import { filenameFromDisposition, mimeEssence, saveBlob } from '../../hooks/useDocumentBlob';

const UNFINISHED = 'The download did not finish. Try again, or download the files one at a time.';

/**
 * Streams the case's documents as one ZIP. Tracks received bytes against the X-Total-Bytes header for a
 * determinate in-button progress (indeterminate only if the server reports no total).
 *
 * ponytail: the whole ZIP is buffered in browser memory (fetch chunks → Blob) before the save prompt — fine
 * for the 5 MB-capped documents here. If cases ever hold hundreds of MB, switch to the File System Access
 * streaming API (showSaveFilePicker + WritableStream) to avoid holding it all in memory.
 */
export function DownloadAllButton({ caseId, docCount, department = 'documentation' }: {
  caseId: string; docCount: number;
  /** Whose access rule the server applies; each department has its own route. */
  department?: 'documentation' | 'process';
}) {
  const [progress, setProgress] = useState<number | null>(null); // null = idle; -1 = indeterminate; 0-100 = %

  const busy = progress !== null;

  const run = async () => {
    setProgress(0);
    try {
      const token = tokenStorage.get()?.accessToken;
      const res = await fetch(`${API_BASE_URL}/api/v1/${department}/cases/${caseId}/documents/download-all`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok || !res.body) {
        toast.error(res.status === 409 ? 'This case has no documents to download.' : 'Could not prepare the download.');
        return;
      }
      if (mimeEssence(res.headers.get('Content-Type')) === 'text/html') throw new Error(); // a page answered, not the API

      const total = Number(res.headers.get('X-Total-Bytes')) || 0;
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let received = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          received += value.length;
          setProgress(total > 0 ? Math.min(99, Math.round((received / total) * 100)) : -1);
        }
      }

      saveBlob(new Blob(chunks as BlobPart[], { type: 'application/zip' }),
        filenameFromDisposition(res.headers.get('Content-Disposition')) ?? 'documents.zip');
      toast.success('Documents downloaded');
    } catch {
      toast.error(UNFINISHED);
    } finally {
      setProgress(null);
    }
  };

  const label = !busy
    ? 'Download All'
    : progress === -1 ? 'Downloading…'
    : progress === 0 ? 'Preparing…'
    : `Downloading ${progress}%`;

  return (
    <button
      type="button"
      className="btn btn-ghost"
      disabled={docCount === 0 || busy}
      title={docCount === 0 ? 'No files uploaded yet' : undefined}
      onClick={run}
      style={{ height: 28, paddingInline: 12, fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}
    >
      <Download size={13} /> {label}
    </button>
  );
}
