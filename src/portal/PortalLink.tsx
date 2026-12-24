import { useState } from 'react';

/** The address a firm gives its clients: to read, to open, to copy. */
export function PortalLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  const full = new URL(url, location.origin).href;
  return (
    <div className="portal-link">
      <a href={full} target="_blank" rel="noreferrer">{full.replace(/^https?:\/\//, '')}</a>
      <button type="button" className="action action-quiet" onClick={() => navigator.clipboard?.writeText(full).then(() => setCopied(true), () => {})}>{copied ? 'Copied' : 'Copy'}</button>
    </div>
  );
}
