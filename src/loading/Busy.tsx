import { useEffect, useState, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';

/** What a button says: its label, and once its work has taken 0.2 seconds a turning sign with what it is doing. */
export function Busy({ on, say, children }: { on: boolean; say: ReactNode; children: ReactNode }) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!on) return;
    const timer = setTimeout(() => setLate(true), 200);
    return () => { clearTimeout(timer); setLate(false); };
  }, [on]);
  if (!on) return <>{children}</>;
  return <>{late ? <><Loader2 size={14} className="busy-sign" aria-hidden="true" /> {say}</> : children}<span data-busy hidden /></>;
}
