// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MockHubAdapter } from '../__testing__/mock-hub-adapter.ts';
import { App } from '../App.tsx';
import {
  DRIVE_STALL_GRACE_MS,
  DRIVE_STALL_WINDOW_MS,
  HUB_IMU_ORIENTATION_PORT,
  STALL_HOLD_MS,
  STEER_CAL_SETTLE_MS,
  UTURN_STEER_SETTLE_MS,
} from '../core/constants.ts';
import { DebugLogger } from '../core/debug-logger.ts';
import { VehicleSession } from '../session/vehicle-session.ts';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

function encodeBatteryPacket(pct: number): Uint8Array {
  return new Uint8Array([0x06, 0x00, 0x01, 0x06, 0x06, pct]);
}

function encodePosPacket(port: number, angleDeg: number): Uint8Array {
  const buf = new Uint8Array(8);
  buf[0] = 0x08;
  buf[1] = 0x00;
  buf[2] = 0x45;
  buf[3] = port;
  new DataView(buf.buffer).setInt32(4, angleDeg, true);
  return buf;
}

function encodeImuPacket(port: number, x: number, y: number, z: number): Uint8Array {
  const buf = new Uint8Array(10);
  buf[0] = 0x0a;
  buf[1] = 0x00;
  buf[2] = 0x45;
  buf[3] = port;
  const view = new DataView(buf.buffer);
  view.setInt16(4, x, true);
  view.setInt16(6, y, true);
  view.setInt16(8, z, true);
  return buf;
}

function dispatchOrientation(beta: number, gamma: number): void {
  const event = new Event('deviceorientation') as DeviceOrientationEvent;
  Object.defineProperty(event, 'beta', { value: beta });
  Object.defineProperty(event, 'gamma', { value: gamma });
  window.dispatchEvent(event);
}

async function flushMicrotasks(ticks = 50): Promise<void> {
  for (let i = 0; i < ticks; i += 1) {
    await Promise.resolve();
  }
}

async function enterCockpit(container: HTMLDivElement, adapter: MockHubAdapter) {
  await act(async () => {
    (container.querySelector('[data-testid="step1-connect-btn"]') as HTMLButtonElement).click();
    await flushMicrotasks();
    adapter.emitMessage(encodeBatteryPacket(88));
    await flushMicrotasks();
  });
  await act(async () => {
    (container.querySelector('[data-testid="step1-battery-nimh"]') as HTMLButtonElement).click();
    (container.querySelector('[data-testid="step1-led-green"]') as HTMLButtonElement).click();
    await flushMicrotasks();
  });
  await act(async () => {
    (container.querySelector('[data-testid="step1-next-btn"]') as HTMLButtonElement).click();
  });

  // Step 2 required steering calibration
  await act(async () => {
    (
      container.querySelector('[data-testid="step2-calibrate-steering-btn"]') as HTMLButtonElement
    ).click();
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x00, -100));
    adapter.emitMessage(encodePosPacket(0x01, -90));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x00, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x00, -100));
    adapter.emitMessage(encodePosPacket(0x01, 90));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x00, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x01, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();
  });

  await act(async () => {
    (container.querySelector('[data-testid="step2-next-btn"]') as HTMLButtonElement).click();
  });

  expect(container.querySelector('[data-testid="wizard-step-3-standby"]')).not.toBeNull();
  expect(container.querySelector('[data-testid="app-header-brand"]')?.textContent).toBe('Ctrl++');
  expect(container.querySelector('[data-testid="wizard-stepper"]')?.getAttribute('data-step')).toBe('3');
  expect(container.querySelector('[data-testid="nav-menu-button"]')).not.toBeNull();

  await act(async () => {
    (container.querySelector('[data-testid="start-driving-btn"]') as HTMLButtonElement).click();
    await flushMicrotasks();
  });

  expect(container.querySelector('[data-testid="wizard-step-3-cockpit"]')).not.toBeNull();
  expect(container.querySelector('[data-testid="app-top-header"]')).toBeNull();
  expect(container.querySelector('[data-testid="nav-menu-button"]')).toBeNull();
  expect(container.querySelector('[data-testid="vehicle-stage"]')).toBeNull();
}

