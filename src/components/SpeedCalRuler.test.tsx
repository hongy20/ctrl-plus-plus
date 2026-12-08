// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { SPEED_CAL_TARGET_METERS } from '../core/constants.ts';
import { SpeedCalRuler } from './SpeedCalRuler.tsx';

function dispatchPointer(
  el: Element,
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
  clientX: number,
  pointerId = 1,
): void {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX });
  Object.defineProperty(event, 'pointerId', { value: pointerId });
  el.dispatchEvent(event);
}

function setNativeInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('SpeedCalRuler (src/components/SpeedCalRuler.tsx)', () => {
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
    vi.restoreAllMocks();
  });

  const findButton = (text: string): HTMLButtonElement => {
    const btn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === text,
    );
    if (!btn) {
      throw new Error(`Button not found: ${text}`);
    }
    return btn;
  };

  const mockTrackRect = (track: HTMLDivElement) => {
    vi.spyOn(track, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      width: 400,
      right: 500,
      top: 0,
      bottom: 40,
      height: 40,
      x: 100,
      y: 0,
      toJSON: () => ({}),
    });
  };

  it('captures pointer drags across 0.80..1.20 m, quantizes to 0.01 m, supports keyboard arrows, and previews kCal', async () => {
    const changes: number[] = [];

    function Harness() {
      const [val, setVal] = useState(SPEED_CAL_TARGET_METERS);
      return (
        <SpeedCalRuler
          valueMeters={val}
          theoreticalMeters={1.0}
          onChange={(next) => {
            changes.push(next);
            setVal(next);
          }}
        />
      );
    }

    await act(async () => {
      root.render(<Harness />);
    });

    const track = container.querySelector('[data-testid="speed-cal-ruler-track"]') as HTMLDivElement;
    const marker = container.querySelector('[data-testid="speed-cal-ruler-marker"]') as HTMLDivElement;
    const finish = container.querySelector('[data-testid="speed-cal-ruler-finish"]') as HTMLDivElement;
    expect(finish.style.left).toBe('50%');
    expect(marker.style.left).toBe('50%');
    expect(container.textContent).toContain('0.80 m');
    expect(container.textContent).toContain('1.20 m');
    expect(container.querySelector('[data-testid="speed-cal-kcal-preview"]')?.textContent).toBe(
      'kCal: 1.000',
    );

    mockTrackRect(track);
    const setPointerCapture = vi.fn();
    const releasePointerCapture = vi.fn();
    const hasPointerCapture = vi.fn(() => true);
    Object.defineProperty(track, 'setPointerCapture', { configurable: true, value: setPointerCapture });
    Object.defineProperty(track, 'releasePointerCapture', {
      configurable: true,
      value: releasePointerCapture,
    });
    Object.defineProperty(track, 'hasPointerCapture', { configurable: true, value: hasPointerCapture });

    // Drag from 0.90 m (clientX=200) -> 1.08 m (clientX=380), plus release
    await act(async () => {
      dispatchPointer(track, 'pointerdown', 200, 7);
    });
    expect(setPointerCapture).toHaveBeenCalledWith(7);
    expect(changes[changes.length - 1]).toBe(0.9);

    await act(async () => {
      dispatchPointer(track, 'pointermove', 380, 7);
    });
    expect(changes[changes.length - 1]).toBe(1.08);
    expect(container.querySelector('[data-testid="speed-cal-kcal-preview"]')?.textContent).toBe(
      'kCal: 1.080',
    );
    expect(marker.style.left).toBe('70%');

    await act(async () => {
      dispatchPointer(track, 'pointerup', 380, 7);
    });
    expect(releasePointerCapture).toHaveBeenCalledWith(7);

    // Keyboard navigation
    await act(async () => {
      track.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    expect(changes[changes.length - 1]).toBe(1.09);

    await act(async () => {
      track.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    });
    expect(changes[changes.length - 1]).toBe(1.08);

    await act(async () => {
      track.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    });
    expect(changes[changes.length - 1]).toBe(0.8);

    await act(async () => {
      track.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    });
    expect(changes[changes.length - 1]).toBe(1.2);
  });

  it('supports -1 cm / 1.00 m / +1 cm nudges and out-of-range numeric fallback with clamped visual marker', async () => {
    const changes: number[] = [];

    function Harness() {
      const [val, setVal] = useState(1.2);
      return (
        <SpeedCalRuler
          valueMeters={val}
          theoreticalMeters={1.0}
          onChange={(next) => {
            changes.push(next);
            setVal(next);
          }}
        />
      );
    }

    await act(async () => {
      root.render(<Harness />);
    });

    const marker = container.querySelector('[data-testid="speed-cal-ruler-marker"]') as HTMLDivElement;

    // Nudge past 1.20 -> emits 1.21, marker clamps to 100%
    await act(async () => {
      findButton('+1 cm').click();
    });
    expect(changes[changes.length - 1]).toBe(1.21);
    expect(marker.style.left).toBe('100%');

    // Nudge down, then reset to 1.00 m
    await act(async () => {
      findButton('-1 cm').click();
    });
    expect(changes[changes.length - 1]).toBe(1.2);

    await act(async () => {
      findButton('1.00 m').click();
    });
    expect(changes[changes.length - 1]).toBe(1.0);
    expect(marker.style.left).toBe('50%');

    // Numeric fallback accepts out-of-range 1.35 and rejects non-positive/blank input
    const input = container.querySelector('#measured-meters') as HTMLInputElement;
    const countBeforeInvalid = changes.length;
    await act(async () => {
      setNativeInputValue(input, '');
    });
    await act(async () => {
      setNativeInputValue(input, '0');
    });
    expect(changes.length).toBe(countBeforeInvalid);

    await act(async () => {
      setNativeInputValue(input, '1.35');
    });
    expect(changes[changes.length - 1]).toBe(1.35);
    expect(container.querySelector('[data-testid="speed-cal-kcal-preview"]')?.textContent).toBe(
      'kCal: 1.350',
    );
    expect(marker.style.left).toBe('100%');
  });

  it('ignores pointer drags, nudges, keyboard input, and numeric edits when disabled', async () => {
    const onChange = vi.fn();

    await act(async () => {
      root.render(
        <SpeedCalRuler
          valueMeters={1.0}
          theoreticalMeters={1.0}
          disabled={true}
          onChange={onChange}
        />,
      );
    });

    const track = container.querySelector('[data-testid="speed-cal-ruler-track"]') as HTMLDivElement;
    mockTrackRect(track);
    const setPointerCapture = vi.fn();
    Object.defineProperty(track, 'setPointerCapture', { configurable: true, value: setPointerCapture });

    await act(async () => {
      dispatchPointer(track, 'pointerdown', 380, 1);
      dispatchPointer(track, 'pointermove', 420, 1);
      track.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });

    expect(setPointerCapture).not.toHaveBeenCalled();
    expect(findButton('-1 cm').disabled).toBe(true);
    expect(findButton('1.00 m').disabled).toBe(true);
    expect(findButton('+1 cm').disabled).toBe(true);
    const input = container.querySelector('#measured-meters') as HTMLInputElement;
    expect(input.disabled).toBe(true);

    await act(async () => {
      findButton('-1 cm').click();
      findButton('1.00 m').click();
      findButton('+1 cm').click();
      setNativeInputValue(input, '1.12');
    });

    expect(onChange).not.toHaveBeenCalled();
  });
});
