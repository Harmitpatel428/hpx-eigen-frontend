import { useEffect, useRef, type ReactNode } from 'react';
import { Seal } from '../brand/Seal';
import { tabIcon } from '../brand/tab';
import { HpxLockup } from '../components/brand/HpxLogo';
import './account.css';
import './hpx-page.css';

interface HpxPageProps {
  title: string;
  /** The firm of a person who was here before: a line of text, never a mark in HPX Eigen's place. */
  firm?: string;
  /** Has the id "lead", so that a field can point to it. */
  lead?: ReactNode;
  /** The right half on a wide screen, in place of the circle over the tagline. */
  aside?: ReactNode;
  asideLabel?: string;
  children?: ReactNode;
}

/** A seal over one sentence, or over a firm's name. */
export const Figure = ({ seal, firm, children }: { seal: ReactNode; firm?: boolean; children: ReactNode }) => <div className={firm ? 'hpx-figure is-firm' : 'hpx-figure'}>{seal}<p>{children}</p></div>;

/** A page of HPX Eigen itself: the original badge in its corner, the task below it, and on a wide screen the engraved circle over the tagline. */
export function HpxPage({ title, firm, lead, aside, asideLabel, children }: HpxPageProps) {
  const main = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const shown = useRef(title);
  useEffect(() => { document.title = 'HPX EIGEN CRM'; tabIcon(null); }, []);
  useEffect(() => {
    // A new step: screen readers start at its heading, unless the step put the person into its field.
    if (shown.current !== title && !main.current?.contains(document.activeElement)) heading.current?.focus();
    shown.current = title;
  }, [title]);
  return (
    <div className="account hpx-page">
      <div className="account-main">
        <header className="hpx-top"><span className="hpx-badge"><HpxLockup height={26} /></span></header>
        <main ref={main} className="account-body">
          <h1 ref={heading} tabIndex={-1}>{title}</h1>
          {firm && <p className="hpx-firm">{firm}</p>}
          {lead && <p id="lead" className="account-lead">{lead}</p>}
          {children}
        </main>
      </div>
      <aside className="hpx-side" aria-label={asideLabel}>
        {aside ?? <Figure seal={<Seal name="HPX Eigen" size={440} />}>Relationship intelligence <span>for the modern enterprise.</span></Figure>}
      </aside>
    </div>
  );
}
