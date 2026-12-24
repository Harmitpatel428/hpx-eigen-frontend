import type { ReactNode } from 'react';
import { firmStyle } from '../brand/color';
import { FirmMark, Seal } from '../brand/Seal';
import { showPhone } from '../domain/identity';
import { day, lead, words, type Lang } from './words';
import './file.css';

export interface PortalFirm {
  name: string;
  color: string | null;
  logoUrl: string | null;
  language: Lang;
  welcome: string | null;
  contact: { email: string | null; phone: string | null; address: string | null };
}

export interface PortalFile {
  caseNumber: string;
  state: 'ARRIVED' | 'IN_REVIEW' | 'VERIFIED' | 'PROCESSING' | 'BACK' | 'COMPLETED';
  /** Finished stages, 0 to 5. */
  done: number;
  /** Documents the client has to send. null: something is open that the firm has not shown. */
  needed: number | null;
  late: boolean;
  expected: string | null;
  /** Oldest first. Only moments that were really recorded. */
  history: { at: string; step: 'RECEIVED' | 'IN_REVIEW' | 'VERIFIED' | 'PROCESSING' | 'BACK' | 'COMPLETED' }[];
  /** null: the firm does not show these. */
  documents: { name: string; state: 'SEND' | 'SEND_AGAIN' | 'RECEIVED' | 'ACCEPTED' }[] | null;
  updates: { at: string; text: string }[] | null;
}

/** The firm's own page around whatever a client reads: its name on top, its contact details below. */
export function PortalFrame({ firm, lang, tools, children }: { firm: PortalFirm; lang: Lang; tools?: ReactNode; children: ReactNode }) {
  const { phone, email, address } = firm.contact;
  return (
    <div className="portal firm" lang={lang} style={firmStyle(firm.color)}>
      <header className="portal-top">
        <FirmMark name={firm.name} color={firm.color} logoUrl={firm.logoUrl} size={36} />
        <p className="portal-name">{firm.name}</p>
        {tools}
      </header>
      <main className="portal-body">{children}</main>
      <footer className="portal-end">
        {(phone || email) && (
          <p className="portal-contact">
            <span>{words[lang].questions}</span>
            {phone && <a href={`tel:${phone}`}>{showPhone(phone)}</a>}
            {email && <a href={`mailto:${email}`}>{email}</a>}
          </p>
        )}
        {address && <p>{address}</p>}
      </footer>
    </div>
  );
}

function Rows({ title, note, children }: { title: string; note?: string | null; children: ReactNode }) {
  return (
    <section className="file-rows" aria-label={title}>
      <h2>{title}</h2>
      <ul>{children}</ul>
      {note && <p>{note}</p>}
    </section>
  );
}

const toSend = (doc: { state: string }) => doc.state === 'SEND' || doc.state === 'SEND_AGAIN';

/**
 * One client's file. Sign-up, Settings, the staff preview and the portal itself all show this same view,
 * so a preview is what the client sees. `cut`: which rings engrave themselves on arrival. `sealOf`: the name
 * the seal is drawn from, where that waits for a pause in typing.
 */
export function FileView({ firm, file, lang, cut, sealOf = firm.name }: { firm: PortalFirm; file: PortalFile; lang: Lang; cut?: 'all' | 'newest'; sealOf?: string }) {
  const say = words[lang];
  const { title, lines } = lead(lang, firm.name, file);
  const where = firm.contact.email ?? (firm.contact.phone && showPhone(firm.contact.phone));
  const list = (heading: string, documents: NonNullable<PortalFile['documents']>, note?: string | null) => documents.length > 0 && (
    <Rows title={heading} note={note}>
      {documents.map((doc, i) => <li key={i}><span>{doc.name}</span><span className="file-mark">{say.document[doc.state]}</span></li>)}
    </Rows>
  );
  const documents = file.documents ?? [], missing = documents.filter(toSend);
  return (
    <article className="file">
      <div className="file-lead">
        <h1>{title}</h1>
        {lines.map((line, i) => <p key={i}>{line}</p>)}
        {list(say.toSend, missing, where && say.sendTo(missing.length, where))}
        <p className="file-id">{say.caseId} <span translate="no">{file.caseNumber}</span></p>
      </div>
      <div className="file-seal">
        <Seal key={sealOf} name={sealOf} color={firm.color} size={320} done={file.done} started={['IN_REVIEW', 'PROCESSING', 'BACK'].includes(file.state)} cut={cut} label={say.stages(file.done)} />
      </div>
      <div className="file-parts">
        {file.history.length > 0 && (
          <Rows title={say.history}>
            {file.history.map((row, i) => <li key={i}><time dateTime={row.at}>{day(row.at)}</time><span>{say.step[row.step]}</span></li>)}
          </Rows>
        )}
        {list(say.documents, documents.filter((doc) => !toSend(doc)))}
        {file.updates && file.updates.length > 0 && (
          <Rows title={say.updates(firm.name)}>
            {file.updates.map((row, i) => <li key={i}><time dateTime={row.at}>{day(row.at)}</time><span className="file-message">{row.text}</span></li>)}
          </Rows>
        )}
      </div>
    </article>
  );
}
