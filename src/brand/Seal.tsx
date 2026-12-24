import { memo, useId, useMemo, useState } from 'react';
import { logoSrc } from './logo';
import { firmStyle } from './color';
import { initials, markRing, sealRings, strandPath, type Ring } from './engraving';
import './brand.css';

/** One strand, then rotated copies of it. */
function Strands({ ring, id }: { ring: Ring; id: string }) {
  const turn = 360 / (ring.n * ring.copies);
  return (
    <>
      <path id={id} d={strandPath(ring)} pathLength={1} />
      {Array.from({ length: ring.copies - 1 }, (_, i) => <use key={i} href={`#${id}`} transform={`rotate(${+(turn * (i + 1)).toFixed(3)})`} />)}
    </>
  );
}

interface SealProps {
  name: string;
  color?: string | null;
  size?: number;
  /** Finished stages, 0 to 5. The innermost ring is the first stage. */
  done?: number;
  /** The next stage has started: its ring shows its first strand. */
  started?: boolean;
  /** Which rings engrave themselves on arrival. */
  cut?: 'all' | 'newest';
  /** What the seal says. Without it the seal is decoration and screen readers skip it. */
  label?: string;
  className?: string;
}

export const Seal = memo(function Seal({ name, color, size = 240, done = 5, started = false, cut, label, className = '' }: SealProps) {
  const id = useId();
  const rings = useMemo(() => sealRings(name, size), [name, size]);
  const letters = initials(name);
  return (
    <svg
      className={`firm seal ${className}`} style={firmStyle(color)} width={size} height={size} viewBox="-100 -100 200 200"
      strokeWidth={180 / size} {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      {rings.map((ring, i) => i < done ? (
        <g key={i} data-ring="engraved" className={cut === 'all' || (cut === 'newest' && i === done - 1) ? 'seal-cut' : undefined}>
          <Strands ring={ring} id={`${id}-${i}`} />
        </g>
      ) : started && i === done
        ? <path key={i} data-ring="now" d={strandPath(ring)} />
        : <circle key={i} data-ring="open" className="seal-open" r={ring.R} />)}
      <text className="seal-letters" fontSize={letters.length > 1 ? 20 : 24} dominantBaseline="central" textAnchor="middle">{letters}</text>
    </svg>
  );
});

interface FirmMarkProps { name: string; color?: string | null; logoUrl?: string | null; size?: number; className?: string }

/** The firm at small sizes: its logo if it has one, otherwise one ring of its seal around its initials. */
export const FirmMark = memo(function FirmMark({ name, color, logoUrl, size = 32, className = '' }: FirmMarkProps) {
  const id = useId();
  const [failedUrl, setFailedUrl] = useState<string>();
  if (logoUrl && logoUrl !== failedUrl) {
    return <img className={`firm-logo ${className}`} src={logoSrc(logoUrl)} alt="" style={{ height: size, minWidth: size, maxWidth: size * 3 }} onError={() => setFailedUrl(logoUrl)} />;
  }
  return (
    <svg className={`firm seal ${className}`} style={firmStyle(color)} width={size} height={size} viewBox="-100 -100 200 200" strokeWidth={200 / size} aria-hidden="true">
      <Strands ring={markRing(name)} id={id} />
      <text className="seal-letters" fontSize={68} dominantBaseline="central" textAnchor="middle">{initials(name)}</text>
    </svg>
  );
});
