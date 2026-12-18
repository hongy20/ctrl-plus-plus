// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { DISTANCE_CAL_TARGET_METERS } from '../core/constants.ts';
import { DistanceCalRuler } from './DistanceCalRuler.tsx';

function firePointer(
  element: HTMLElement,
  type: 'pointerdown' | 'pointermove' | 'pointerup',
  clientX: number,
) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX,
  });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  element.dispatchEvent(event);
}

describe('DistanceCalRuler (src/components/DistanceCalRuler.tsx)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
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

  const byTestId = (id: string): HTMLElement => {
    const el = container.querySelector(`[data-testid="${id}"]`);
    if (!el) {
      throw new Error(`Missing element with data-testid="${id}"`);
    }
    return el as HTMLElement;
  };

  it('renders 1.00 m reference, readout, and live Distance correction preview', async () => {
    await act(async () => {
      root.render(
        <DistanceCalRuler valueMeters={1.08} theoreticalMeters={1.0} onChange={() => undefined} />,
      );
    });

    expect(byTestId('distance-cal-readout').textContent).toContain('1.08 m');
    expect(byTestId('distance-cal-readout').textContent).toContain('+8 cm');
    expect(byTestId('distance-cal-k-preview').textContent).toContain(
      'Distance correction: 1.080',
    );
    expect(byTestId('distance-cal-track').getAttribute('aria-label')).toContain(
      '1-meter distance calibration',
    );
  });

  it('supports drag mapping on the horizontal ruler track', async () => {
    const changes: number[] = [];
    await act(async () => {
      root.render(<DistanceCalRuler valueMeters={1.0} onChange={(m) => changes.push(m)} />);
    });

    const track = byTestId('distance-cal-track');
    Object.defineProperty(track, 'getBoundingClientRect', {
      value: () => ({
        left: 100,
        right: 500,
        width: 400,
        top: 0,
        bottom: 48,
        height: 48,
        x: 100,
        y: 0,
        toJSON: () => ({}),
      }),
    });

    await act(async () => {
      firePointer(track, 'pointerdown', 300); // midpoint -> 1.00 m
    });
    await act(async () => {
      firePointer(track, 'pointermove', 420); // +0.30 across [0.80, 1.20] -> 1.12 m
    });
    await act(async () => {
      firePointer(track, 'pointerup', 420);
    });

    expect(changes).toContain(1.0);
    expect(changes).toContain(1.12);
  });

  it('allows +/-1 cm fine nudges beyond 0.80..1.20 m ruler bounds and keyboard arrows', async () => {
    function Harness() {
      const [val, setVal] = useState(DISTANCE_CAL_TARGET_METERS);
      return (
        <DistanceCalRuler
          valueMeters={val}
          theoreticalMeters={DISTANCE_CAL_TARGET_METERS}
          onChange={setVal}
        />
      );
    }

    await act(async () => {
      root.render(<Harness />);
    });

    const stepUp = byTestId('distance-cal-step-up') as HTMLButtonElement;
    const stepDown = byTestId('distance-cal-step-down') as HTMLButtonElement;
    const resetBtn = byTestId('distance-cal-reset-1m') as HTMLButtonElement;
    const track = byTestId('distance-cal-track');

    // Step past 1.20 m upper track limit
    for (let i = 0; i < 23; i += 1) {
      await act(async () => {
        stepUp.click();
      });
    }
    expect(byTestId('distance-cal-readout').textContent).toContain('1.23 m');

    await act(async () => {
      resetBtn.click();
    });
    expect(byTestId('distance-cal-readout').textContent).toContain('1.00 m');

    // Step below 0.80 m lower track limit
    for (let i = 0; i < 22; i += 1) {
      await act(async () => {
        stepDown.click();
      });
    }
    expect(byTestId('distance-cal-readout').textContent).toContain('0.78 m');

    await act(async () => {
      track.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    expect(byTestId('distance-cal-readout').textContent).toContain('0.79 m');

    await act(async () => {
      track.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    });
    expect(byTestId('distance-cal-readout').textContent).toContain('1.20 m');

    await act(async () => {
      track.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    });
    expect(byTestId('distance-cal-readout').textContent).toContain('0.80 m');
  });

  it('ignores interactions when disabled', async () => {
    const changes: number[] = [];
    await act(async () => {
      root.render(<DistanceCalRuler valueMeters={1.0} disabled onChange={(m) => changes.push(m)} />);
    });

    const track = byTestId('distance-cal-track');
    await act(async () => {
      (byTestId('distance-cal-step-up') as HTMLButtonElement).click();
      (byTestId('distance-cal-step-down') as HTMLButtonElement).click();
      (byTestId('distance-cal-reset-1m') as HTMLButtonElement).click();
      track.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      firePointer(track, 'pointerdown', 200);
    });

    expect(changes).toEqual([]);
  });
});
