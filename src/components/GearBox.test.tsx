// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { GearBox } from './GearBox.tsx';

function dispatchPointerAt(
  target: Element,
  type: string,
  clientX: number,
  clientY: number,
  pointerId = 1,
): void {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'pointerId', { value: pointerId });
  Object.defineProperty(event, 'clientX', { value: clientX });
  Object.defineProperty(event, 'clientY', { value: clientY });
  target.dispatchEvent(event);
}

describe('GearBox (src/components/GearBox.tsx)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('supports clicking 1, 2, 3, 4, 5, R, Neutral, and re-tapping active gear', async () => {
    const onSelectGear = vi.fn();
    const onSelectNeutral = vi.fn();

    await act(async () => {
      root.render(
        <GearBox
          activeGear="3"
          onSelectGear={onSelectGear}
          onSelectNeutral={onSelectNeutral}
        />,
      );
    });

    const box = container.querySelector('[data-testid="gear-box"]') as HTMLElement;
    expect(box.getAttribute('data-variant')).toBeNull();
    expect(box.getAttribute('data-style')).toBe('flat');
    expect(box.querySelectorAll('linearGradient')).toHaveLength(0);
    expect(box.querySelector('[data-testid="tbar-handle-icon"]')).not.toBeNull();
    expect(box.textContent).not.toContain('%');

    const btn = (id: string) =>
      container.querySelector(`[data-testid="gear-btn-${id}"]`) as HTMLButtonElement;
    expect(btn('3').getAttribute('aria-pressed')).toBe('true');

    await act(async () => {
      btn('3').click();
      btn('1').click();
      btn('2').click();
      btn('4').click();
      btn('5').click();
      btn('R').click();
      btn('N').click();
    });

    expect(onSelectGear.mock.calls).toEqual([['3'], ['1'], ['2'], ['4'], ['5'], ['R']]);
    expect(onSelectNeutral).toHaveBeenCalledTimes(1);
  });

  it('supports direct vertical pointer drag, live handle tracking, pointercancel, touch fallback, and keyboard steps', async () => {
    const onSelectGear = vi.fn();
    const onSelectNeutral = vi.fn();

    await act(async () => {
      root.render(
        <GearBox
          activeGear={null}
          onSelectGear={onSelectGear}
          onSelectNeutral={onSelectNeutral}
        />,
      );
    });

    const track = container.querySelector('[data-testid="tbar-track"]') as HTMLElement;
    const handle = container.querySelector('[data-testid="tbar-handle"]') as HTMLElement;
    expect(track.getAttribute('role')).toBe('slider');
    expect(track.getAttribute('aria-orientation')).toBe('vertical');
    expect(track.getAttribute('aria-valuemin')).toBe('0');
    expect(track.getAttribute('aria-valuemax')).toBe('6');
    expect(track.getAttribute('aria-valuenow')).toBe('1'); // N
    expect(track.querySelectorAll('button')).toHaveLength(0);

    vi.spyOn(track, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      left: 0,
      right: 92,
      bottom: 206,
      width: 92,
      height: 206,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    // Pointer drag across all 7 slots with live intermediate handlebar translation
    await act(async () => {
      dispatchPointerAt(track, 'pointerdown', 40, 22, 1);  // '5'
      dispatchPointerAt(track, 'pointermove', 40, 49, 1);  // '4'
      dispatchPointerAt(track, 'pointermove', 40, 60, 1);  // intermediate drag position
    });
    expect(handle.style.top).toBe('29.13%');
    expect(handle.style.transition).toBe('none');

    await act(async () => {
      dispatchPointerAt(track, 'pointermove', 40, 76, 1);  // '3'
      dispatchPointerAt(track, 'pointermove', 40, 103, 1); // '2'
      dispatchPointerAt(track, 'pointermove', 40, 130, 1); // '1'
      dispatchPointerAt(track, 'pointermove', 40, 157, 1); // 'N'
      dispatchPointerAt(track, 'pointermove', 40, 184, 1); // 'R'
      dispatchPointerAt(track, 'pointerup', 40, 184, 1);
    });
    expect(handle.style.top).toBe('76.21%'); // snapped to controlled activeGear=null ('N')
    expect(onSelectGear.mock.calls).toEqual([['5'], ['4'], ['3'], ['2'], ['1'], ['R']]);
    expect(onSelectNeutral).toHaveBeenCalledTimes(1);

    // pointercancel cleanly ends active drag and snaps back
    await act(async () => {
      dispatchPointerAt(track, 'pointerdown', 40, 22, 2);
      dispatchPointerAt(track, 'pointermove', 40, 60, 2);
      dispatchPointerAt(track, 'pointercancel', 40, 60, 2);
    });
    expect(handle.style.top).toBe('76.21%');

    // Touch-only fallback
    onSelectGear.mockClear();
    const dispatchTouch = (type: string, clientY: number) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'touches', { value: [{ clientY }] });
      track.dispatchEvent(event);
    };
    await act(async () => {
      dispatchTouch('touchstart', 22);  // '5'
      dispatchTouch('touchmove', 103);  // '2'
      dispatchTouch('touchend', 103);
    });
    expect(onSelectGear.mock.calls).toEqual([['5'], ['2']]);

    // Keyboard stepping from 'N' (stepIndex 1)
    onSelectGear.mockClear();
    await act(async () => {
      track.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
      track.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      track.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
      track.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    });
    expect(onSelectGear.mock.calls).toEqual([['1'], ['R'], ['5'], ['R']]);

    // Tall vertical height (412px) keeps drag aligned to percentage detents
    onSelectGear.mockClear();
    vi.spyOn(track, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      left: 0,
      right: 92,
      bottom: 412,
      width: 92,
      height: 412,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    await act(async () => {
      dispatchPointerAt(track, 'pointerdown', 40, 44, 3); // top slot '5'
      dispatchPointerAt(track, 'pointermove', 40, 368, 3); // bottom slot 'R'
      dispatchPointerAt(track, 'pointerup', 40, 368, 3);
    });
    expect(onSelectGear.mock.calls).toEqual([['5'], ['R']]);
  });

  it('disables buttons and tbar slider when disabled prop is true while keeping live handle updates', async () => {
    const onSelectGear = vi.fn();
    await act(async () => {
      root.render(<GearBox activeGear="R" onSelectGear={onSelectGear} disabled />);
    });
    const gR = container.querySelector('[data-testid="gear-btn-R"]') as HTMLButtonElement;
    expect(gR.disabled).toBe(true);
    const track = container.querySelector('[data-testid="tbar-track"]') as HTMLElement;
    expect(track.getAttribute('aria-disabled')).toBe('true');
    const handle = container.querySelector('[data-testid="tbar-handle"]') as HTMLElement;
    expect(handle.style.top).toBe('89.32%'); // R position

    await act(async () => {
      root.render(<GearBox activeGear="2" onSelectGear={onSelectGear} disabled />);
    });
    expect(handle.style.top).toBe('50%'); // live-updated to 2nd while disabled

    await act(async () => {
      gR.click();
      dispatchPointerAt(track, 'pointerdown', 40, 22, 1);
      track.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    });
    expect(onSelectGear).not.toHaveBeenCalled();
  });

  it('renders compact sizing classes for short landscape cockpit columns', async () => {
    await act(async () => {
      root.render(<GearBox activeGear="3" onSelectGear={() => undefined} compact />);
    });
    const box = container.querySelector('[data-testid="gear-box"]') as HTMLDivElement;
    expect(box.className).toContain('min-h-0');
    expect(box.className).not.toContain('min-h-52');
    expect(box.textContent).toContain('Gearbox');
  });
});
