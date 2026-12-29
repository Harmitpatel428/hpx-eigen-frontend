import { lazy, Suspense, type ComponentProps } from 'react';
import type { ClosingWindow as Windows } from './ClosingWindows';
import { Modal } from '../Modal';
import { LoadingRows } from '../EmptyState';
import { Crash } from '../../services/reports';

export type { ClosingStep } from './ClosingWindows';
const Loaded = lazy(() => import('./ClosingWindows').then(m => ({ default: m.ClosingWindow })));
const TITLE = { file: 'Enter filing', check: 'Check the filing', stop: 'Stop: it will not be filed', agree: 'Agree to stop?', round: 'New government date' };

/** Fetched when somebody opens one: the pages that offer these windows stay as light as they were. */
export function ClosingWindow(props: ComponentProps<typeof Windows>) {
  const frame = { isOpen: true, onClose: props.onClose, title: TITLE[props.what], size: 'sm' as const };
  return (
    // A page left open over a release asks for a file that is gone: that stops the window, not the page.
    <Crash fallback={(
      <Modal {...frame}>
        <p className="dl-say" role="alert">This window could not open. Reload the page and try again.</p>
        <div className="dl-foot"><button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>Reload</button></div>
      </Modal>
    )}>
      <Suspense fallback={<Modal {...frame}><LoadingRows rows={4} /></Modal>}><Loaded {...props} /></Suspense>
    </Crash>
  );
}
