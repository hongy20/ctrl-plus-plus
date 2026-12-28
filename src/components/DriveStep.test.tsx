// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MockHubAdapter } from '../__testing__/mock-hub-adapter.ts';
import { BRAKE_TAP_MAX_MS, STALL_HOLD_MS, STEER_CAL_SETTLE_MS } from '../core/constants.ts';
import { VehicleSession } from '../session/vehicle-session.ts';
import { DriveStep } from './DriveStep.tsx';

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

async function flushMicrotasks(ticks = 50): Promise<void> {
  for (let i = 0; i < ticks; i += 1) {
    await Promise.resolve();
  }
}

function dispatchPointer(target: Element, type: string, pointerId = 1): void {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'pointerId', { value: pointerId });
  target.dispatchEvent(event);
}

async function connectAndCalibrate(session: VehicleSession, adapter: MockHubAdapter) {
  const connectPromise = session.hub.connect();
  await flushMicrotasks();
  adapter.emitMessage(encodeBatteryPacket(85));
  await connectPromise;

  const calPromise = session.calibration.runSteering();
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
  await calPromise;
}

function Harness({
  session,
  initialStarted = false,
  onExit,
}: {
  session: VehicleSession;
  initialStarted?: boolean;
  onExit?: () => void;
}) {
  const [, setTick] = useState(0);
  const [started, setStarted] = useState(initialStarted);
  useEffect(() => session.subscribe(() => setTick((n) => n + 1)), [session]);
  return (
    <DriveStep
      session={session}
      sessionStarted={started}
      onSessionStartedChange={setStarted}
      onExit={onExit}
      navigationMenu={<div data-testid="mock-nav-menu">Menu</div>}
    />
  );
}

