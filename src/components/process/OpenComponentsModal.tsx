import { Modal } from '../Modal';
import { stateWords } from './DeadlineDates';
import type { OpenComponent } from '../../types';

/** Why a case cannot be completed: what is still open, and who holds it. */
export function OpenComponentsModal({ open, onClose }: { open: OpenComponent[]; onClose: () => void }) {
  return (
    <Modal isOpen onClose={onClose} title="This case cannot be completed yet" size="sm">
      <p className="dl-hint" style={{ margin: '0 0 12px', fontSize: 13 }}>{`${open[0]?.clientName} still has ${open.length} open component${open.length === 1 ? '' : 's'}.`}</p>
      <dl className="dl-facts">
        {open.map(c => <div key={c.selectionId}><dt>{c.componentName}</dt><dd>{stateWords(c.state)[0]}{c.holderName && `. Held by ${c.holderName}`}</dd></div>)}
      </dl>
      <p className="dl-say">File each one and have it checked, or stop it with a reason.</p>
      <div className="dl-foot"><button type="button" className="btn btn-primary" onClick={onClose}>Back to the case</button></div>
    </Modal>
  );
}
