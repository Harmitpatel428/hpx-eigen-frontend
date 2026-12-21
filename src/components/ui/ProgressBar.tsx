export function ProgressBar({ pct, ready, label, ariaValueText }: {
  pct: number; ready: boolean; label?: string; ariaValueText?: string;
}) {
  const color = ready ? 'var(--color-success)' : pct >= 80 ? 'var(--color-warning)' : 'var(--color-info)';
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <div
        role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}
        aria-valuetext={ariaValueText ?? `${pct}%`}
        style={{ flex: 1, height: 6, background: 'var(--bg-muted)', borderRadius: 99, overflow: 'hidden' }}
      >
        <div style={{ height: '100%', width: `${pct}%`, background: color, borderRadius: 99, transition: 'width 0.4s' }} />
      </div>
      <span style={{ fontSize: 11, fontWeight: 600, color, minWidth: 32, textAlign: 'right' }}>{label ?? `${pct}%`}</span>
    </div>
  );
}
