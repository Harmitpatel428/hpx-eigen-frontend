import { Suspense, type ReactNode } from 'react';
import { Crash } from '../services/reports';

/** Around a part that is fetched when it is first shown. A page left open over a release asks for a file that is gone: that stops the part, not the page. */
export function Later({ children, wait = null }: { children: ReactNode; wait?: ReactNode }) {
  return <Crash fallback={<p role="alert" style={{ padding: 12, fontSize: 13, color: 'var(--text-primary)' }}>This could not open. Reload the page and try again.</p>}><Suspense fallback={wait}>{children}</Suspense></Crash>;
}
