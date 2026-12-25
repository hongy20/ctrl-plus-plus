// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { GearBox, computeHgateTrackPath } from './GearBox.tsx';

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

function setRangeValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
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
    vi.useRealTimers();
  });

  it.each(['tbar', 'hgate'] as const)(
    'supports clicking 1, 2, 3, 4, 5, R, Neutral, and re-tapping active gear in %s style',
    async (variant) => {
      const onSelectGear = vi.fn();
      const onSelectNeutral = vi.fn();

      await act(async () => {
        root.render(
          <GearBox
            variant={variant}
            activeGear="3"
            onSelectGear={onSelectGear}
            onSelectNeutral={onSelectNeutral}
          />,
        );
      });

      const box = container.querySelector('[data-testid="gear-box"]') as HTMLElement;
      expect(box.getAttribute('data-variant')).toBe(variant);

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
    },
  );

  it('uses a native 7-step vertical range slider in tbar mode with no overlapping label buttons', async () => {
    const onSelectGear = vi.fn();
    const onSelectNeutral = vi.fn();

    const renderWithGear = (gear: '5' | '4' | '3' | '2' | '1' | 'R' | null) =>
      root.render(
        <GearBox
          variant="tbar"
          activeGear={gear}
          onSelectGear={onSelectGear}
          onSelectNeutral={onSelectNeutral}
        />,
      );

    await act(async () => {
      renderWithGear(null);
    });

    const track = container.querySelector('[data-testid="tbar-track"]') as HTMLElement;
    const slider = container.querySelector('[data-testid="tbar-slider"]') as HTMLInputElement;
    expect(slider.type).toBe('range');
    expect(slider.min).toBe('0');
    expect(slider.max).toBe('6');
    expect(slider.step).toBe('1');
    expect(slider.value).toBe('1'); // N
    expect(track.querySelectorAll('button')).toHaveLength(0);
    expect(container.querySelector('[data-testid="tbar-handle"]')).not.toBeNull();

    const steps = [
      { value: '6', nextGear: '5' },
      { value: '5', nextGear: '4' },
      { value: '4', nextGear: '3' },
      { value: '3', nextGear: '2' },
      { value: '2', nextGear: '1' },
      { value: '1', nextGear: null },
      { value: '0', nextGear: 'R' },
    ] as const;

    for (const step of steps) {
      await act(async () => {
        setRangeValue(slider, step.value);
      });
      await act(async () => {
        renderWithGear(step.nextGear);
      });
    }

    expect(onSelectGear.mock.calls).toEqual([['5'], ['4'], ['3'], ['2'], ['1'], ['R']]);
    expect(onSelectNeutral).toHaveBeenCalledTimes(1);
  });

  it('computes orthogonal H-gate waypoints strictly along vertical channels and the Neutral crossbar', () => {
    expect(computeHgateTrackPath({ xPct: 22, yPct: 28 }, { xPct: 22, yPct: 72 })).toEqual([
      { xPct: 22, yPct: 28 },
      { xPct: 22, yPct: 72 },
    ]);

    expect(computeHgateTrackPath({ xPct: 22, yPct: 28 }, { xPct: 78, yPct: 72 })).toEqual([
      { xPct: 22, yPct: 28 },
      { xPct: 22, yPct: 50 },
      { xPct: 78, yPct: 50 },
      { xPct: 78, yPct: 72 },
    ]);

    expect(computeHgateTrackPath({ xPct: 50, yPct: 72 }, { xPct: 22, yPct: 28 })).toEqual([
      { xPct: 50, yPct: 72 },
      { xPct: 50, yPct: 50 },
      { xPct: 22, yPct: 50 },
      { xPct: 22, yPct: 28 },
    ]);

    expect(computeHgateTrackPath({ xPct: 35, yPct: 50 }, { xPct: 78, yPct: 28 })).toEqual([
      { xPct: 35, yPct: 50 },
      { xPct: 78, yPct: 50 },
      { xPct: 78, yPct: 28 },
    ]);
  });

  it('renders H-gate labels outside the tracks, keeps the knob text-free, and animates along the Neutral crossbar', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1000);
    const onSelectGear = vi.fn();

    await act(async () => {
      root.render(<GearBox variant="hgate" activeGear="1" onSelectGear={onSelectGear} />);
    });

    for (const id of ['1', '3', '5']) {
      const label = container.querySelector(`[data-testid="hgate-label-${id}"]`) as HTMLElement;
      expect(Number.parseFloat(label.style.top)).toBeLessThanOrEqual(12);
    }
    for (const id of ['2', '4', 'R']) {
      const label = container.querySelector(`[data-testid="hgate-label-${id}"]`) as HTMLElement;
      expect(Number.parseFloat(label.style.top)).toBeGreaterThanOrEqual(88);
    }
    const labelN = container.querySelector('[data-testid="hgate-label-N"]') as HTMLElement;
    expect(Number.parseFloat(labelN.style.left)).toBeLessThanOrEqual(12);

    const knob = container.querySelector('[data-testid="hgate-knob"]') as HTMLElement;
    expect(knob.textContent).toBe('');
    expect(knob.dataset.x).toBe('22.00');
    expect(knob.dataset.y).toBe('28.00');

    // Shift 1 -> R: must route vertically to y=50, horizontally across the crossbar, then into R (78, 72)
    await act(async () => {
      root.render(<GearBox variant="hgate" activeGear="R" onSelectGear={onSelectGear} />);
    });

    await act(async () => {
      vi.advanceTimersByTime(110);
    });
    const midX = Number(knob.dataset.x);
    const midY = Number(knob.dataset.y);
    expect(midY).toBe(50);
    expect(midX).toBeGreaterThan(22);
    expect(midX).toBeLessThan(78);

    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    expect(knob.dataset.x).toBe('78.00');
    expect(knob.dataset.y).toBe('72.00');
  });

  it('supports 2D pointer dragging across all 3 columns of the H-gate, including starting on a pocket button', async () => {
    const onSelectGear = vi.fn();
    const onSelectNeutral = vi.fn();

    await act(async () => {
      root.render(
        <GearBox
          variant="hgate"
          activeGear={null}
          onSelectGear={onSelectGear}
          onSelectNeutral={onSelectNeutral}
        />,
      );
    });

    const plate = container.querySelector('[data-testid="hgate-plate"]') as HTMLElement;
    const btn1 = container.querySelector('[data-testid="gear-btn-1"]') as HTMLButtonElement;
    vi.spyOn(plate, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      left: 0,
      right: 100,
      bottom: 100,
      width: 100,
      height: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    await act(async () => {
      dispatchPointerAt(btn1, 'pointerdown', 22, 28);
      dispatchPointerAt(btn1, 'pointermove', 22, 85); // crosses threshold -> '2'
      dispatchPointerAt(plate, 'pointermove', 50, 15); // '3'
      dispatchPointerAt(plate, 'pointermove', 50, 85); // '4'
      dispatchPointerAt(plate, 'pointermove', 50, 50); // 'N'
      dispatchPointerAt(plate, 'pointermove', 85, 15); // '5'
      dispatchPointerAt(plate, 'pointermove', 85, 85); // 'R'
      dispatchPointerAt(plate, 'pointerup', 85, 85);
      btn1.click(); // trailing synthetic click must be suppressed
    });

    expect(onSelectGear.mock.calls).toEqual([['2'], ['3'], ['4'], ['5'], ['R']]);
    expect(onSelectNeutral).toHaveBeenCalledTimes(1);
    onSelectGear.mockClear();

    await act(async () => {
      dispatchPointerAt(plate, 'pointerdown', 18, 15); // '1' directly on plate
      dispatchPointerAt(plate, 'pointerup', 18, 15);
    });
    expect(onSelectGear.mock.calls).toEqual([['1']]);
  });

  it('disables buttons and tbar slider when disabled prop is true', async () => {
    const onSelectGear = vi.fn();
    await act(async () => {
      root.render(<GearBox variant="hgate" activeGear="R" onSelectGear={onSelectGear} disabled />);
    });
    const gR = container.querySelector('[data-testid="gear-btn-R"]') as HTMLButtonElement;
    expect(gR.disabled).toBe(true);
    await act(async () => {
      gR.click();
    });
    expect(onSelectGear).not.toHaveBeenCalled();

    await act(async () => {
      root.render(<GearBox variant="tbar" activeGear="R" onSelectGear={onSelectGear} disabled />);
    });
    const slider = container.querySelector('[data-testid="tbar-slider"]') as HTMLInputElement;
    expect(slider.disabled).toBe(true);
  });
});
