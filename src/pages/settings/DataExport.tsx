import { useState } from 'react';
import { longJob } from '../../loading/Progress';
import { Busy } from '../../loading/Busy';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { api } from '../../services/api';
import { ask } from './firm';
import { Page, Waiting } from './parts';

const LISTS = [
  ['clients', 'Clients', 'Name, company, phone, email, stage, owner, follow-up date and your own fields.'],
  ['files', 'Files', 'Case ID, client, stage, dates, who works on it, and each document with its status.'],
  ['invoices', 'Invoices', 'Number, client, dates, tax, total and what is still open.'],
  ['payments', 'Payments', 'Date, client, invoice, amount and how it was paid.'],
] as const;
type List = (typeof LISTS)[number][0];

export function DataExport() {
  const { data, isError, refetch } = useQuery({ queryKey: ['firm', 'export'], staleTime: 0, queryFn: () => ask<Record<List, number>>('get', 'firm/export') });
  const [busy, setBusy] = useState<List>(), [failed, setFailed] = useState<List>();
  const download = async (list: List) => {
    setBusy(list); setFailed(undefined);
    try {
      const { data: blob } = await longJob({ name: `Exporting ${list}`, job: `export-${list}`, units: data![list], each: 0.002 },
        (measured) => api.get<Blob>(`/api/v1/firm/export/${list}`, { responseType: 'blob', onDownloadProgress: ({ loaded, total }) => { if (total) measured(loaded, total); } }));
      const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${list}-${new Date().toLocaleDateString('en-CA')}.csv` });
      link.click(); URL.revokeObjectURL(link.href);
    } catch { setFailed(list); } finally { setBusy(undefined); }
  };
  return (
    <Page title="Data export" lead="Everything your firm entered, as tables that open in Excel. The uploaded documents themselves and the Recycle Bin are not included.">
      {!data ? <Waiting failed={isError} again={() => void refetch()} /> : (
        <ul className="settings-rows">
          {LISTS.map(([list, name, what]) => (
            <li key={list}>
              <div><strong>{name}</strong><p>{what}</p>{failed === list && <p className="field-error" role="alert">The download stopped. Try again.</p>}</div>
              <span className="settings-count">{data[list].toLocaleString('en-IN')}</span>
              <button type="button" className="btn btn-secondary" aria-label={`Download ${name.toLowerCase()}`} aria-busy={busy === list} disabled={!data[list] || !!busy} onClick={() => void download(list)}><Download size={14} strokeWidth={1.75} aria-hidden="true" /><Busy on={busy === list} say="Preparing">Download</Busy></button>
            </li>
          ))}
        </ul>
      )}
      <p className="settings-note">Each download is written in the activity log with your name. Whoever has the table has your clients’ details, so keep it safe.</p>
    </Page>
  );
}