describe('DriveStep (src/components/DriveStep.tsx)', () => {
  let container: HTMLDivElement;
  let root: Root;
  let requestFullscreenMock: ReturnType<typeof vi.fn>;
  let exitFullscreenMock: ReturnType<typeof vi.fn>;
  let fullscreenEl: Element | null;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    vi.setSystemTime(10000);
    vi.stubGlobal('localStorage', createMemoryStorage());

    fullscreenEl = null;
    requestFullscreenMock = vi.fn(async () => {
      fullscreenEl = document.documentElement;
      document.dispatchEvent(new Event('fullscreenchange'));
    });
    exitFullscreenMock = vi.fn(async () => {
      fullscreenEl = null;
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
      value: exitFullscreenMock,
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

  it('starts in standby with menu visible, hides menu and enters fullscreen on Start, and renders zero VehicleStage', async () => {
    const adapter = new MockHubAdapter('hub-drive', 'Buggy');
    const session = new VehicleSession(adapter);
    await connectAndCalibrate(session, adapter);

    await act(async () => {
      root.render(<Harness session={session} />);
    });

    expect(container.querySelector('[data-testid="wizard-step-3-standby"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="mock-nav-menu"]')).not.toBeNull();
    expect(container.textContent).not.toContain('✓ Connect');

    await act(async () => {
      (container.querySelector('[data-testid="start-driving-btn"]') as HTMLButtonElement).click();
      await flushMicrotasks();
    });

    expect(requestFullscreenMock).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-testid="wizard-step-3-cockpit"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="mock-nav-menu"]')).toBeNull();
    expect(container.querySelector('[data-testid="vehicle-stage"]')).toBeNull();
    expect(container.querySelectorAll('[data-testid="cockpit-estop-btn"]')).toHaveLength(1);
    const consoleTray = container.querySelector('[data-testid="next-move-console"]') as HTMLElement;
    expect(consoleTray.querySelector('[data-testid="cockpit-estop-btn"]')).not.toBeNull();
    expect(consoleTray.querySelector('[data-testid="estop-icon"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="instrument-cluster"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="brake-pedal"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="gear-box"]')).not.toBeNull();
  });

  it('drives gears, neutral, brake step, brake hold, and handles E-STOP + Resume re-entering fullscreen', async () => {
    const adapter = new MockHubAdapter('hub-ctrl', 'Buggy');
    const session = new VehicleSession(adapter);
    await connectAndCalibrate(session, adapter);

    const setSpeedSpy = vi.spyOn(session.drive, 'setSpeed').mockResolvedValue(undefined);
    const brakeSpy = vi.spyOn(session.drive, 'brake').mockResolvedValue({ completed: true });

    await act(async () => {
      root.render(<Harness session={session} />);
    });
    await act(async () => {
      (container.querySelector('[data-testid="start-driving-btn"]') as HTMLButtonElement).click();
      await flushMicrotasks();
    });

    await act(async () => {
      (container.querySelector('[data-testid="gear-btn-3"]') as HTMLButtonElement).click();
      await flushMicrotasks();
    });
    expect(setSpeedSpy).toHaveBeenCalledWith(0.6 * session.drive.getMaxSpeedMps());
    expect(container.querySelector('[data-testid="cluster-gear"]')?.textContent).toBe('3');

    await act(async () => {
      (container.querySelector('[data-testid="gear-btn-N"]') as HTMLButtonElement).click();
      await flushMicrotasks();
    });
    expect(brakeSpy).toHaveBeenCalledWith('full');
    expect(container.querySelector('[data-testid="cluster-gear"]')?.textContent).toBe('N');

    const brakePedal = container.querySelector('[data-testid="brake-pedal"]') as HTMLButtonElement;
    brakeSpy.mockClear();
    await act(async () => {
      dispatchPointer(brakePedal, 'pointerdown', 1);
      vi.advanceTimersByTime(60);
      dispatchPointer(brakePedal, 'pointerup', 1);
      await flushMicrotasks();
    });
    expect(brakeSpy).toHaveBeenCalledWith('step');

    brakeSpy.mockClear();
    await act(async () => {
      dispatchPointer(brakePedal, 'pointerdown', 2);
      vi.advanceTimersByTime(BRAKE_TAP_MAX_MS);
      dispatchPointer(brakePedal, 'pointerup', 2);
      await flushMicrotasks();
    });
    expect(brakeSpy).toHaveBeenCalledWith('full');

    // Manual E-STOP shows Resume overlay without sandwich menu
    await act(async () => {
      (container.querySelector('[data-testid="cockpit-estop-btn"]') as HTMLButtonElement).click();
      await flushMicrotasks();
    });
    expect(session.getState()).toBe('EMERGENCY_STOP');
    expect(container.querySelector('[data-testid="estop-resume-overlay"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="mock-nav-menu"]')).toBeNull();

    requestFullscreenMock.mockClear();
    fullscreenEl = null;
    await act(async () => {
      (container.querySelector('[data-testid="estop-resume-btn"]') as HTMLButtonElement).click();
      await flushMicrotasks();
    });
    expect(requestFullscreenMock).toHaveBeenCalledTimes(1);
    expect(session.getState()).toBe('READY');
    expect(container.querySelector('[data-testid="estop-resume-overlay"]')).toBeNull();
  });

  it('auto-shifts to 1st gear (+20%) on target_reached recovery and stays stopped on trapped', async () => {
    const adapter = new MockHubAdapter('hub-rec', 'Buggy');
    const session = new VehicleSession(adapter);
    await connectAndCalibrate(session, adapter);

    vi.spyOn(session.drive, 'isBlocked').mockReturnValue(true);
    vi.spyOn(session.drive, 'getBlockedDirection').mockReturnValue('forward');
    const setSpeedSpy = vi.spyOn(session.drive, 'setSpeed').mockResolvedValue(undefined);
    const recoverySpy = vi.spyOn(session.drive, 'runRecoveryManeuver').mockResolvedValueOnce({
      kind: 'reverse_right_90',
      completed: true,
      reason: 'target_reached',
      legsUsed: 1,
      turnedDeg: 85,
      durationMs: 1200,
    });

    await act(async () => {
      root.render(<Harness session={session} initialStarted />);
    });

    await act(async () => {
      (
        container.querySelector('[data-testid="next-move-reverse_right_90"]') as HTMLButtonElement
      ).click();
      await flushMicrotasks();
    });

    expect(recoverySpy).toHaveBeenCalledWith('reverse_right_90');
    expect(setSpeedSpy).toHaveBeenCalledWith(0.2 * session.drive.getMaxSpeedMps());

    // Trapped maneuver does NOT auto-cruise
    setSpeedSpy.mockClear();
    recoverySpy.mockResolvedValueOnce({
      kind: 'reverse_left_90',
      completed: false,
      reason: 'trapped',
      legsUsed: 2,
      turnedDeg: 10,
      durationMs: 2500,
    });

    await act(async () => {
      (
        container.querySelector('[data-testid="next-move-reverse_left_90"]') as HTMLButtonElement
      ).click();
      await flushMicrotasks();
    });
    expect(setSpeedSpy).not.toHaveBeenCalled();
  });

  it('triggers E-STOP overlay on unexpected fullscreen exit', async () => {
    const adapter = new MockHubAdapter('hub-fs', 'Buggy');
    const session = new VehicleSession(adapter);
    await connectAndCalibrate(session, adapter);

    await act(async () => {
      root.render(<Harness session={session} />);
    });
    await act(async () => {
      (container.querySelector('[data-testid="start-driving-btn"]') as HTMLButtonElement).click();
      await flushMicrotasks();
    });

    await act(async () => {
      fullscreenEl = null;
      document.dispatchEvent(new Event('fullscreenchange'));
      await flushMicrotasks();
    });

    expect(session.getState()).toBe('EMERGENCY_STOP');
    expect(container.querySelector('[data-testid="estop-resume-overlay"]')?.textContent).toContain(
      'Exited fullscreen mode',
    );
  });

  it('calls onExit from the E-STOP overlay without rendering Copy Logs buttons', async () => {
    const adapter = new MockHubAdapter('hub-exit', 'Buggy');
    const session = new VehicleSession(adapter);
    await connectAndCalibrate(session, adapter);

    const onExit = vi.fn();
    await act(async () => {
      root.render(<Harness session={session} onExit={onExit} />);
    });
    expect(container.querySelector('[data-testid="standby-copy-logs-btn"]')).toBeNull();

    await act(async () => {
      (container.querySelector('[data-testid="start-driving-btn"]') as HTMLButtonElement).click();
      await flushMicrotasks();
    });
    await act(async () => {
      (container.querySelector('[data-testid="cockpit-estop-btn"]') as HTMLButtonElement).click();
      await flushMicrotasks();
    });
    expect(container.querySelector('[data-testid="estop-copy-logs-btn"]')).toBeNull();

    await act(async () => {
      (container.querySelector('[data-testid="estop-exit-btn"]') as HTMLButtonElement).click();
    });
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('tracks live targetSpeedMps in Gearbox and disables both Gearbox and BrakePedal during maneuvers while keeping E-STOP active', async () => {
    const adapter = new MockHubAdapter('hub-lock', 'Buggy');
    const session = new VehicleSession(adapter);
    await connectAndCalibrate(session, adapter);

    const maxSpeed = session.drive.getMaxSpeedMps();
    vi.spyOn(session.drive, 'isManeuverActive').mockReturnValue(true);
    vi.spyOn(session.drive, 'getTargetSpeedMps').mockReturnValue(-0.5 * maxSpeed);
    vi.spyOn(session.drive, 'getTargetSteerNorm').mockReturnValue(-1);
    vi.spyOn(session.drive, 'getCurrentSteerNorm').mockReturnValue(0);
    const setSteeringSpy = vi.spyOn(session.drive, 'setSteering');

    await act(async () => {
      root.render(<Harness session={session} initialStarted />);
    });

    const gearBox = container.querySelector('[data-testid="gear-box"]') as HTMLElement;
    const brakePedal = container.querySelector('[data-testid="brake-pedal"]') as HTMLButtonElement;
    const estopBtn = container.querySelector('[data-testid="cockpit-estop-btn"]') as HTMLButtonElement;
    const track = container.querySelector('[data-testid="tbar-track"]') as HTMLElement;

    expect(gearBox.getAttribute('data-disabled')).toBe('true');
    expect(track.getAttribute('aria-disabled')).toBe('true');
    expect(brakePedal.disabled).toBe(true);
    expect(estopBtn.disabled).toBe(false);
    expect(container.querySelector('[data-testid="cluster-gear"]')?.textContent).toBe('R');
    expect(
      (container.querySelector('[data-testid="tbar-handle"]') as HTMLElement).style.top,
    ).toBe('89.32%');
    expect(
      container.querySelector('[data-testid="cluster-steering-wheel"]')?.getAttribute('transform'),
    ).toContain('rotate(-90.0)');
    expect(
      container.querySelector('[data-testid="cluster-tilt-indicator"]')?.getAttribute('data-disabled'),
    ).toBe('true');
    expect(container.querySelector('[data-testid="cluster-tilt-deg"]')?.textContent).toBe('TILT OFF');

    await act(async () => {
      const event = new Event('deviceorientation') as DeviceOrientationEvent;
      Object.defineProperty(event, 'beta', { value: 25 });
      Object.defineProperty(event, 'gamma', { value: 25 });
      window.dispatchEvent(event);
      await flushMicrotasks();
    });
    expect(container.querySelector('[data-testid="cluster-tilt-deg"]')?.textContent).toBe('TILT OFF');
    expect(
      container.querySelector('[data-testid="cluster-tilt-needle"]')?.getAttribute('transform'),
    ).toContain('rotate(0.0)');
    expect(setSteeringSpy).not.toHaveBeenCalled();
  });
});
