import { lazy, Suspense, type ComponentProps } from 'react';
import type { StatusWindow as Windows } from './StatusWindows';
import { Modal } from '../Modal';
import { LoadingRows } from '../EmptyState';
import { Crash } from '../../services/reports';

export type { StatusPart, StatusWindowName } from './StatusWindows';
const Loaded = lazy(() => import('./StatusWindows').then(m => ({ default: m.StatusWindow })));
const Lines = lazy(() => import('./StatusWindows').then(m => ({ default: m.ComponentHistory })));

/** Fetched when somebody opens one: the page stays as light as it was. */
export function StatusWindow(props: ComponentProps<typeof Windows>) {
  const frame = { isOpen: true, onClose: props.onClose, title: 'Component', size: 'md' as const };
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

export function ComponentHistory({ selectionId }: { selectionId: string }) {
  return <Crash fallback={<p className="cs-small">The history could not open. Reload the page and try again.</p>}><Suspense fallback={<LoadingRows rows={3} />}><Lines selectionId={selectionId} /></Suspense></Crash>;
}
