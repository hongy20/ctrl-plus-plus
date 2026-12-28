// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { BRAKE_TAP_MAX_MS } from '../core/constants.ts';
import { MotionLab } from './MotionLab.tsx';

function dispatchOrientation(beta: number | null, gamma: number | null): void {
  const event = new Event('deviceorientation') as DeviceOrientationEvent;
  Object.defineProperty(event, 'beta', { value: beta });
  Object.defineProperty(event, 'gamma', { value: gamma });
  window.dispatchEvent(event);
}

function dispatchPointer(target: Element, type: string, pointerId = 1): void {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'pointerId', { value: pointerId });
  target.dispatchEvent(event);
}

describe('MotionLab UI (src/bench/MotionLab.tsx)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    vi.setSystemTime(10000);

    class MockDeviceOrientationEvent extends Event {}
    vi.stubGlobal('DeviceOrientationEvent', MockDeviceOrientationEvent);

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
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const byTestId = (id: string): HTMLElement => {
    const el = container.querySelector(`[data-testid="${id}"]`);
    if (!el) throw new Error(`Element not found: ${id}`);
    return el as HTMLElement;
  };

  it('omits Start Motion / lock / sensor status bars and A/B toggles, placing Brake left and T-Bar Gearbox right', async () => {
    await act(async () => {
      root.render(<MotionLab />);
    });

    expect(container.querySelector('[data-testid="motion-toggle-btn"]')).toBeNull();
    expect(container.querySelector('[data-testid="motion-lock-badge"]')).toBeNull();
    expect(container.querySelector('[data-testid="motion-sensor-badge"]')).toBeNull();
    expect(container.querySelector('[data-testid="brake-variant-metal"]')).toBeNull();
    expect(container.querySelector('[data-testid="gear-variant-hgate"]')).toBeNull();

    const grid = byTestId('motion-controls-grid');
    expect(grid.children[0].querySelector('[data-testid="brake-pedal"]')).not.toBeNull();
    expect(grid.children[1].querySelector('[data-testid="gear-box"]')).not.toBeNull();
  });

  it('automatically listens to deviceorientation on mount, handles flat deadzone and ease-in without flip lock, and detaches on unmount', async () => {
    const removeSpy = vi.spyOn(window, 'removeEventListener');

    await act(async () => {
      root.render(<MotionLab />);
    });

    // Small tilt inside wide ±12° straight deadzone -> 0%
    await act(async () => {
      dispatchOrientation(0, 10);
      vi.advanceTimersByTime(60);
    });
    expect(byTestId('steer-center-indicator').textContent).toBe('CENTERED · 0%');

    // Halfway right tilt (22°) -> quadratic ease-out 75%
    await act(async () => {
      dispatchOrientation(0, 22);
      vi.advanceTimersByTime(60);
    });
    expect(byTestId('steer-center-indicator').textContent).toBe('RIGHT 75%');

    // Null angles ignored
    await act(async () => {
      dispatchOrientation(null, null);
      vi.advanceTimersByTime(60);
    });
    expect(byTestId('steer-center-indicator').textContent).toBe('RIGHT 75%');

    // Tilting past vertical does not render screen-down badge or force 0% flip lock
    await act(async () => {
      dispatchOrientation(120, 22);
      vi.advanceTimersByTime(60);
    });
    expect(container.querySelector('[data-testid="vehicle-inverted-badge"]')).toBeNull();

    // Unmount detaches listener
    await act(async () => {
      root.unmount();
    });
    expect(removeSpy).toHaveBeenCalledWith('deviceorientation', expect.any(Function));
  });

  it('drives 5+R gears, animates 4-wheel treads + rotating floor, auto-downshifts on brake taps, and handles Neutral + hold stop', async () => {
    await act(async () => {
      root.render(<MotionLab />);
    });

    const track = byTestId('tbar-track');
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

    const dragToY = (type: string, clientY: number, pointerId = 5) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'pointerId', { value: pointerId });
      Object.defineProperty(event, 'clientY', { value: clientY });
      track.dispatchEvent(event);
    };

    // Drag T-bar to 5th (+100%) and tilt right -> floor rotates and all 4 wheel treads move
    await act(async () => {
      dragToY('pointerdown', 103); // '2'
      dragToY('pointermove', 22);  // '5'
      dragToY('pointerup', 22);
      dispatchOrientation(0, 18);
      vi.advanceTimersByTime(160);
    });
    expect(byTestId('dashboard-gear').textContent).toBe('5');
    expect(byTestId('dashboard-speed').textContent).toBe('+100%');
    expect(byTestId('steer-trajectory-arc')).not.toBeNull();
    expect(byTestId('vehicle-floor-pattern').getAttribute('patternTransform')).not.toContain('rotate(0.00)');
    expect(byTestId('wheel-tread-rl').getAttribute('transform')).not.toBe('translate(0 0.00)');
    expect(byTestId('wheel-tread-fl').getAttribute('transform')).toBe(
      byTestId('wheel-tread-rl').getAttribute('transform'),
    );

    // Two short brake taps auto-downshift 5 (+100%) -> 4 (+80%) -> 3 (+60%)
    await act(async () => {
      dispatchPointer(byTestId('brake-pedal'), 'pointerdown', 1);
      vi.advanceTimersByTime(80);
      dispatchPointer(byTestId('brake-pedal'), 'pointerup', 1);
    });
    expect(byTestId('dashboard-gear').textContent).toBe('4');
    await act(async () => {
      vi.advanceTimersByTime(900);
    });
    expect(byTestId('dashboard-speed').textContent).toBe('+80%');

    await act(async () => {
      dispatchPointer(byTestId('brake-pedal'), 'pointerdown', 2);
      vi.advanceTimersByTime(80);
      dispatchPointer(byTestId('brake-pedal'), 'pointerup', 2);
    });
    expect(byTestId('dashboard-gear').textContent).toBe('3');
    await act(async () => {
      vi.advanceTimersByTime(900);
    });
    expect(byTestId('dashboard-speed').textContent).toBe('+60%');

    // Neutral smoothly stops vehicle and shows hand stop badge
    await act(async () => {
      byTestId('gear-btn-N').click();
      vi.advanceTimersByTime(900);
    });
    expect(byTestId('dashboard-gear').textContent).toBe('STOP');
    expect(byTestId('dashboard-speed').textContent).toBe('0%');
    expect(byTestId('vehicle-stop-badge').textContent).toContain('✋');

    // Reverse (-50%) -> long-press stop
    await act(async () => {
      byTestId('gear-btn-R').click();
    });
    expect(byTestId('dashboard-gear').textContent).toBe('R');
    expect(byTestId('dashboard-speed').textContent).toBe('-50%');

    await act(async () => {
      dispatchPointer(byTestId('brake-pedal'), 'pointerdown', 3);
      vi.advanceTimersByTime(BRAKE_TAP_MAX_MS);
    });
    expect(byTestId('dashboard-gear').textContent).toBe('STOP');
    await act(async () => {
      dispatchPointer(byTestId('brake-pedal'), 'pointerup', 3);
      vi.advanceTimersByTime(900);
    });
    expect(byTestId('dashboard-speed').textContent).toBe('0%');
  });

  it('silently calls DeviceOrientationEvent.requestPermission once on first pointer interaction and ignores rejection', async () => {
    const requestPermission = vi.fn(async () => {
      throw new Error('denied');
    });
    class PermissionEvent extends Event {
      static requestPermission = requestPermission;
    }
    vi.stubGlobal('DeviceOrientationEvent', PermissionEvent);

    await act(async () => {
      root.render(<MotionLab />);
    });

    const lab = byTestId('motion-lab');
    await act(async () => {
      dispatchPointer(lab, 'pointerdown', 1);
      dispatchPointer(lab, 'pointerdown', 2);
    });
    expect(requestPermission).toHaveBeenCalledTimes(1);
  });
});
