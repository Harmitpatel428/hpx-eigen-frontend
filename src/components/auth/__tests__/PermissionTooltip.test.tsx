import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { PermissionTooltip } from '../PermissionTooltip';

const chip = <div role="checkbox" aria-checked={false} tabIndex={0}>Chip</div>;
const full = { whenOn: 'on text', whenOff: 'off text', example: 'ex text' };

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const adv = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

describe('PermissionTooltip', () => {
  it('focus opens after the delay with three labelled sections; aria-describedby links', () => {
    render(<PermissionTooltip label="L" {...full}>{chip}</PermissionTooltip>);
    const c = screen.getByRole('checkbox');
    expect(c.hasAttribute('aria-describedby')).toBe(false);
    fireEvent.focus(c);
    expect(screen.queryByRole('tooltip')).toBeNull();
    adv(300);
    const tip = screen.getByRole('tooltip');
    expect(c.getAttribute('aria-describedby')).toBe(tip.id);
    for (const t of ['When ON', 'When OFF', 'Example', 'on text', 'off text', 'ex text']) {
      expect(tip.textContent).toContain(t);
    }
  });

  it('shows neutral fallback when copy is missing or blank', () => {
    render(<PermissionTooltip label="L" whenOn={null} whenOff="  ">{chip}</PermissionTooltip>);
    fireEvent.mouseEnter(screen.getByRole('checkbox').parentElement!);
    adv(300);
    expect(screen.getByRole('tooltip').textContent).toContain('No description available yet');
  });

  it('Esc closes', () => {
    render(<PermissionTooltip label="L" {...full}>{chip}</PermissionTooltip>);
    fireEvent.focus(screen.getByRole('checkbox'));
    adv(300);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('rapid enter/leave never opens', () => {
    render(<PermissionTooltip label="L" {...full}>{chip}</PermissionTooltip>);
    const w = screen.getByRole('checkbox').parentElement!;
    fireEvent.mouseEnter(w); adv(200); fireEvent.mouseLeave(w); adv(500);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('touch: info button toggles, outside pointerdown closes, chip click untouched', () => {
    const onChip = vi.fn();
    render(
      <div>
        <PermissionTooltip label="L" {...full}>
          <div role="checkbox" aria-checked={false} tabIndex={0} onClick={onChip}>Chip</div>
        </PermissionTooltip>
        <p>outside</p>
      </div>,
    );
    const info = screen.getByRole('button', { name: 'About L' });
    fireEvent.click(info);
    expect(screen.getByRole('tooltip')).toBeTruthy();
    expect(onChip).not.toHaveBeenCalled();
    fireEvent.click(info);
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.click(info);
    fireEvent.pointerDown(screen.getByText('outside'));
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('hover + focus: closes only when neither is active (both orders)', () => {
    render(<PermissionTooltip label="L" {...full}>{chip}</PermissionTooltip>);
    const c = screen.getByRole('checkbox'); const w = c.parentElement!;
    fireEvent.focus(c); fireEvent.mouseEnter(w); adv(300);
    fireEvent.mouseLeave(w);
    expect(screen.queryByRole('tooltip')).not.toBeNull();
    fireEvent.blur(c);
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.mouseEnter(w); fireEvent.focus(c); adv(300);
    fireEvent.blur(c);
    expect(screen.queryByRole('tooltip')).not.toBeNull();
    fireEvent.mouseLeave(w);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('info button is keyboard reachable (tabIndex 0)', () => {
    render(<PermissionTooltip label="L" {...full}>{chip}</PermissionTooltip>);
    expect(screen.getByRole('button', { name: 'About L' }).tabIndex).toBe(0);
  });

  it('repositions on scroll/resize while open; cleans up on unmount', () => {
    const rem = vi.spyOn(window, 'removeEventListener');
    const remDoc = vi.spyOn(document, 'removeEventListener');
    const { unmount } = render(<PermissionTooltip label="L" {...full}>{chip}</PermissionTooltip>);
    const c = screen.getByRole('checkbox');
    const rect = vi.spyOn(c.parentElement!, 'getBoundingClientRect');
    fireEvent.focus(c); adv(300);
    const before = rect.mock.calls.length;
    fireEvent(window, new Event('scroll'));
    fireEvent(window, new Event('resize'));
    expect(rect.mock.calls.length).toBeGreaterThan(before);
    unmount();
    expect(rem.mock.calls.map(a => a[0])).toEqual(expect.arrayContaining(['scroll', 'resize']));
    expect(remDoc.mock.calls.map(a => a[0])).toEqual(expect.arrayContaining(['keydown', 'pointerdown']));
    // pending timer cleared on unmount
    const r2 = render(<PermissionTooltip label="L" {...full}>{chip}</PermissionTooltip>);
    fireEvent.focus(r2.getAllByRole('checkbox')[0]);
    r2.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
