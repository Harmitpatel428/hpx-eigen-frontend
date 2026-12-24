import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { FirmMark, Seal } from './Seal';

afterEach(cleanup);

describe('Seal', () => {
  it('engraves one ring per finished stage and leaves the rest as hairlines', () => {
    const { container } = render(<Seal name="V4UB Solutions" done={2} />);
    expect(container.querySelectorAll('[data-ring="engraved"]')).toHaveLength(2);
    expect(container.querySelectorAll('[data-ring="open"]')).toHaveLength(3);
  });

  it('says what it shows when it carries meaning, and stays silent as decoration', () => {
    const { rerender } = render(<Seal name="V4UB Solutions" done={2} label="2 of 5 stages finished" />);
    expect(screen.getByRole('img', { name: '2 of 5 stages finished' })).toBeTruthy();
    rerender(<Seal name="V4UB Solutions" done={2} />);
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('cuts only the ring that is new, not the whole seal again', () => {
    const { container } = render(<Seal name="V4UB Solutions" done={3} cut="newest" />);
    expect([...container.querySelectorAll('[data-ring="engraved"]')].map((r) => r.classList.contains('seal-cut'))).toEqual([false, false, true]);
  });

  it('gives two seals on one page their own strands', () => {
    const { container } = render(<><Seal name="V4UB Solutions" /><Seal name="Saral Filings" /></>);
    const ids = [...container.querySelectorAll('path[id]')].map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const use of container.querySelectorAll('use')) expect(ids).toContain(use.getAttribute('href')!.slice(1));
  });
});

describe('FirmMark', () => {
  it('puts an uploaded logo first', () => {
    const { container } = render(<FirmMark name="V4UB Solutions" logoUrl="/api/v1/portal/logo/a1" />);
    // Where the API lives: the same address in production, another port during development.
    expect(container.querySelector('img')!.getAttribute('src')).toBe(`${import.meta.env.VITE_API_URL}/api/v1/portal/logo/a1`);
    expect(container.querySelector('svg')).toBeNull();
  });

  it('draws the mark when there is no logo, or when the logo cannot load', () => {
    const { container } = render(<FirmMark name="V4UB Solutions" logoUrl="/gone.png" />);
    fireEvent.error(container.querySelector('img')!);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('svg text')!.textContent).toBe('VS');
  });
});
