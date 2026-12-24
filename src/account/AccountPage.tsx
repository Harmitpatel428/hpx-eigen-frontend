import { useEffect, useRef, type ReactNode } from 'react';
import { FirmMark, Seal } from '../brand/Seal';
import { tabIcon } from '../brand/tab';
import { HpxMark } from '../components/brand/HpxLogo';
import type { KnownFirm } from '../auth/session';
import './account.css';

interface AccountPageProps {
  title: string;
  lead?: ReactNode;
  /** The firm this page belongs to. Until one is known, HPX Eigen opens the page. */
  firm?: KnownFirm | null;
  /** The right half on wide screens, below on a phone. An example or a seal: everything needed is on the left. */
  aside?: ReactNode;
  asideLabel?: string;
  children?: ReactNode;
}

/** The frame of every page before sign-in: what to do on the left, the firm taking shape on the right. */
export function AccountPage({ title, lead, firm, asideLabel, children, aside = <Seal name={firm?.name ?? 'HPX Eigen'} color={firm?.color} size={440} /> }: AccountPageProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const shown = useRef(title);
  useEffect(() => {
    const brand = firm?.name ?? 'HPX Eigen';
    document.title = title.includes(brand) ? title : `${title} · ${brand}`;
    tabIcon(firm);
    if (shown.current !== title) heading.current?.focus(); // a new step: screen readers start at its heading
    shown.current = title;
  }, [title, firm?.name, firm?.color, firm?.logoUrl]);
  return (
    <div className="account">
      <div className="account-main">
        <header className="account-top">
          {firm
            ? <><FirmMark name={firm.name} color={firm.color} logoUrl={firm.logoUrl} size={32} /><span>{firm.name}</span></>
            : <><HpxMark size={22} title="" /><span>HPX Eigen</span></>}
        </header>
        <main className="account-body">
          <h1 ref={heading} tabIndex={-1}>{title}</h1>
          {lead && <p className="account-lead">{lead}</p>}
          {children}
        </main>
      </div>
      <aside className="account-side" aria-label={asideLabel} aria-hidden={asideLabel ? undefined : true}>{aside}</aside>
    </div>
  );
}
