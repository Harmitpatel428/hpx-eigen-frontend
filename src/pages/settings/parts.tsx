import type { ReactNode } from 'react';
import { Busy } from '../../loading/Busy';
import '../../forms/forms.css';
import './settings.css';

export function Page({ title, lead, children }: { title: string; lead: ReactNode; children: ReactNode }) {
  return (
    <div className="settings-tab">
      <h2 className="type-h1">{title}</h2>
      <p className="settings-lead">{lead}</p>
      {children}
    </div>
  );
}

/** Only someone who waits longer than a second reads "Loading". */
export function Waiting({ failed, again }: { failed: boolean; again: () => void }) {
  return failed
    ? <p className="settings-wait" role="alert">This could not be loaded. <button type="button" className="plain-link" onClick={again}>Try again</button></p>
    : <p className="settings-wait is-late" role="status">Loading…</p>;
}

export function SaveBar({ busy, waiting, saved, undo }: { busy: boolean; waiting: boolean; saved: boolean | string; undo: () => void }) {
  return (
    <div className="settings-save">
      <button className="btn btn-primary" disabled={!waiting} aria-busy={busy}><Busy on={busy} say="Saving">Save changes</Busy></button>
      {waiting && !busy && <button type="button" className="btn btn-ghost" onClick={undo}>Undo</button>}
      <p role="status">{waiting ? 'Not saved yet. Only you see it.' : saved === true ? 'Saved' : saved}</p>
    </div>
  );
}

/** One thing that is on or off, with what it means under it. */
export function Switch({ label, children, on, change }: { label: string; children: ReactNode; on: boolean; change: (on: boolean) => void }) {
  return (
    <label className="switch">
      <span><strong>{label}</strong><span>{children}</span></span>
      <input type="checkbox" role="switch" checked={on} onChange={(event) => change(event.target.checked)} />
    </label>
  );
}
