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

  it('omits removed pitch/tuning/bullseye/re-center controls and runs full gear, brake, and eased tilt loop', async () => {
    const orientation = installScreenOrientation();

    await act(async () => {
      root.render(<MotionLab />);
    });

    // Removed controls stay absent
    expect(container.textContent).not.toContain('Set Flat Here');
    expect(container.textContent).not.toContain('Zero Speed');
    expect(container.textContent).not.toContain('Gesture Tuning');
    expect(container.querySelector('[data-testid="motion-bullseye"]')).toBeNull();

    // Starts stopped with hand stop badge and centered 0% steering
    expect(byTestId('vehicle-stop-badge').textContent).toContain('✋');
    expect(byTestId('steer-center-indicator').textContent).toBe('CENTERED · 0%');

    // Start Motion locks portrait + fullscreen
    await act(async () => {
      byTestId('motion-toggle-btn').click();
    });
    expect(document.documentElement.requestFullscreen).toHaveBeenCalledTimes(1);
    expect(orientation.lock).toHaveBeenCalledWith('portrait-primary');
    expect(byTestId('motion-lock-badge').textContent).toBe('Portrait Locked');
    expect(byTestId('motion-sensor-badge').textContent).toBe('Sensors Active');

    // Select 2nd gear -> +65%, scrolls floor downward, hides stop badge
    await act(async () => {
      byTestId('gear-btn-2').click();
      vi.advanceTimersByTime(100);
    });
    expect(byTestId('dashboard-gear').textContent).toBe('2nd');
    expect(byTestId('dashboard-speed').textContent).toBe('+65%');
    expect(container.querySelector('[data-testid="vehicle-stop-badge"]')).toBeNull();
    const fwdTransform = byTestId('vehicle-floor-pattern').getAttribute('patternTransform');
    expect(fwdTransform).not.toBe('translate(0 0.00)');

    // Tilt right halfway (18° from level) -> ease-out yields RIGHT 75%
    await act(async () => {
      dispatchOrientation(0, 18);
      vi.advanceTimersByTime(40);
    });
    expect(byTestId('steer-center-indicator').textContent).toBe('RIGHT 75%');
    expect(byTestId('steer-center-indicator').getAttribute('data-centered')).toBe('false');

    // Screen-down flips steering back to 0%
    await act(async () => {
      dispatchOrientation(120, 18);
      vi.advanceTimersByTime(40);
    });
    expect(byTestId('vehicle-inverted-badge')).not.toBeNull();
    expect(byTestId('steer-center-indicator').textContent).toBe('CENTERED · 0%');

    // Short brake tap steps +65% down to +45% keeping 2nd gear active
    const pedal = byTestId('brake-pedal');
    await act(async () => {
      dispatchPointer(pedal, 'pointerdown', 1);
      vi.advanceTimersByTime(80);
      dispatchPointer(pedal, 'pointerup', 1);
      vi.advanceTimersByTime(900);
    });
    expect(byTestId('dashboard-gear').textContent).toBe('2nd');
    expect(byTestId('dashboard-speed').textContent).toBe('+45%');

    // Re-tapping active 2nd gear restores +65%
    await act(async () => {
      byTestId('gear-btn-2').click();
    });
    expect(byTestId('dashboard-speed').textContent).toBe('+65%');

    // Long press brake (>= 250ms) clears active gear immediately and ramps smoothly to 0%
    await act(async () => {
      dispatchPointer(pedal, 'pointerdown', 2);
      vi.advanceTimersByTime(BRAKE_TAP_MAX_MS);
    });
    expect(byTestId('dashboard-gear').textContent).toBe('STOP');
    await act(async () => {
      dispatchPointer(pedal, 'pointerup', 2);
      vi.advanceTimersByTime(900);
    });
    expect(byTestId('dashboard-speed').textContent).toBe('0%');
    expect(byTestId('vehicle-stop-badge').textContent).toContain('✋');

    // Stop Motion releases lock, exits fullscreen, and keeps stopped
    await act(async () => {
      byTestId('motion-toggle-btn').click();
    });
    expect(orientation.unlock).toHaveBeenCalled();
    expect(exitFullscreenMock).toHaveBeenCalledTimes(1);
    expect(byTestId('motion-lock-badge').textContent).toBe('Lock Inactive');
    expect(byTestId('motion-sensor-badge').textContent).toBe('Sensors Inactive');
  });

  it('falls back to Unlocked / Fallback when fullscreen and orientation lock reject', async () => {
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
      byTestId('gear-btn-3').click();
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
    expect(byTestId('motion-sensor-error').textContent).toContain('not supported');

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

  it('releases listeners, orientation lock, and fullscreen on unmount', async () => {
    const orientation = installScreenOrientation();

    await act(async () => {
      root.render(<MotionLab />);
    });

    await act(async () => {
      byTestId('motion-toggle-btn').click();
    });

    await act(async () => {
      root.unmount();
    });

    expect(orientation.unlock).toHaveBeenCalled();
    expect(exitFullscreenMock).toHaveBeenCalledTimes(1);

    root = createRoot(container);
  });
});
