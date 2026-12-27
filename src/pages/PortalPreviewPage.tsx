import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { api } from '../services/api';
import { FileView, PortalFrame, PortalLead, type PortalFile, type PortalFirm } from '../portal/FileView';
import { words, type Lang } from '../portal/words';
import '../portal/page/page.css';
import './portal-preview.css';

interface Preview { firm: PortalFirm & { open: boolean }; file: PortalFile | null; live: boolean; phoneEnds: string | null }

/** Whether this client can open the file at this moment, and with what. */
function access({ firm, file, live, phoneEnds }: Preview) {
  if (!file) return 'This file is closed. The client reads this page.';
  if (!firm.open) return 'Clients cannot open files now. Your Client Portal is closed in Settings.';
  if (!phoneEnds) return 'The client cannot open this yet. This file has no mobile number.';
  if (!live) return 'The client cannot open this yet. It opens with the first message or document you show them.';
  return `The client can open this with the mobile number ending ${phoneEnds}.`;
}

/** The client's own page, drawn by the same code, under a bar that only staff see. */
export function PortalPreviewPage() {
  const { caseId = '' } = useParams<{ caseId: string }>();
  const navigate = useNavigate(), first = useLocation().key === 'default';
  const [size, setSize] = useState<'phone' | 'computer'>('phone');
  const [chosen, choose] = useState<Lang>();
  const { data, error, refetch } = useQuery<Preview>({
    queryKey: ['portal-preview', caseId], gcTime: 0, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false, // each answer is written to the activity log
    queryFn: async () => (await api.get(`/api/v1/portal/file/${encodeURIComponent(caseId)}`)).data,
  });
  const lang = chosen ?? data?.firm.language ?? 'en', other = lang === 'en' ? 'hi' : 'en';
  const back = () => (first ? navigate('/documentation') : navigate(-1));
  const status = (error as { response?: { status?: number } } | null)?.response?.status;
  return (
    <div className="staff-preview" data-size={size}>
      <header className="staff-bar">
        <button type="button" onClick={back}>Back</button>
        <h1>Portal preview</h1>
        <p role="status">{data ? access(data) : error ? '' : 'Loading…'}</p>
        {data && <div className="staff-size" role="group" aria-label="Size of the preview">
          {(['phone', 'computer'] as const).map((s) => <button key={s} type="button" aria-pressed={size === s} onClick={() => setSize(s)}>{s === 'phone' ? 'Phone' : 'Computer'}</button>)}
        </div>}
      </header>
      <div className="staff-stage">
        {error ? (
          <div className="staff-problem">
            <h2>{status === 404 ? 'There is no file with this Case ID' : status === 403 ? 'You cannot preview this file' : 'The preview could not load'}</h2>
            <p>{status === 404 ? <>Nothing was found for <span translate="no">{caseId}</span>. Check the Case ID, or the file may belong to a colleague.</> : status === 403 ? 'Ask an admin for the permission to preview client portals.' : 'Check your internet, then try again.'}</p>
            {status !== 404 && status !== 403 && <button type="button" className="action" onClick={() => refetch()}>Try again</button>}
          </div>
        ) : data && (
          <div className="staff-sheet" role="region" aria-label="The client’s page" tabIndex={0}>
            <PortalFrame firm={data.firm} lang={lang} tools={<>
              {data.file && <button type="button" className="portal-tool" onClick={back}>{words[lang].close}</button>}
              <button type="button" className="portal-tool" lang={other} onClick={() => choose(other)}>{other === 'hi' ? 'हिन्दी' : 'English'}</button>
            </>}>
              {data.file
                ? <FileView firm={data.firm} file={data.file} lang={lang} sealSize={size === 'phone' ? 320 : 440} />
                : <PortalLead firm={data.firm} title={words[lang].over}><p>{words[lang].overWhy(data.firm.name)}</p></PortalLead>}
            </PortalFrame>
          </div>
        )}
      </div>
    </div>
  );
}
