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

interface MockOrientationController {
  angle: number;
  lock: ReturnType<typeof vi.fn>;
  unlock: ReturnType<typeof vi.fn>;
  addEventListener: (type: string, fn: () => void) => void;
  removeEventListener: (type: string, fn: () => void) => void;
  emitChange: (nextAngle: number) => void;
}

function installScreenOrientation(
  impl: { lockReject?: boolean; omitLock?: boolean } = {},
): MockOrientationController {
  const listeners = new Set<() => void>();
  const controller: MockOrientationController = {
    angle: 0,
    lock: impl.lockReject
      ? vi.fn(async () => {
          throw new Error('Lock not supported');
        })
      : vi.fn(async () => undefined),
    unlock: vi.fn(),
    addEventListener: (type, fn) => {
      if (type === 'change') listeners.add(fn);
    },
    removeEventListener: (type, fn) => {
      if (type === 'change') listeners.delete(fn);
    },
    emitChange: (nextAngle) => {
      controller.angle = nextAngle;
      for (const fn of listeners) fn();
    },
  };

  const screenValue = impl.omitLock
    ? {
        get angle() {
          return controller.angle;
        },
        unlock: controller.unlock,
        addEventListener: controller.addEventListener,
        removeEventListener: controller.removeEventListener,
      }
    : controller;

  Object.defineProperty(window.screen, 'orientation', {
    configurable: true,
    value: screenValue,
  });

  return controller;
}

