// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MotionLab } from './MotionLab.tsx';

function dispatchOrientation(beta: number | null, gamma: number | null): void {
  const event = new Event('deviceorientation') as DeviceOrientationEvent;
  Object.defineProperty(event, 'beta', { value: beta });
  Object.defineProperty(event, 'gamma', { value: gamma });
  window.dispatchEvent(event);
}

function setRangeValue(input: HTMLInputElement, value: number): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, String(value));
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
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

  it('enters fullscreen, locks portrait, captures baseline, simulates combined gestures + stop-latch, and cleans up on Stop', async () => {
    const orientation = installScreenOrientation();

    await act(async () => {
      root.render(<MotionLab />);
    });

    expect(byTestId('motion-lock-badge').textContent).toBe('Lock Inactive');
    expect(byTestId('motion-sensor-badge').textContent).toBe('Sensors Inactive');

    await act(async () => {
      byTestId('motion-toggle-btn').click();
    });

    expect(document.documentElement.requestFullscreen).toHaveBeenCalledTimes(1);
    expect(orientation.lock).toHaveBeenCalledWith('portrait-primary');
    expect(byTestId('motion-lock-badge').textContent).toBe('Portrait Locked');
    expect(byTestId('motion-sensor-badge').textContent).toBe('Sensors Active');
    expect(byTestId('motion-toggle-btn').textContent).toBe('Stop Motion');

    // First valid reading captures flat baseline (30, 0)
    await act(async () => {
      dispatchOrientation(30, 0);
    });
    expect(byTestId('motion-pitch-badge').textContent).toContain('Flat (Idle)');
    expect(byTestId('motion-steer-badge').textContent).toContain('Center 0%');

    // Point downward (beta=0 -> +30° fwd) + tilt right (gamma=18)
    await act(async () => {
      dispatchOrientation(0, 18);
      vi.advanceTimersByTime(1000);
    });
    expect(byTestId('motion-pitch-badge').textContent).toContain('Accelerating Forward');
    expect(byTestId('motion-steer-badge').textContent).toContain('Right');
    const reachedSpeedText = byTestId('motion-speed-readout').textContent ?? '0%';
    const reachedSpeed = parseInt(reachedSpeedText, 10);
    expect(reachedSpeed).toBeGreaterThan(40);
    expect(reachedSpeed).toBeLessThanOrEqual(50);

    // Bullseye dot moved upward (-y => top < 50%) and rightward (left > 50%)
    const dotStyle = byTestId('bullseye-dot').style;
    expect(parseFloat(dotStyle.top)).toBeLessThan(50);
    expect(parseFloat(dotStyle.left)).toBeGreaterThan(50);

    // Tilt left briefly to verify Left steering label
    await act(async () => {
      dispatchOrientation(30, -18);
      vi.advanceTimersByTime(20);
    });
    expect(byTestId('motion-steer-badge').textContent).toContain('Left');

    // Return flat -> cruises at the reached forward speed
    await act(async () => {
      dispatchOrientation(30, 0);
      vi.advanceTimersByTime(200);
    });
    expect(byTestId('motion-pitch-badge').textContent).toContain('Flat (Cruising)');
    expect(byTestId('motion-speed-readout').textContent).toBe(reachedSpeedText);

    // Set Flat Here at tilted posture keeps speed unchanged and zeroes relative angles
    await act(async () => {
      dispatchOrientation(20, 10);
      vi.advanceTimersByTime(20);
    });
    const speedBeforeRecenter = byTestId('motion-speed-readout').textContent;
    await act(async () => {
      byTestId('motion-set-flat-btn').click();
    });
    expect(byTestId('motion-speed-readout').textContent).toBe(speedBeforeRecenter);
    expect(byTestId('motion-angles-readout').textContent).toContain('Pitch: 0.0°');
    expect(byTestId('motion-angles-readout').textContent).toContain('Roll: 0.0°');

    // Point upward past max to brake to 0% and engage stop-latch
    await act(async () => {
      dispatchOrientation(55, 10);
      vi.advanceTimersByTime(1500);
    });
    expect(byTestId('motion-speed-readout').textContent).toBe('0%');
    expect(byTestId('motion-pitch-badge').getAttribute('data-latched')).toBe('true');
    expect(byTestId('bullseye-pitch-flat-band').getAttribute('data-latched')).toBe('true');
    expect(byTestId('motion-pitch-badge').textContent).toContain('Stop-Latched');

    // Zero Speed clears stop-latch
    await act(async () => {
      byTestId('motion-zero-speed-btn').click();
    });
    expect(byTestId('motion-pitch-badge').getAttribute('data-latched')).toBe('false');
    expect(byTestId('motion-pitch-badge').textContent).toContain('Flat (Idle)');

    // Stop Motion releases portrait lock and exits fullscreen
    await act(async () => {
      byTestId('motion-toggle-btn').click();
    });
    expect(orientation.unlock).toHaveBeenCalled();
    expect(exitFullscreenMock).toHaveBeenCalledTimes(1);
    expect(byTestId('motion-lock-badge').textContent).toBe('Lock Inactive');
    expect(byTestId('motion-sensor-badge').textContent).toBe('Sensors Inactive');
  });

  it('falls back to Unlocked / Fallback when fullscreen and orientation lock are unsupported or rejected', async () => {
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

  it('resets speed and steering and shows rotation warning on unexpected screen rotation while unlocked', async () => {
    const orientation = installScreenOrientation({ omitLock: true });

    await act(async () => {
      root.render(<MotionLab />);
    });

    await act(async () => {
      byTestId('motion-toggle-btn').click();
    });
    expect(byTestId('motion-lock-badge').textContent).toBe('Unlocked / Fallback');

    await act(async () => {
      dispatchOrientation(30, 0);
      dispatchOrientation(0, 18);
      vi.advanceTimersByTime(600);
    });
    expect(byTestId('motion-speed-readout').textContent).not.toBe('0%');

    // Simulate OS auto-rotate to 90°
    await act(async () => {
      orientation.emitChange(90);
    });

    expect(byTestId('motion-speed-readout').textContent).toBe('0%');
    expect(byTestId('motion-steer-badge').textContent).toContain('Center 0%');
    expect(byTestId('motion-rotation-warning').textContent).toContain('rotated unexpectedly');

    // Re-centering clears warning
    await act(async () => {
      dispatchOrientation(30, 0);
      byTestId('motion-set-flat-btn').click();
    });
    expect(container.querySelector('[data-testid="motion-rotation-warning"]')).toBeNull();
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

    // Denied permission
    class DeniedEvent extends Event {
      static requestPermission = vi.fn(async () => 'denied' as const);
    }
    vi.stubGlobal('DeviceOrientationEvent', DeniedEvent);
    await act(async () => {
      byTestId('motion-toggle-btn').click();
    });
    expect(byTestId('motion-sensor-badge').textContent).toBe('Permission Denied');
    expect(byTestId('motion-sensor-error').textContent).toContain('denied');

    // Thrown permission error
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

  it('updates tuning sliders immediately, reflects screen-down pause, and restores defaults', async () => {
    installScreenOrientation();

    await act(async () => {
      root.render(<MotionLab />);
    });

    await act(async () => {
      byTestId('motion-toggle-btn').click();
    });

    const pitchDeadzone = container.querySelector(
      'input[aria-label="Pitch Deadzone"]',
    ) as HTMLInputElement;
    const steerDeadzone = container.querySelector(
      'input[aria-label="Steering Deadzone"]',
    ) as HTMLInputElement;
    const maxPitch = container.querySelector(
      'input[aria-label="Max Pitch Angle"]',
    ) as HTMLInputElement;
    const maxSteer = container.querySelector(
      'input[aria-label="Max Steering Angle"]',
    ) as HTMLInputElement;
    const accelRate = container.querySelector(
      'input[aria-label="Acceleration Rate"]',
    ) as HTMLInputElement;
    const brakeRate = container.querySelector(
      'input[aria-label="Braking Rate"]',
    ) as HTMLInputElement;

    const initialPitchBandHeight = byTestId('bullseye-pitch-flat-band').style.height;

    await act(async () => {
      setRangeValue(pitchDeadzone, 15);
      setRangeValue(steerDeadzone, 12);
      setRangeValue(maxPitch, 40);
      setRangeValue(maxSteer, 45);
      setRangeValue(accelRate, 100);
      setRangeValue(brakeRate, 150);
    });

    expect(byTestId('bullseye-pitch-flat-band').style.height).not.toBe(initialPitchBandHeight);
    expect(accelRate.value).toBe('100');

    // Screen-down pause
    await act(async () => {
      dispatchOrientation(20, 0);
      dispatchOrientation(120, 0);
      vi.advanceTimersByTime(100);
    });
    expect(byTestId('motion-pitch-badge').textContent).toContain('Paused (Screen Down)');

    // Reset Defaults
    await act(async () => {
      byTestId('motion-reset-defaults-btn').click();
    });
    expect(pitchDeadzone.value).toBe('7');
    expect(steerDeadzone.value).toBe('6');
    expect(maxPitch.value).toBe('30');
    expect(maxSteer.value).toBe('30');
    expect(accelRate.value).toBe('50');
    expect(brakeRate.value).toBe('90');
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

    // Re-create root so afterEach unmount is a clean no-op
    root = createRoot(container);
  });
});
