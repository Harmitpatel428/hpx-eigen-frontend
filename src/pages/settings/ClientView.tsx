import { useEffect, useState } from 'react';
import { Field } from '../../forms/Field';
import { FileView, PortalFrame, PortalLead, type PortalFile } from '../../portal/FileView';
import { words } from '../../portal/words';
import type { FirmRecord } from './firm';
import '../../account/account.css';
import '../../portal/page/page.css';

/** The value once typing has paused, so that the seal is engraved per name and not per letter. */
function useSettled(value: string): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => { const pause = setTimeout(() => setSettled(value), 300); return () => clearTimeout(pause); }, [value]);
  return settled;
}

const example = ({ casePrefix, portal }: FirmRecord, whole: boolean): PortalFile => ({
  caseNumber: `${casePrefix}-7K3M-92QD`, state: 'PROCESSING', done: 3, needed: 0, late: false,
  expected: portal.showExpected ? '2027-01-12' : null,
  history: whole ? [{ at: '2026-12-14', step: 'RECEIVED' }, { at: '2026-12-19', step: 'PROCESSING' }] : [],
  documents: whole && portal.showDocuments ? [{ name: 'PAN card', state: 'ACCEPTED' }, { name: 'Factory plan', state: 'RECEIVED' }] : null,
  updates: whole && portal.showUpdates ? [{ at: '2026-12-21', text: 'We sent your application today.' }] : null,
});

/** The client page itself, drawn from what is typed and not saved yet. `screen`: a client's file, or the first page. */
export function ClientView({ firm, screen = 'file', whole = false }: { firm: FirmRecord; screen?: 'file' | 'first'; whole?: boolean }) {
  const lang = firm.portal.language, say = words[lang], sealOf = useSettled(firm.name);
  const shown = { ...firm, language: lang, welcome: firm.portal.welcome };
  return (
    <div className="mini-page" inert>
      <PortalFrame firm={shown} lang={lang}>
        {!firm.portal.open ? <PortalLead firm={shown} title={say.shut}><p>{say.shutWhy(firm.name)}</p></PortalLead>
          : screen === 'file' ? <FileView firm={shown} lang={lang} cut="all" sealOf={sealOf} file={example(firm, whole)} />
          : (
            <PortalLead firm={shown} title={say.where}>
              {firm.portal.welcome && <p>{firm.portal.welcome}</p>}
              <div className="portal-form">
                <Field label={say.caseId} placeholder={`${firm.casePrefix}-XXXX-XXXX`} readOnly />
                <Field label={say.phone} hint={say.phoneHint(firm.name)} readOnly />
                <span className="action">{say.show}</span>
              </div>
            </PortalLead>
          )}
      </PortalFrame>
    </div>
  );
}
