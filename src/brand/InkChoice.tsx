import type { CSSProperties } from 'react';
import { DEFAULT_COLOR } from './color';

export const INKS = { Teal: DEFAULT_COLOR, Navy: '#1E3A8A', Forest: '#1B5E3B', Burgundy: '#7F1D3A', Violet: '#4C2A85', Bronze: '#8A4B14' };

/** Six colours that always read well, or any other. */
export function InkChoice({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  return (
    <fieldset className="choice">
      <legend>Your firm’s colour</legend>
      <div>
        {Object.entries(INKS).map(([ink, color]) => (
          <label key={ink} className="swatch" style={{ '--ink': color } as CSSProperties} title={ink}>
            <input type="radio" name="color" aria-label={ink} checked={value === color} onChange={() => onChange(color)} /><span />
          </label>
        ))}
        <label className={`swatch swatch-other ${Object.values(INKS).includes(value) ? '' : 'is-chosen'}`} title="Another colour">
          <input type="color" aria-label="Another colour" value={value} onChange={(event) => onChange(event.target.value.toUpperCase())} /><span />
        </label>
      </div>
    </fieldset>
  );
}
