import { useState } from 'react';
import { Busy } from '../../loading/Busy';
import { longJob } from '../../loading/Progress';
import { Download } from 'lucide-react';
import { toast } from '../notifications/notify';
import { API_BASE_URL } from '../../services/http';
import { sessionFetch } from '../../services/sessionFetch';
import { filenameFromDisposition, mimeEssence, saveBlob } from '../../hooks/useDocumentBlob';

const UNFINISHED = 'The download did not finish. Try again, or download the files one at a time.';

/**
 * Streams the case's documents as one ZIP. Tracks received bytes against the X-Total-Bytes header for a
 * measured bar (a guessed one only if the server reports no total).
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
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setBusy(true);
    let why = UNFINISHED;
    try {
      const name = `Downloading ${docCount} document${docCount !== 1 ? 's' : ''}`;
      await longJob({ name, job: 'download-all', units: docCount, each: 0.5 }, async (measured) => {
        const res = await sessionFetch(`${API_BASE_URL}/api/v1/${department}/cases/${caseId}/documents/download-all`);
        if (!res.ok || !res.body) {
          why = res.status === 409 ? 'This case has no documents to download.' : 'Could not prepare the download.';
          throw new Error();
        }
        if (mimeEssence(res.headers.get('Content-Type')) === 'text/html') throw new Error(); // a page answered, not the API

        const total = Number(res.headers.get('X-Total-Bytes')) || 0;
        const reader = res.body.getReader();
        const chunks: Uint8Array[] = [];
        let received = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          received += value.length;
          if (total > 0) measured(received, Math.max(total, received));
        }

        saveBlob(new Blob(chunks as BlobPart[], { type: 'application/zip' }),
          filenameFromDisposition(res.headers.get('Content-Disposition')) ?? 'documents.zip');
      });
      toast.success('Documents downloaded');
    } catch {
      toast.error(why);
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      className="btn btn-ghost"
      disabled={docCount === 0 || busy}
      title={docCount === 0 ? 'No files uploaded yet' : undefined}
      onClick={run}
      style={{ height: 28, paddingInline: 12, fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}
    >
      <Busy on={busy} say="Downloading"><Download size={13} /> Download All</Busy>
    </button>
  );
}
