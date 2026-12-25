import type { CSSProperties, ReactNode } from 'react';
import { firmStyle } from '../brand/color';
import { FirmMark, Seal } from '../brand/Seal';
import { HpxMark } from '../components/brand/HpxLogo';
import { showPhone } from '../forms/phone';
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

/** An address may hold a "?" or "&", which would end it here. */
const mail = (email: string) => `mailto:${encodeURIComponent(email).replace('%40', '@')}`;

/**
 * The page a client reads. HPX Eigen's original mark and name keep the top corner, as on hpxeigen.com; whatever the
 * page says stands under the firm's name. Without a firm the page belongs to HPX Eigen alone, it never guesses one.
 */
export function PortalFrame({ firm, lang, tools, children }: { firm: PortalFirm | null; lang: Lang; tools?: ReactNode; children: ReactNode }) {
  const { phone, email, address } = firm?.contact ?? {};
  return (
    <div className="portal firm" lang={lang} style={firmStyle(firm?.color)}>
      <div className="portal-page">
        <header className="portal-top"><HpxMark size={26} /><span className="portal-hpx">HPX&nbsp;EIGEN&nbsp;CRM</span>{tools}</header>
        <main>{children}</main>
        {(phone || email || address) && (
          <footer className="portal-end file-rows">
            <h3>{words[lang].questions}</h3>
            <ul>
              {phone && <li><a href={`tel:${phone}`}>{showPhone(phone)}</a></li>}
              {email && <li><a href={mail(email)}>{email}</a></li>}
              {address && <li>{address}</li>}
            </ul>
          </footer>
        )}
      </div>
    </div>
  );
}

/** About how wide a letter of the headline is, in ems. Marks of Indian scripts take no width of their own. */
const wide = (c: string) => (/\p{M}/u.test(c) ? 0 : /[\sijlI.,'’|]/.test(c) ? 0.25 : /[tfr()/1-]/.test(c) ? 0.36 : /[mwMW]/.test(c) ? 0.9 : /[a-z]/.test(c) ? 0.57 : 0.7);
const width = (line: string[]) => [...line.join(' ')].reduce((sum, c) => sum + wide(c), 0);

/** How wide the longer line is, in ems, when a name is split over two lines as evenly as its words allow. */
export function longerLine(name: string): number {
  const words = name.trim().split(/\s+/);
  return Math.min(...words.map((_, i) => Math.max(width(words.slice(0, i)), width(words.slice(i)))));
}

/** The firm's name as the headline, as large as two lines allow, and under it what this page says. */
export function PortalLead({ firm, title, children }: { firm: PortalFirm | null; title: string; children?: ReactNode }) {
  const name = firm?.name ?? title;
  return (
    <div className="portal-lead">
      {firm?.logoUrl && <FirmMark name={firm.name} color={firm.color} logoUrl={firm.logoUrl} size={48} />}
      <h1 className={/[\u0900-\u0DFF]/.test(name) ? 'portal-name is-tall' : 'portal-name'} style={{ '--ems': longerLine(name).toFixed(2) } as CSSProperties} tabIndex={-1}>{name}</h1>
      {firm && <h2 className="portal-title" tabIndex={-1}>{title}</h2>}
      {children}
    </div>
  );
}

function Rows({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="file-rows" aria-label={title}>
      <h3>{title}</h3>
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
export function FileView({ firm, file, lang, cut, sealOf = firm.name, sealSize = 320 }: { firm: PortalFirm; file: PortalFile; lang: Lang; cut?: 'all' | 'newest'; sealOf?: string; sealSize?: number }) {
  const say = words[lang];
  const { title, lines } = lead(lang, firm.name, file);
  const { email, phone } = firm.contact;
  const where = email ? <a href={`${mail(email)}?subject=${file.caseNumber}`}>{email}</a> : phone && <a href={`tel:${phone}`}>{showPhone(phone)}</a>;
  const list = (heading: string, documents: NonNullable<PortalFile['documents']>, note?: ReactNode) => documents.length > 0 && (
    <Rows title={heading} note={note}>
      {documents.map((doc, i) => <li key={i}><span>{doc.name}</span><span className="file-mark">{say.document[doc.state]}</span></li>)}
    </Rows>
  );
  const documents = file.documents ?? [], missing = documents.filter(toSend);
  return (
    <>
      <PortalLead firm={firm} title={title}>
        {lines.map((line, i) => <p key={i} className={i ? undefined : 'portal-first'}>{line}</p>)}
        {list(say.toSend, missing, where && <>{say.sendTo(missing.length)} {where}</>)}
        <p className="file-id">{say.caseId} <span translate="no">{file.caseNumber}</span></p>
      </PortalLead>
      <div className="portal-seal">
        <div>
          <Seal key={sealOf} name={sealOf} color={firm.color} size={sealSize} done={file.done} started={['IN_REVIEW', 'PROCESSING', 'BACK'].includes(file.state)} cut={cut} />
          <p>{say.stages(file.done)}</p>
        </div>
      </div>
      <div className="portal-more">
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
    </>
  );
}