async function triggerDriveStall(adapter: MockHubAdapter, startPos = 0) {
  const totalMs = DRIVE_STALL_GRACE_MS + DRIVE_STALL_WINDOW_MS + 300;
  for (let elapsed = 0; elapsed <= totalMs; elapsed += 100) {
    adapter.emitMessage(encodePosPacket(0x00, startPos));
    await vi.advanceTimersByTimeAsync(100);
    await flushMicrotasks();
  }
}

describe('Final Vehicle Control UI end-to-end (src/__integration__/final-vehicle-control-ui.test.tsx)', () => {
  let container: HTMLDivElement;
  let root: Root;
  let fullscreenEl: Element | null;
  let requestFullscreenMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    vi.setSystemTime(30000);
    vi.stubGlobal('localStorage', createMemoryStorage());
    window.history.replaceState(null, '', '/');

    class MockDeviceOrientationEvent extends Event {}
    vi.stubGlobal('DeviceOrientationEvent', MockDeviceOrientationEvent);

    fullscreenEl = null;
    requestFullscreenMock = vi.fn(async () => {
      fullscreenEl = document.documentElement;
      document.dispatchEvent(new Event('fullscreenchange'));
    });
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: true });
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => fullscreenEl,
    });
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      value: requestFullscreenMock,
    });
    Object.defineProperty(document, 'exitFullscreen', {
      configurable: true,
      value: vi.fn(async () => {
        fullscreenEl = null;
        document.dispatchEvent(new Event('fullscreenchange'));
      }),
    });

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

  it('completes Step 1 -> 2 -> 3, detects forward stall, executes #67 reverse_right_90 while ignoring tilt, and auto-cruises in 1st gear', async () => {
    const adapter = new MockHubAdapter('hub-e2e-fwd', 'Buggy');
    const session = new VehicleSession(adapter, new DebugLogger({ enabled: false }));

    await act(async () => {
      root.render(<App session={session} />);
    });

    await enterCockpit(container, adapter);
    expect(requestFullscreenMock).toHaveBeenCalledTimes(1);
    expect(session.hub.getProfile()?.batteryType).toBe('nimh');
    expect(session.hub.getProfile()?.ledColor).toBe('green');
    expect(document.documentElement.getAttribute('data-led-theme')).toBe('green');
    expect(document.documentElement.style.getPropertyValue('--theme-bg')).toBe('#03120a');
    expect(document.documentElement.style.getPropertyValue('--theme-surface')).toBe('#071f13');
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe('#03120a');
    expect(container.querySelector('[data-testid="app-top-header"]')).toBeNull();
    expect(container.querySelector('[data-testid="telltale-flip"]')).toBeNull();
    expect(container.querySelector('[data-testid="cluster-voltage"]')).toBeNull();
    expect(container.querySelector('[data-testid="cluster-speed-mps"]')).toBeNull();
    expect(container.querySelector('[data-testid="cluster-speed-pct"]')).toBeNull();
    expect(
      container.querySelector('[data-testid="cluster-battery-bar"]')?.getAttribute('stroke'),
    ).toBe('#22c55e');
    expect(
      container
        .querySelector('[data-testid="cluster-steering-wheel"]')
        ?.getAttribute('data-yoke-width'),
    ).toBe('124');

    const consoleTray = container.querySelector('[data-testid="next-move-console"]') as HTMLElement;
    expect(consoleTray.querySelector('[data-testid="cockpit-estop-btn"]')).not.toBeNull();
    expect(consoleTray.querySelector('[data-testid="estop-icon"]')).not.toBeNull();

    // Drive forward in 3rd gear and stall
    await act(async () => {
      (container.querySelector('[data-testid="gear-btn-3"]') as HTMLButtonElement).click();
      await flushMicrotasks();
    });
    expect(container.querySelector('[data-testid="cluster-target-highlight"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="cluster-target-marker"]')).not.toBeNull();

    // Verify racing yoke tracks calibrated vehicle steering encoder independently of phone tilt
    await act(async () => {
      adapter.emitMessage(encodePosPacket(0x01, 45)); // +45° / 90° = +50% -> wheel rotate(45.0)
      await flushMicrotasks();
    });
    expect(
      container.querySelector('[data-testid="cluster-steering-wheel"]')?.getAttribute('transform'),
    ).toContain('rotate(45.0)');
    await act(async () => {
      adapter.emitMessage(encodePosPacket(0x01, 0));
      await flushMicrotasks();
    });

    await act(async () => {
      await triggerDriveStall(adapter, 0);
    });

    expect(session.drive.isBlocked()).toBe(true);
    expect(session.drive.getBlockedDirection()).toBe('forward');
    expect(container.querySelector('[data-testid="telltale-stall"]')?.textContent).toContain('FWD');
    // Bottom tray holds kill-switch E-STOP + all 7 centered maneuver icons (8 buttons total)
    expect(container.querySelectorAll('[data-testid="next-move-console"] button')).toHaveLength(8);
    expect(container.querySelectorAll('[data-testid^="next-move-"]')).toHaveLength(8); // console + 7 actions
    expect(
      (container.querySelector('[data-testid="next-move-reverse_left_90"]') as HTMLButtonElement)
        .disabled,
    ).toBe(false);
    expect(
      (container.querySelector('[data-testid="next-move-reverse_uturn_180"]') as HTMLButtonElement)
        .disabled,
    ).toBe(false);
    expect(
      (container.querySelector('[data-testid="next-move-reverse_right_90"]') as HTMLButtonElement)
        .disabled,
    ).toBe(false);
    expect(
      (container.querySelector('[data-testid="next-move-uturn-left"]') as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      container
        .querySelector('[data-testid="next-move-uturn-left"]')
        ?.getAttribute('data-prohibited'),
    ).toBe('true');
    expect(container.querySelector('[data-testid="cluster-gear"]')?.textContent).toBe('N');

    // Trigger reverse_right_90 recovery maneuver
    const steerSpy = vi.spyOn(session.drive, 'setSteering');
    // Phase A: start maneuver, verify tilt suppression, enter reverse clearance leg
    await act(async () => {
      (
        container.querySelector('[data-testid="next-move-reverse_right_90"]') as HTMLButtonElement
      ).click();
      await flushMicrotasks();

      // Tilt during active maneuver MUST NOT send outbound steering writes
      dispatchOrientation(25, 25);
      await vi.advanceTimersByTimeAsync(100);
      expect(steerSpy).not.toHaveBeenCalled();

      // Feed initial IMU, flush microtasks so sendSteer(0) schedules settle sleep, then advance past settle
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
      await flushMicrotasks();
      await vi.advanceTimersByTimeAsync(UTURN_STEER_SETTLE_MS + 50);
      await flushMicrotasks();
    });

    // Outside act: React has committed active reverse clearance DOM state
    expect(session.drive.isManeuverActive()).toBe(true);
    expect(
      container.querySelector('[data-testid="gear-box"]')?.getAttribute('data-disabled'),
    ).toBe('true');
    expect(
      (container.querySelector('[data-testid="brake-pedal"]') as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (container.querySelector('[data-testid="cockpit-estop-btn"]') as HTMLButtonElement).disabled,
    ).toBe(false);
    expect(container.querySelector('[data-testid="cluster-gear"]')?.textContent).toBe('R');
    expect(
      container.querySelector('[data-testid="cluster-tilt-indicator"]')?.getAttribute('data-disabled'),
    ).toBe('true');
    expect(container.querySelector('[data-testid="cluster-tilt-deg"]')?.textContent).toBe('TILT OFF');

    // Phase B: finish 0.25m reverse clearance and enter forward turn leg 1
    let pos = 0;
    await act(async () => {
      for (let i = 0; i < 12; i += 1) {
        pos += 25;
        adapter.emitMessage(encodePosPacket(0x00, pos));
        await vi.advanceTimersByTimeAsync(25);
        await flushMicrotasks();
      }
      await vi.advanceTimersByTimeAsync(UTURN_STEER_SETTLE_MS + 100);
      await flushMicrotasks();
    });

    const turnGear = container.querySelector('[data-testid="cluster-gear"]')?.textContent;
    expect(turnGear).not.toBe('N');
    expect(turnGear).not.toBe('R');
    expect(
      container.querySelector('[data-testid="gear-box"]')?.getAttribute('data-disabled'),
    ).toBe('true');
    expect(
      container.querySelector('[data-testid="cluster-steering-wheel"]')?.getAttribute('transform'),
    ).toContain('rotate(90.0)');

    // Phase C: turn leg 1 reaches >= 84° yaw (90° target - 6° tolerance)
    await act(async () => {
      for (let yaw = 0; yaw <= 90; yaw += 15) {
        pos -= 20;
        adapter.emitMessage(encodePosPacket(0x00, pos));
        adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -yaw, 0, 0));
        await vi.advanceTimersByTimeAsync(25);
        await flushMicrotasks();
      }
    });

    // Auto-cruises forward in 1st gear (+20%) upon target_reached and re-enables tilt indicator
    expect(session.drive.isBlocked()).toBe(false);
    expect(session.getState()).toBe('DRIVING');
    expect(container.querySelector('[data-testid="cluster-gear"]')?.textContent).toBe('1');
    expect(
      container.querySelector('[data-testid="cluster-tilt-indicator"]')?.getAttribute('data-disabled'),
    ).toBe('false');
  });

  it('surfaces reverse stall icons, cancels cleanly on E-STOP, resumes on fullscreen re-entry, and overrides with Restart on disconnect', async () => {
    const adapter = new MockHubAdapter('hub-e2e-rev', 'Buggy');
    const session = new VehicleSession(adapter, new DebugLogger({ enabled: false }));

    await act(async () => {
      root.render(<App session={session} />);
    });

    await enterCockpit(container, adapter);

    // Reverse gear stall -> forward_left_90 and forward_right_90 icons
    await act(async () => {
      (container.querySelector('[data-testid="gear-btn-R"]') as HTMLButtonElement).click();
      await flushMicrotasks();
      await triggerDriveStall(adapter, 0);
    });

    expect(session.drive.getBlockedDirection()).toBe('reverse');
    expect(container.querySelector('[data-testid="telltale-stall"]')?.textContent).toContain('REV');
    expect(
      (container.querySelector('[data-testid="next-move-forward_left_90"]') as HTMLButtonElement)
        .disabled,
    ).toBe(false);
    expect(
      (container.querySelector('[data-testid="next-move-forward_right_90"]') as HTMLButtonElement)
        .disabled,
    ).toBe(false);
    expect(
      (container.querySelector('[data-testid="next-move-reverse_uturn_180"]') as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      container
        .querySelector('[data-testid="next-move-reverse_uturn_180"]')
        ?.getAttribute('data-prohibited'),
    ).toBe('true');

    // Start recovery then preempt with E-STOP (no auto-cruise)
    await act(async () => {
      (
        container.querySelector('[data-testid="next-move-forward_left_90"]') as HTMLButtonElement
      ).click();
      await flushMicrotasks();
      (container.querySelector('[data-testid="cockpit-estop-btn"]') as HTMLButtonElement).click();
      await flushMicrotasks();
    });
    expect(session.getState()).toBe('EMERGENCY_STOP');
    expect(container.querySelector('[data-testid="estop-resume-overlay"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="cluster-gear"]')?.textContent).toBe('N');

    // Resume re-enters fullscreen after fullscreen exit
    requestFullscreenMock.mockClear();
    fullscreenEl = null;
    await act(async () => {
      (container.querySelector('[data-testid="estop-resume-btn"]') as HTMLButtonElement).click();
      await flushMicrotasks();
    });
    expect(requestFullscreenMock).toHaveBeenCalledTimes(1);
    expect(session.getState()).toBe('READY');

    // Unexpected fullscreen exit triggers E-STOP Resume overlay
    await act(async () => {
      fullscreenEl = null;
      document.dispatchEvent(new Event('fullscreenchange'));
      await flushMicrotasks();
    });
    expect(session.getState()).toBe('EMERGENCY_STOP');
    expect(container.querySelector('[data-testid="estop-resume-overlay"]')).not.toBeNull();

    // Unexpected BLE disconnect overrides Resume overlay with Restart fault overlay
    await act(async () => {
      adapter.simulateUnexpectedDisconnect();
      await flushMicrotasks();
    });
    expect(container.querySelector('[data-testid="estop-resume-overlay"]')).toBeNull();
    expect(container.querySelector('[data-testid="fault-overlay"]')).not.toBeNull();

    await act(async () => {
      (container.querySelector('[data-testid="fault-restart-btn"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="wizard-step-1"]')).not.toBeNull();
  });

  it('prevents tilt BLE backlog during rapid reversal, stops cleanly on brake hold, and exits cleanly from E-STOP', async () => {
    Object.defineProperty(screen, 'orientation', { configurable: true, value: { angle: 90 } });

    const adapter = new MockHubAdapter('hub-e2e-tilt-brake', 'Buggy');
    const session = new VehicleSession(adapter, new DebugLogger({ enabled: false }));

    await act(async () => {
      root.render(<App session={session} />);
    });
    await enterCockpit(container, adapter);

    // Drive forward in 3rd gear
    await act(async () => {
      (container.querySelector('[data-testid="gear-btn-3"]') as HTMLButtonElement).click();
      await flushMicrotasks();
    });
    expect(session.getState()).toBe('DRIVING');

    // Simulate slow BLE GATT writes while sweeping rapidly from right circle (+30°) to left (-30°)
    const steerResolvers: Array<() => void> = [];
    const steerTargets: number[] = [];
    adapter.sendHandler = async (packet) => {
      if (packet[2] === 0x81 && packet[3] === 0x01 && packet[5] === 0x0d) {
        steerTargets.push(new DataView(packet.buffer, packet.byteOffset, packet.byteLength).getInt32(6, true));
        await new Promise<void>((resolve) => {
          steerResolvers.push(resolve);
        });
      }
    };

    await act(async () => {
      dispatchOrientation(32, 0); // full right -> first in-flight write
      for (const beta of [24, 16, 8, 0, -8, -16, -24, -32]) {
        dispatchOrientation(beta, 0);
        await vi.advanceTimersByTimeAsync(50);
      }
      await flushMicrotasks();
    });
    // Strict single-in-flight: only the initial right turn is in flight (zero backlog!)
    expect(steerTargets).toHaveLength(1);
    expect(steerTargets[0]).toBeGreaterThan(0);

    // Release first write -> immediately sends latest opposite-direction left turn
    await act(async () => {
      steerResolvers.shift()?.();
      await flushMicrotasks();
    });
    expect(steerTargets).toHaveLength(2);
    expect(steerTargets[1]).toBeLessThan(0);

    await act(async () => {
      steerResolvers.shift()?.();
      await flushMicrotasks();
    });
    adapter.sendHandler = undefined;

    // Hold brake pedal -> stops cleanly to READY (Neutral)
    const brakePedal = container.querySelector('[data-testid="brake-pedal"]') as HTMLButtonElement;
    await act(async () => {
      const down = new Event('pointerdown', { bubbles: true, cancelable: true });
      Object.defineProperty(down, 'pointerId', { value: 7 });
      brakePedal.dispatchEvent(down);
      await vi.advanceTimersByTimeAsync(300);
      const up = new Event('pointerup', { bubbles: true, cancelable: true });
      Object.defineProperty(up, 'pointerId', { value: 7 });
      brakePedal.dispatchEvent(up);
      await flushMicrotasks();
    });
    expect(session.getState()).toBe('READY');
    expect(container.querySelector('[data-testid="cluster-gear"]')?.textContent).toBe('N');

    // E-STOP -> Exit cleanly to Step 1
    await act(async () => {
      (container.querySelector('[data-testid="cockpit-estop-btn"]') as HTMLButtonElement).click();
      await flushMicrotasks();
    });

    await act(async () => {
      (container.querySelector('[data-testid="estop-exit-btn"]') as HTMLButtonElement).click();
      await flushMicrotasks();
    });
    expect(adapter.isConnected()).toBe(false);
    expect(container.querySelector('[data-testid="fault-overlay"]')).toBeNull();
    expect(container.querySelector('[data-testid="wizard-step-1"]')).not.toBeNull();
  });
});