describe('MotionLab UI (src/bench/MotionLab.tsx)', () => {
  let container: HTMLDivElement;
  let root: Root;
  let exitFullscreenMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    vi.setSystemTime(10000);

    class MockDeviceOrientationEvent extends Event {}
    vi.stubGlobal('DeviceOrientationEvent', MockDeviceOrientationEvent);

    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      writable: true,
      value: null,
    });
    document.documentElement.requestFullscreen = vi.fn(async () => {
      Object.defineProperty(document, 'fullscreenElement', {
        configurable: true,
        writable: true,
        value: document.documentElement,
      });
    });
    exitFullscreenMock = vi.fn(async () => {
      Object.defineProperty(document, 'fullscreenElement', {
        configurable: true,
        writable: true,
        value: null,
      });
    });
    document.exitFullscreen = exitFullscreenMock as unknown as () => Promise<void>;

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

  it('places Brake on left and Gearbox on right, switches A/B styles live, animates 4-wheel treads + rotating floor, and handles Neutral stop', async () => {
    const orientation = installScreenOrientation();

    await act(async () => {
      root.render(<MotionLab />);
    });

    // Verify swapped column order: Brake (left / index 0), Gearbox (right / index 1)
    const grid = byTestId('motion-controls-grid');
    expect(grid.children[0].querySelector('[data-testid="brake-pedal"]')).not.toBeNull();
    expect(grid.children[1].querySelector('[data-testid="gear-box"]')).not.toBeNull();

    // Defaults: Option B rubber brake + Option B H-gate shifter
    expect(byTestId('brake-pedal').getAttribute('data-variant')).toBe('rubber');
    expect(byTestId('gear-box').getAttribute('data-variant')).toBe('hgate');

    // Start Motion
    await act(async () => {
      byTestId('motion-toggle-btn').click();
    });
    expect(document.documentElement.requestFullscreen).toHaveBeenCalledTimes(1);
    expect(orientation.lock).toHaveBeenCalledWith('portrait-primary');

    // Select 3rd gear (+60%) and steer right -> floor rotates and all 4 wheel treads advance
    await act(async () => {
      byTestId('gear-btn-3').click();
      dispatchOrientation(0, 18);
      vi.advanceTimersByTime(160);
    });
    expect(byTestId('dashboard-gear').textContent).toBe('3');
    expect(byTestId('dashboard-speed').textContent).toBe('+60%');
    expect(byTestId('steer-center-indicator').textContent).toBe('RIGHT 75%');
    expect(byTestId('steer-trajectory-arc')).not.toBeNull();
    expect(byTestId('vehicle-floor-pattern').getAttribute('patternTransform')).not.toContain('rotate(0.00)');
    expect(byTestId('wheel-tread-rl').getAttribute('transform')).not.toBe('translate(0 0.00)');
    expect(byTestId('wheel-tread-fl').getAttribute('transform')).toBe(
      byTestId('wheel-tread-rl').getAttribute('transform'),
    );

    // Switch live to Option A Metal brake & Option A T-Bar shifter preserving active gear & speed
    await act(async () => {
      byTestId('brake-variant-metal').click();
      byTestId('gear-variant-tbar').click();
    });
    expect(byTestId('brake-pedal').getAttribute('data-variant')).toBe('metal');
    expect(byTestId('gear-box').getAttribute('data-variant')).toBe('tbar');
    expect(byTestId('dashboard-gear').textContent).toBe('3');
    expect(byTestId('dashboard-speed').textContent).toBe('+60%');

    // Short brake tap downshifts 3rd (+60%) -> 2nd (+40%)
    await act(async () => {
      dispatchPointer(byTestId('brake-pedal'), 'pointerdown', 1);
      vi.advanceTimersByTime(80);
      dispatchPointer(byTestId('brake-pedal'), 'pointerup', 1);
      vi.advanceTimersByTime(900);
    });
    expect(byTestId('dashboard-gear').textContent).toBe('2');
    expect(byTestId('dashboard-speed').textContent).toBe('+40%');

    // Tapping 3rd gear upshifts back to +60%
    await act(async () => {
      byTestId('gear-btn-3').click();
    });
    expect(byTestId('dashboard-gear').textContent).toBe('3');
    expect(byTestId('dashboard-speed').textContent).toBe('+60%');

    // Selecting Neutral smoothly stops vehicle and shows hand stop badge
    await act(async () => {
      byTestId('gear-btn-N').click();
      vi.advanceTimersByTime(900);
    });
    expect(byTestId('dashboard-gear').textContent).toBe('STOP');
    expect(byTestId('dashboard-speed').textContent).toBe('0%');
    expect(byTestId('vehicle-stop-badge').textContent).toContain('✋');

    // Switch back to rubber brake & H-gate, run 5th (+100%) -> two taps downshift 5->4->3, then long-press stop
    await act(async () => {
      byTestId('brake-variant-rubber').click();
      byTestId('gear-variant-hgate').click();
      byTestId('gear-btn-5').click();
      dispatchPointer(byTestId('brake-pedal'), 'pointerdown', 2);
      vi.advanceTimersByTime(80);
      dispatchPointer(byTestId('brake-pedal'), 'pointerup', 2);
    });
    expect(byTestId('dashboard-gear').textContent).toBe('4');
    await act(async () => {
      vi.advanceTimersByTime(900);
    });
    expect(byTestId('dashboard-speed').textContent).toBe('+80%');

    await act(async () => {
      dispatchPointer(byTestId('brake-pedal'), 'pointerdown', 3);
      vi.advanceTimersByTime(80);
      dispatchPointer(byTestId('brake-pedal'), 'pointerup', 3);
    });
    expect(byTestId('dashboard-gear').textContent).toBe('3');
    await act(async () => {
      vi.advanceTimersByTime(900);
    });
    expect(byTestId('dashboard-speed').textContent).toBe('+60%');

    await act(async () => {
      dispatchPointer(byTestId('brake-pedal'), 'pointerdown', 4);
      vi.advanceTimersByTime(BRAKE_TAP_MAX_MS);
    });
    expect(byTestId('dashboard-gear').textContent).toBe('STOP');
    await act(async () => {
      dispatchPointer(byTestId('brake-pedal'), 'pointerup', 4);
      vi.advanceTimersByTime(900);
    });
    expect(byTestId('dashboard-speed').textContent).toBe('0%');

    // Stop Motion releases lock & exits fullscreen
    await act(async () => {
      byTestId('motion-toggle-btn').click();
    });
    expect(orientation.unlock).toHaveBeenCalled();
    expect(exitFullscreenMock).toHaveBeenCalledTimes(1);
  });

  it('automatically stops motion when exiting fullscreen manually after Start Motion entered fullscreen', async () => {
    const orientation = installScreenOrientation();

    await act(async () => {
      root.render(<MotionLab />);
    });

    await act(async () => {
      byTestId('motion-toggle-btn').click();
    });
    expect(byTestId('motion-toggle-btn').textContent).toBe('Stop Motion');

    await act(async () => {
      byTestId('gear-btn-4').click();
      dispatchOrientation(0, 18);
      vi.advanceTimersByTime(60);
    });
    expect(byTestId('dashboard-speed').textContent).toBe('+80%');
    expect(byTestId('steer-center-indicator').textContent).toBe('RIGHT 75%');

    // User exits fullscreen manually via system back / swipe
    await act(async () => {
      Object.defineProperty(document, 'fullscreenElement', {
        configurable: true,
        writable: true,
        value: null,
      });
      document.dispatchEvent(new Event('fullscreenchange'));
    });

    expect(byTestId('motion-toggle-btn').textContent).toBe('Start Motion');
    expect(byTestId('motion-lock-badge').textContent).toBe('Lock Inactive');
    expect(byTestId('motion-sensor-badge').textContent).toBe('Sensors Inactive');
    expect(byTestId('dashboard-gear').textContent).toBe('STOP');
    expect(byTestId('dashboard-speed').textContent).toBe('0%');
    expect(byTestId('steer-center-indicator').textContent).toBe('CENTERED · 0%');
    expect(orientation.unlock).toHaveBeenCalled();
  });

  it('falls back to Unlocked / Fallback when fullscreen and orientation lock reject and ignores stray fullscreenchange', async () => {
    installScreenOrientation({ lockReject: true });
    document.documentElement.requestFullscreen = vi.fn(async () => {
      throw new Error('Fullscreen denied');
    });

    await act(async () => {
      root.render(<MotionLab />);
    });

    await act(async () => {
      byTestId('motion-toggle-btn').click();
    });

    expect(byTestId('motion-lock-badge').textContent).toBe('Unlocked / Fallback');
    expect(byTestId('motion-sensor-badge').textContent).toBe('Sensors Active');

    await act(async () => {
      document.dispatchEvent(new Event('fullscreenchange'));
    });
    expect(byTestId('motion-toggle-btn').textContent).toBe('Stop Motion');
    expect(byTestId('motion-sensor-badge').textContent).toBe('Sensors Active');
  });

  it('resets speed, gear, and steering on unexpected screen rotation while unlocked and clears warning on gear tap', async () => {
    const orientation = installScreenOrientation({ omitLock: true });

    await act(async () => {
      root.render(<MotionLab />);
    });

    await act(async () => {
      byTestId('motion-toggle-btn').click();
    });
    await act(async () => {
      byTestId('gear-btn-5').click();
      dispatchOrientation(0, 20);
      vi.advanceTimersByTime(60);
    });
    expect(byTestId('dashboard-speed').textContent).toBe('+100%');

    await act(async () => {
      orientation.emitChange(90);
    });
    expect(byTestId('dashboard-speed').textContent).toBe('0%');
    expect(byTestId('dashboard-gear').textContent).toBe('STOP');
    expect(byTestId('steer-center-indicator').textContent).toBe('CENTERED · 0%');
    expect(byTestId('motion-rotation-warning').textContent).toContain('rotated unexpectedly');

    await act(async () => {
      byTestId('gear-btn-R').click();
    });
    expect(container.querySelector('[data-testid="motion-rotation-warning"]')).toBeNull();
    expect(byTestId('dashboard-speed').textContent).toBe('-50%');
  });

  it('handles missing DeviceOrientationEvent and denied/rejected requestPermission', async () => {
    vi.stubGlobal('DeviceOrientationEvent', undefined);

    await act(async () => {
      root.render(<MotionLab />);
    });
    await act(async () => {
      byTestId('motion-toggle-btn').click();
    });
    expect(byTestId('motion-sensor-badge').textContent).toBe('Sensors Unsupported');

    class DeniedEvent extends Event {
      static requestPermission = vi.fn(async () => 'denied' as const);
    }
    vi.stubGlobal('DeviceOrientationEvent', DeniedEvent);
    await act(async () => {
      byTestId('motion-toggle-btn').click();
    });
    expect(byTestId('motion-sensor-badge').textContent).toBe('Permission Denied');

    class ThrowEvent extends Event {
      static requestPermission = vi.fn(async () => {
        throw new Error('blocked');
      });
    }
    vi.stubGlobal('DeviceOrientationEvent', ThrowEvent);
    await act(async () => {
      byTestId('motion-toggle-btn').click();
    });
    expect(byTestId('motion-sensor-badge').textContent).toBe('Permission Denied');
  });
});
