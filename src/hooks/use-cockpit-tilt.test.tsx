// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { STEER_COALESCE_INTERVAL_MS } from '../core/constants.ts';
import type { VehicleSession } from '../session/vehicle-session.ts';
import { useCockpitTilt, type CockpitTiltState } from './use-cockpit-tilt.ts';

function dispatchOrientation(beta: number | null, gamma: number | null): void {
  const event = new Event('deviceorientation') as DeviceOrientationEvent;
  Object.defineProperty(event, 'beta', { value: beta });
  Object.defineProperty(event, 'gamma', { value: gamma });
  window.dispatchEvent(event);
}

function Harness({
  session,
  enabled,
  onState,
}: {
  session: VehicleSession;
  enabled: boolean;
  onState: (state: CockpitTiltState) => void;
}) {
  onState(useCockpitTilt({ session, enabled }));
  return null;
}

describe('useCockpitTilt (src/hooks/use-cockpit-tilt.ts)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    vi.setSystemTime(10000);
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

  it('requests iOS orientation permission once, maps landscape roll with 2% quantization and ease-in, coalesces writes, and removes flip clamp', async () => {
    const reqPerm = vi.fn(async () => 'granted');
    vi.stubGlobal('DeviceOrientationEvent', { requestPermission: reqPerm });
    Object.defineProperty(screen, 'orientation', { configurable: true, value: { angle: 90 } });

    const setSteering = vi.fn(async () => undefined);
    const session = {
      getCapabilities: () => ({ canSteer: true }),
      drive: { setSteering, isManeuverActive: () => false },
    } as unknown as VehicleSession;

    let api!: CockpitTiltState;
    await act(async () => {
      root.render(<Harness session={session} enabled={true} onState={(s) => (api = s)} />);
    });

    api.requestPermissionOnGesture();
    api.requestPermissionOnGesture();
    expect(reqPerm).toHaveBeenCalledTimes(1);

    // Null angles ignored
    await act(async () => {
      dispatchOrientation(null, 20);
    });
    expect(setSteering).not.toHaveBeenCalled();

    // Inside flat ±7° deadzone: tiltDeg updates live while steerPct stays 0.
    // First sample sends center 0 once; subsequent deadzone updates emit zero redundant BLE writes.
    await act(async () => {
      dispatchOrientation(4.5, 0);
    });
    expect(api.tiltDeg).toBe(4.5);
    expect(api.steerPct).toBe(0);
    expect(api.isCentered).toBe(true);
    expect(setSteering).toHaveBeenCalledTimes(1);
    expect(setSteering).toHaveBeenLastCalledWith(0);

    await act(async () => {
      dispatchOrientation(-3.2, 0);
    });
    expect(api.tiltDeg).toBe(-3.2);
    expect(api.steerPct).toBe(0);
    expect(setSteering).toHaveBeenCalledTimes(1);

    // First right tilt in landscape (angle=90 -> +beta=19.5 -> ease-in 25%, quantized to 26%)
    setSteering.mockClear();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STEER_COALESCE_INTERVAL_MS);
      dispatchOrientation(19.5, 0);
    });
    expect(api.tiltDeg).toBe(19.5);
    expect(api.steerPct).toBe(26);
    expect(api.isCentered).toBe(false);
    expect('isInverted' in api).toBe(false);
    expect(setSteering).toHaveBeenCalledTimes(1);
    expect(setSteering).toHaveBeenLastCalledWith(0.26);

    // Rapid follow-up within coalesce window defers until interval expires
    await act(async () => {
      dispatchOrientation(32, 0);
    });
    expect(setSteering).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STEER_COALESCE_INTERVAL_MS);
    });
    expect(setSteering).toHaveBeenCalledTimes(2);
    expect(setSteering).toHaveBeenLastCalledWith(1);

    // Tilt past vertical does NOT force a screen-down 0% flip clamp
    await act(async () => {
      dispatchOrientation(120, 0);
      await vi.advanceTimersByTimeAsync(STEER_COALESCE_INTERVAL_MS);
    });
    expect(api.steerPct).not.toBe(0);
    expect(setSteering).toHaveBeenLastCalledWith(1);
  });

  it('drops intermediate angles while a BLE steering write is in flight and sends only the latest target', async () => {
    Object.defineProperty(screen, 'orientation', { configurable: true, value: { angle: 90 } });
    const resolvers: Array<() => void> = [];
    const setSteering = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolvers.push(resolve);
        }),
    );
    const session = {
      getCapabilities: () => ({ canSteer: true }),
      drive: { setSteering, isManeuverActive: () => false },
    } as unknown as VehicleSession;

    await act(async () => {
      root.render(<Harness session={session} enabled={true} onState={() => undefined} />);
    });

    // Initial write starts in flight (+100%)
    await act(async () => {
      dispatchOrientation(32, 0);
    });
    expect(setSteering).toHaveBeenCalledTimes(1);
    expect(setSteering).toHaveBeenLastCalledWith(1);

    // Sweep through 10 intermediate tilts ending at -100% while first write is still pending
    await act(async () => {
      for (const beta of [24, 18, 12, 6, 0, -6, -12, -18, -24, -32]) {
        dispatchOrientation(beta, 0);
        await vi.advanceTimersByTimeAsync(STEER_COALESCE_INTERVAL_MS);
      }
    });
    // Strict single-in-flight: zero queued writes while first is pending
    expect(setSteering).toHaveBeenCalledTimes(1);

    // Completing the first write immediately flushes ONLY the latest (-1) target (sign reversal)
    await act(async () => {
      resolvers.shift()?.();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(setSteering).toHaveBeenCalledTimes(2);
    expect(setSteering).toHaveBeenLastCalledWith(-1);

    await act(async () => {
      resolvers.shift()?.();
    });
  });

  it('falls back to non-zero window.orientation when screen.orientation.angle is 0', async () => {
    Object.defineProperty(screen, 'orientation', { configurable: true, value: { angle: 0 } });
    Object.defineProperty(window, 'orientation', { configurable: true, value: -90 });

    const setSteering = vi.fn(async () => undefined);
    const session = {
      getCapabilities: () => ({ canSteer: true }),
      drive: { setSteering, isManeuverActive: () => false },
    } as unknown as VehicleSession;

    let api!: CockpitTiltState;
    await act(async () => {
      root.render(<Harness session={session} enabled={true} onState={(s) => (api = s)} />);
    });

    await act(async () => {
      dispatchOrientation(-32, 0);
    });
    // -90 deg (270 deg) maps negative beta to right turn (+100%)
    expect(api.steerPct).toBe(100);
    expect(setSteering).toHaveBeenLastCalledWith(1);
    Object.defineProperty(window, 'orientation', { configurable: true, value: 0 });
  });

  it('pauses outbound steering commands while an autonomous maneuver is active or when disabled', async () => {
    Object.defineProperty(screen, 'orientation', { configurable: true, value: { angle: 270 } });
    const setSteering = vi.fn(async () => undefined);
    let maneuverActive = true;
    const session = {
      getCapabilities: () => ({ canSteer: true }),
      drive: { setSteering, isManeuverActive: () => maneuverActive },
    } as unknown as VehicleSession;

    let api!: CockpitTiltState;
    await act(async () => {
      root.render(<Harness session={session} enabled={true} onState={(s) => (api = s)} />);
    });

    await act(async () => {
      dispatchOrientation(-25, 0);
      await vi.advanceTimersByTimeAsync(STEER_COALESCE_INTERVAL_MS * 2);
    });
    expect(setSteering).not.toHaveBeenCalled();

    // Maneuver ends -> outbound steering resumes on next tilt update
    maneuverActive = false;
    await act(async () => {
      dispatchOrientation(-32, 0); // angle=270, negative beta -> right full steer
    });
    expect(api.steerPct).toBe(100);
    expect(setSteering).toHaveBeenCalledTimes(1);
    expect(setSteering).toHaveBeenLastCalledWith(1);

    // Disabling hook detaches listener and resets display state
    await act(async () => {
      root.render(<Harness session={session} enabled={false} onState={(s) => (api = s)} />);
    });
    expect(api.steerPct).toBe(0);
    expect(api.tiltDeg).toBe(0);
    expect(api.isCentered).toBe(true);
    setSteering.mockClear();
    await act(async () => {
      dispatchOrientation(32, 0);
    });
    expect(setSteering).not.toHaveBeenCalled();
  });
});
