// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  HEADING_HOLD_SETTLE_MS,
  HUB_IMU_ORIENTATION_PORT,
  HUB_VOLTAGE_PORT,
  STALL_HOLD_MS,
  DISTANCE_CAL_IMU_WAIT_MS,
  DISTANCE_CAL_TRIM_METERS,
  STATUS_TOAST_MS,
  STEER_CAL_SETTLE_MS,
  UTURN_STEER_SETTLE_MS,
} from '../core/constants.ts';
import { computeDistanceCalTargetDeg } from '../driver/telemetry.ts';
import { MockHubAdapter } from '../__testing__/mock-hub-adapter.ts';
import { DebugLogger } from '../core/debug-logger.ts';
import { VehicleSession } from '../session/vehicle-session.ts';
import { BenchApp } from './BenchApp.tsx';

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

async function flushMicrotasks(ticks = 50): Promise<void> {
  for (let i = 0; i < ticks; i += 1) {
    await Promise.resolve();
  }
}

describe('BenchApp UI (src/bench/BenchApp.tsx)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    vi.setSystemTime(10000);
    vi.stubGlobal('localStorage', createMemoryStorage());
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

  const findButton = (text: string): HTMLButtonElement => {
    const btn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === text,
    );
    if (!btn) {
      throw new Error(`Button not found: ${text}`);
    }
    return btn;
  };

  it('connects, updates LED, runs steering cal, drives, triggers E-STOP/Resume, and exports debug trace', async () => {
    const adapter = new MockHubAdapter('hub-bench', 'Buggy');
    const session = new VehicleSession(adapter);
    const writeTextMock = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock },
    });

    await act(async () => {
      root.render(<BenchApp session={session} />);
    });

    expect(container.querySelector('[data-testid="driver-state"]')?.textContent).toBe('DISCONNECTED');

    const headings = Array.from(container.querySelectorAll('h2')).map((h) => h.textContent?.trim());
    expect(headings).toEqual([
      '1. Hub',
      '2. Hub LED',
      '3. Battery',
      '4. Calibration',
      '5. Drive & Safety',
    ]);

    const ledSection = Array.from(container.querySelectorAll('section')).find(
      (sec) => sec.querySelector('h2')?.textContent?.trim() === '2. Hub LED',
    );
    expect(ledSection).toBeDefined();
    const ledButtons = Array.from(ledSection?.querySelectorAll('button') ?? []);
    expect(ledButtons.map((b) => b.textContent?.trim())).toEqual([
      'Pink',
      'Purple',
      'Blue',
      'Light Blue',
      'Cyan',
      'Green',
      'Yellow',
      'Orange',
      'Red',
      'White',
    ]);
    expect(ledButtons.every((b) => b.querySelector('span[aria-hidden="true"]') !== null)).toBe(true);

    // Enable Debug Logging
    const checkbox = container.querySelector('[data-testid="debug-log-toggle"]') as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    await act(async () => {
      checkbox.click();
    });
    expect(session.debugLog.isEnabled()).toBe(true);

    // Connect
    await act(async () => {
      findButton('Connect').click();
      await flushMicrotasks();
      adapter.emitMessage(encodeBatteryPacket(85));
      adapter.emitMessage(new Uint8Array([0x06, 0x00, 0x45, HUB_VOLTAGE_PORT, 0x48, 0x0d]));
      await flushMicrotasks();
    });
    expect(container.querySelector('[data-testid="driver-state"]')?.textContent).toBe('READY');
    expect(container.textContent).toContain('Battery: 83% (8.38V · hub 85%)');
    expect(container.textContent).toContain('Heading: --');
    expect(container.textContent).not.toContain('Cancel Distance Cal');
    expect(findButton('Start 1m Distance Cal').disabled).toBe(true);

    // LED update
    await act(async () => {
      findButton('Cyan').click();
      await flushMicrotasks();
    });
    expect(session.hub.getProfile()?.ledColor).toBe('cyan');
    expect(findButton('Cyan').className).toContain('bg-sky-700');

    // Rolling steering homing calibration
    await act(async () => {
      findButton('Run Steering Cal').click();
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
    expect(session.drive.isSteeringReady()).toBe(true);
    expect(findButton('Start 1m Distance Cal').disabled).toBe(false);
    expect(container.querySelector('[data-testid="steering-cal-summary"]')?.textContent).toBe(
      'Steering Cal: [-90°, 90°] · center 0°',
    );

    // Drive & Steer & E-STOP & Resume
    await act(async () => {
      findButton('Speed +30%').click();
      await flushMicrotasks();
      findButton('Steer +50%').click();
      await flushMicrotasks();
    });
    expect(container.querySelector('[data-testid="driver-state"]')?.textContent).toBe('DRIVING');

    // Brake Step (-20%) and Full Brake call session.drive.brake with their mode
    expect(container.textContent).not.toContain('Partial Brake');
    const brakeSpy = vi.spyOn(session.drive, 'brake').mockResolvedValue({ completed: true });
    await act(async () => {
      findButton('Brake Step (-20%)').click();
      await flushMicrotasks();
      findButton('Full Brake').click();
      await flushMicrotasks();
    });
    expect(brakeSpy.mock.calls).toEqual([['step'], ['full']]);
    brakeSpy.mockRestore();

    await act(async () => {
      findButton('E-STOP').click();
      await flushMicrotasks();
    });
    expect(container.querySelector('[data-testid="driver-state"]')?.textContent).toBe('EMERGENCY_STOP');

    await act(async () => {
      findButton('Resume').click();
      await flushMicrotasks();
    });
    expect(container.querySelector('[data-testid="driver-state"]')?.textContent).toBe('READY');

    // Copy JSON Trace
    await act(async () => {
      findButton('Copy JSON Trace').click();
      await flushMicrotasks();
    });
    expect(writeTextMock).toHaveBeenCalledTimes(1);
    const traceArea = container.querySelector('textarea') as HTMLTextAreaElement;
    expect(JSON.parse(traceArea.value).entries.length).toBeGreaterThan(0);

    // Clear log
    await act(async () => {
      findButton('Clear').click();
    });
    expect(session.debugLog.getEntries()).toEqual([]);
  });

  it('starts with Debug Log checked when configured like main.tsx, captures connect entries, and stops capturing when unchecked', async () => {
    const adapter = new MockHubAdapter('hub-bench-default-log', 'Buggy');
    const session = new VehicleSession(adapter, new DebugLogger({ enabled: true }));

    await act(async () => {
      root.render(<BenchApp session={session} />);
    });

    const checkbox = container.querySelector('[data-testid="debug-log-toggle"]') as HTMLInputElement;
    expect(checkbox.checked).toBe(true);
    expect(session.debugLog.isEnabled()).toBe(true);

    await act(async () => {
      findButton('Connect').click();
      await flushMicrotasks();
      adapter.emitMessage(encodeBatteryPacket(90));
      await flushMicrotasks();
    });

    const connectEntries = session.debugLog.getEntries();
    expect(connectEntries.some((e) => e.dir === 'cmd' && e.tag === 'hub.connect')).toBe(true);
    expect(connectEntries.some((e) => e.dir === 'tx')).toBe(true);
    expect(connectEntries.some((e) => e.dir === 'rx')).toBe(true);

    await act(async () => {
      checkbox.click();
    });
    expect(checkbox.checked).toBe(false);
    expect(session.debugLog.isEnabled()).toBe(false);

    const countAfterDisable = session.debugLog.getEntries().length;
    await act(async () => {
      findButton('Red').click();
      await flushMicrotasks();
    });
    expect(session.hub.getProfile()?.ledColor).toBe('red');
    expect(session.debugLog.getEntries().length).toBe(countAfterDisable);
  });

  it('skips tab-hidden E-STOP while parked in READY and latches EMERGENCY_STOP in DRIVING until Resume', async () => {
    const adapter = new MockHubAdapter('hub-bench-visibility', 'Buggy');
    const session = new VehicleSession(adapter);
    let visibility: DocumentVisibilityState = 'visible';
    const originalDescriptor = Object.getOwnPropertyDescriptor(document, 'visibilityState');
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibility,
    });

    try {
      await act(async () => {
        root.render(<BenchApp session={session} />);
      });

      await act(async () => {
        findButton('Connect').click();
        await flushMicrotasks();
        adapter.emitMessage(encodeBatteryPacket(85));
        await flushMicrotasks();
      });
      expect(container.querySelector('[data-testid="driver-state"]')?.textContent).toBe('READY');

      // Tab switch in READY keeps session READY without latching E-STOP
      await act(async () => {
        visibility = 'hidden';
        document.dispatchEvent(new Event('visibilitychange'));
        await flushMicrotasks();
      });
      expect(container.querySelector('[data-testid="driver-state"]')?.textContent).toBe('READY');
      expect(adapter.isConnected()).toBe(true);

      await act(async () => {
        visibility = 'visible';
        document.dispatchEvent(new Event('visibilitychange'));
        findButton('Speed +30%').click();
        await flushMicrotasks();
      });
      expect(container.querySelector('[data-testid="driver-state"]')?.textContent).toBe('DRIVING');

      await act(async () => {
        visibility = 'hidden';
        document.dispatchEvent(new Event('visibilitychange'));
        await flushMicrotasks();
      });

      expect(container.querySelector('[data-testid="driver-state"]')?.textContent).toBe('EMERGENCY_STOP');
      expect(adapter.isConnected()).toBe(true);
      expect(findButton('Resume').disabled).toBe(false);

      await act(async () => {
        visibility = 'visible';
        document.dispatchEvent(new Event('visibilitychange'));
        findButton('Resume').click();
        await flushMicrotasks();
      });
      expect(container.querySelector('[data-testid="driver-state"]')?.textContent).toBe('READY');
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(document, 'visibilityState', originalDescriptor);
      } else {
        delete (document as { visibilityState?: DocumentVisibilityState }).visibilityState;
      }
    }
  });

  it('displays live IMU heading while active, runs rolling steering cal, adjusts 1m distance via DistanceCalRuler, and saves kCal', async () => {
    const adapter = new MockHubAdapter('hub-bench-imu', 'Buggy');
    const session = new VehicleSession(adapter);

    await act(async () => {
      root.render(<BenchApp session={session} />);
    });

    await act(async () => {
      findButton('Connect').click();
      await flushMicrotasks();
      adapter.emitMessage(encodeBatteryPacket(92));
      await flushMicrotasks();
    });

    expect(container.textContent).toContain('Heading: --');
    expect(findButton('Start 1m Distance Cal').disabled).toBe(true);
    expect(findButton('Save Distance Cal').disabled).toBe(false);

    // Passive IMU frame in READY stays ignored
    await act(async () => {
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
      await flushMicrotasks();
    });
    expect(container.textContent).toContain('Heading: --');

    // Run rolling steering homing (-36..44 => centerPos 4)
    await act(async () => {
      findButton('Run Steering Cal').click();
      await flushMicrotasks();
      adapter.emitMessage(encodePosPacket(0x00, -100));
      adapter.emitMessage(encodePosPacket(0x01, -36));
      await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
      await flushMicrotasks();
      await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
      await flushMicrotasks();
      adapter.emitMessage(encodePosPacket(0x00, 0));
      await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
      await flushMicrotasks();
      adapter.emitMessage(encodePosPacket(0x00, -100));
      adapter.emitMessage(encodePosPacket(0x01, 44));
      await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
      await flushMicrotasks();
      await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
      await flushMicrotasks();
      adapter.emitMessage(encodePosPacket(0x00, 0));
      await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
      await flushMicrotasks();
      adapter.emitMessage(encodePosPacket(0x01, 4));
      await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
      await flushMicrotasks();
    });

    expect(container.textContent).toContain('Heading: --');
    expect(container.querySelector('[data-testid="steering-cal-summary"]')?.textContent).toBe(
      'Steering Cal: [-36°, 44°] · center 4°',
    );
    expect(findButton('Start 1m Distance Cal').disabled).toBe(false);

    // Start 1m distance calibration -> runs straight trim, updates center summary, completes drive, then clears Heading to '--'
    const trimDeg = computeDistanceCalTargetDeg(75.1, 28 / 36, DISTANCE_CAL_TRIM_METERS);
    const distanceTargetDeg = computeDistanceCalTargetDeg(75.1, 28 / 36);
    adapter.echoSteerGoTos();
    await act(async () => {
      findButton('Start 1m Distance Cal').click();
      await flushMicrotasks();
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
      await flushMicrotasks();
    });
    expect(container.textContent).toContain('Heading: 0.0°');

    await act(async () => {
      // Pass 1 drifts +10° clockwise (raw -10 for imuYawPolarity=-1) -> trims center from 4 to 1 (4 + round(-3.5))
      adapter.emitMessage(encodePosPacket(0x00, -trimDeg));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -10, 0, 0));
      await vi.advanceTimersByTimeAsync(120);
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -10, 0, 0));
      await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
      await flushMicrotasks();
      adapter.emitMessage(encodePosPacket(0x00, 0));
      await vi.advanceTimersByTimeAsync(120);
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -10, 0, 0));
      await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
      await flushMicrotasks();

      // Pass 2 centered at 1 confirms 0° drift & reverses back to 0 before 1m launch
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -10, 0, 0));
      adapter.emitMessage(encodePosPacket(0x01, 1));
      await flushMicrotasks();
      adapter.emitMessage(encodePosPacket(0x00, -trimDeg));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -10, 0, 0));
      await vi.advanceTimersByTimeAsync(120);
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -10, 0, 0));
      await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
      await flushMicrotasks();
      adapter.emitMessage(encodePosPacket(0x00, 0));
      await vi.advanceTimersByTimeAsync(120);
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -10, 0, 0));
      await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
      await flushMicrotasks();
    });
    expect(container.querySelector('[data-testid="steering-cal-summary"]')?.textContent).toBe(
      'Steering Cal: [-36°, 44°] · center 1°',
    );

    await act(async () => {
      adapter.emitMessage(encodePosPacket(0x00, -distanceTargetDeg));
      await flushMicrotasks();
      await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
      await flushMicrotasks();
    });
    expect(container.textContent).toContain('Heading: --');

    expect(container.querySelector('[data-testid="driver-state"]')?.textContent).toBe('READY');
    expect(session.hub.getProfile()?.calibration.kCal).toBe(1.0);
    expect(findButton('Save Distance Cal').disabled).toBe(false);
    expect(container.querySelector('[data-testid="distance-cal-k-preview"]')?.textContent).toBe(
      'Distance correction: 1.000',
    );

    for (let i = 0; i < 4; i += 1) {
      await act(async () => {
        findButton('+1 cm').click();
      });
    }
    expect(container.querySelector('[data-testid="distance-cal-k-preview"]')?.textContent).toBe(
      'Distance correction: 1.040',
    );

    await act(async () => {
      findButton('Save Distance Cal').click();
      await flushMicrotasks();
    });

    expect(container.querySelector('[data-testid="driver-state"]')?.textContent).toBe('READY');
    expect(session.hub.getProfile()?.calibration.kCal).toBeGreaterThan(1.03);
  });

  it('displays Blocked: drive stalled banner when drive stalls and clears it on next command', async () => {
    const adapter = new MockHubAdapter('hub-bench-stall', 'Buggy');
    const session = new VehicleSession(adapter);

    await act(async () => {
      root.render(<BenchApp session={session} />);
    });

    await act(async () => {
      findButton('Connect').click();
      await flushMicrotasks();
      adapter.emitMessage(encodeBatteryPacket(85));
      await flushMicrotasks();
    });

    expect(container.querySelector('[data-testid="drive-blocked-banner"]')).toBeNull();

    await act(async () => {
      findButton('Speed +30%').click();
      await flushMicrotasks();
    });
    expect(container.querySelector('[data-testid="driver-state"]')?.textContent).toBe('DRIVING');

    // Cruise past grace period -> banner stays absent
    let angle = 0;
    await act(async () => {
      for (let i = 0; i < 45; i += 1) {
        await vi.advanceTimersByTimeAsync(50);
        angle -= 25;
        adapter.emitMessage(encodePosPacket(0x00, angle));
      }
      await flushMicrotasks();
    });
    expect(container.querySelector('[data-testid="drive-blocked-banner"]')).toBeNull();

    // Stall -> returns to READY and shows Blocked: drive stalled banner
    await act(async () => {
      await vi.advanceTimersByTimeAsync(160);
      adapter.emitMessage(encodePosPacket(0x00, angle));
      await vi.advanceTimersByTimeAsync(200);
      adapter.emitMessage(encodePosPacket(0x00, angle));
      await vi.advanceTimersByTimeAsync(210);
      adapter.emitMessage(encodePosPacket(0x00, angle));
      await flushMicrotasks();
    });

    expect(container.querySelector('[data-testid="driver-state"]')?.textContent).toBe('READY');
    const toastStack = container.querySelector('[data-testid="toast-stack"]');
    expect(toastStack?.className).toContain('fixed');
    const banner = toastStack?.querySelector('[data-testid="drive-blocked-banner"]');
    expect(banner?.getAttribute('role')).toBe('alert');
    expect(banner?.textContent).toBe('Blocked: drive stalled');

    // Subsequent speed command clears banner
    await act(async () => {
      findButton('Speed -50%').click();
      await flushMicrotasks();
    });
    expect(container.querySelector('[data-testid="drive-blocked-banner"]')).toBeNull();
  });

  it('renders status messages as fixed overlay toasts without shifting page layout', async () => {
    const adapter = new MockHubAdapter('hub-bench-toast', 'Buggy');
    adapter.connect = () => Promise.reject(new Error('User cancelled the requestDevice() chooser.'));
    const session = new VehicleSession(adapter);

    await act(async () => {
      root.render(<BenchApp session={session} />);
    });

    const page = container.firstElementChild as HTMLElement;
    const flowSnapshot = () =>
      Array.from(page.children)
        .filter((el) => el.getAttribute('data-testid') !== 'toast-stack')
        .map((el) => el.tagName)
        .join(',');
    const before = flowSnapshot();
    expect(container.querySelector('[data-testid="steering-cal-summary"]')?.textContent).toBe(
      'Steering Cal: --',
    );
    expect(container.querySelector('[data-testid="heading-hold-status"]')?.textContent).toBe(
      'Heading Hold: --',
    );

    await act(async () => {
      findButton('Connect').click();
      await flushMicrotasks();
    });

    const toast = container.querySelector('[data-testid="status-toast"]');
    expect(toast?.getAttribute('role')).toBe('status');
    expect(toast?.textContent).toBe('Connect: User cancelled the requestDevice() chooser.');
    expect(toast?.closest('[data-testid="toast-stack"]')?.className).toContain('fixed');
    expect(flowSnapshot()).toBe(before);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(STATUS_TOAST_MS + 10);
    });
    expect(container.querySelector('[data-testid="status-toast"]')).toBeNull();
    expect(flowSnapshot()).toBe(before);
  });

  it('binds Heading Hold toggle and updates reserved live readout without shifting layout', async () => {
    const adapter = new MockHubAdapter('hub-bench-hh', 'Buggy');
    const session = new VehicleSession(adapter);

    await act(async () => {
      root.render(<BenchApp session={session} />);
    });

    const driveSection = Array.from(container.querySelectorAll('section')).find(
      (sec) => sec.querySelector('h2')?.textContent?.trim() === '5. Drive & Safety',
    )!;
    const driveSectionSnapshot = () =>
      Array.from(driveSection.querySelectorAll('*'))
        .map((el) => `${el.tagName}:${el.getAttribute('data-testid') ?? ''}`)
        .join('|');

    const toggle = container.querySelector('[data-testid="heading-hold-toggle"]') as HTMLInputElement;
    const statusSlot = container.querySelector('[data-testid="heading-hold-status"]')!;
    expect(toggle.checked).toBe(true);
    expect(statusSlot.textContent).toBe('Heading Hold: --');
    const initialSnapshot = driveSectionSnapshot();

    await act(async () => {
      findButton('Connect').click();
      await flushMicrotasks();
      adapter.emitMessage(encodeBatteryPacket(90));
      await flushMicrotasks();
    });

    // Calibrate steering via rolling homing
    await act(async () => {
      findButton('Run Steering Cal').click();
      await flushMicrotasks();
      adapter.emitMessage(encodePosPacket(0x00, -100));
      adapter.emitMessage(encodePosPacket(0x01, -36));
      await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
      await flushMicrotasks();
      await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
      await flushMicrotasks();
      adapter.emitMessage(encodePosPacket(0x00, 0));
      await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
      await flushMicrotasks();
      adapter.emitMessage(encodePosPacket(0x00, -100));
      adapter.emitMessage(encodePosPacket(0x01, 44));
      await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
      await flushMicrotasks();
      await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
      await flushMicrotasks();
      adapter.emitMessage(encodePosPacket(0x00, 0));
      await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
      await flushMicrotasks();
      adapter.emitMessage(encodePosPacket(0x01, 4));
      await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
      await flushMicrotasks();
    });

    // Drive straight -> activates IMU on DRIVING entry, locks heading, and shows ref/err/corr % without shifting layout
    await act(async () => {
      findButton('Speed +30%').click();
      await flushMicrotasks();
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
      adapter.emitMessage(encodePosPacket(0x00, -40));
      await vi.advanceTimersByTimeAsync(HEADING_HOLD_SETTLE_MS);
      adapter.emitMessage(encodePosPacket(0x00, -80));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
      await vi.advanceTimersByTimeAsync(120);
      adapter.emitMessage(encodePosPacket(0x00, -120));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 10, 0, 0));
      await flushMicrotasks();
    });

    expect(toggle.checked).toBe(true);
    expect(statusSlot.textContent).toMatch(/^Heading Hold: ref 0\.0° · err \+10\.0° · corr \+\d+%$/);
    expect(driveSectionSnapshot()).toBe(initialSnapshot);

    // Turning Heading Hold OFF via toggle disables hold and restores '--' readout cleanly
    await act(async () => {
      toggle.click();
      await flushMicrotasks();
    });
    expect(toggle.checked).toBe(false);
    expect(session.drive.isHeadingHoldEnabled()).toBe(false);
    expect(statusSlot.textContent).toBe('Heading Hold: --');
    expect(driveSectionSnapshot()).toBe(initialSnapshot);
  });

  it('renders dismissible distance-cal-warning-toast without shifting layout when IMU is missing', async () => {
    const adapter = new MockHubAdapter('hub-bench-noimu-warn', 'Buggy');
    const session = new VehicleSession(adapter);

    await act(async () => {
      root.render(<BenchApp session={session} />);
    });

    await act(async () => {
      findButton('Connect').click();
      await flushMicrotasks();
      adapter.emitMessage(encodeBatteryPacket(90));
      await flushMicrotasks();
    });

    // Complete rolling steering calibration -> center 0
    await act(async () => {
      findButton('Run Steering Cal').click();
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

    const steerSummary = container.querySelector('[data-testid="steering-cal-summary"]') as HTMLElement;
    const summaryRectBefore = steerSummary.getBoundingClientRect();
    const layoutSnapshot = `${summaryRectBefore.top}:${summaryRectBefore.left}:${summaryRectBefore.height}`;

    // Start 1m distance cal with no IMU -> 500 ms wait triggers fallback warning toast inside toast-stack
    await act(async () => {
      findButton('Start 1m Distance Cal').click();
      await flushMicrotasks();
      await vi.advanceTimersByTimeAsync(DISTANCE_CAL_IMU_WAIT_MS);
      await flushMicrotasks();
    });

    const toastStack = container.querySelector('[data-testid="toast-stack"]');
    const warningToast = toastStack?.querySelector('[data-testid="distance-cal-warning-toast"]');
    expect(warningToast).toBeTruthy();
    expect(warningToast?.getAttribute('role')).toBe('alert');
    expect(warningToast?.textContent).toMatch(/unavailable/i);

    const summaryRectDuring = steerSummary.getBoundingClientRect();
    expect(`${summaryRectDuring.top}:${summaryRectDuring.left}:${summaryRectDuring.height}`).toBe(
      layoutSnapshot,
    );

    // Dismiss clears toast without waiting for save
    const dismissBtn = warningToast?.querySelector('button') as HTMLButtonElement;
    expect(dismissBtn?.textContent).toBe('Dismiss');
    await act(async () => {
      dismissBtn.click();
      await flushMicrotasks();
    });
    expect(container.querySelector('[data-testid="distance-cal-warning-toast"]')).toBeNull();
    expect(session.calibration.getWarning()).toBeNull();
  });

  it('shows curved percentage, pack voltage, and raw hub battery together in the header', async () => {
    const adapter = new MockHubAdapter('hub-bench-bat', 'Buggy');
    const session = new VehicleSession(adapter);

    await act(async () => {
      root.render(<BenchApp session={session} />);
    });
    expect(container.textContent).toContain('Battery: -- (-- · hub --)');

    await act(async () => {
      findButton('Connect').click();
      await flushMicrotasks();
      adapter.emitMessage(encodeBatteryPacket(100));
      await flushMicrotasks();
    });
    expect(container.textContent).toContain('Battery: 100% (-- · hub 100%)');

    // raw 3094 -> 7630 mV idle pack voltage -> alkaline 50%
    await act(async () => {
      adapter.emitMessage(new Uint8Array([0x06, 0x00, 0x45, HUB_VOLTAGE_PORT, 3094 & 0xff, 3094 >> 8]));
      await flushMicrotasks();
    });
    expect(container.textContent).toContain('Battery: 50% (7.63V · hub 100%)');
  });

  it('previews battery chemistry curves before connect and persists the selection once connected', async () => {
    const adapter = new MockHubAdapter('hub-bench-chem', 'Buggy');
    const session = new VehicleSession(adapter);

    await act(async () => {
      root.render(<BenchApp session={session} />);
    });

    const svg = () => container.querySelector('[data-testid="battery-curve-svg"]');
    const curve = (type: string) => container.querySelector(`[data-testid="battery-curve-${type}"]`);
    expect(svg()).not.toBeNull();
    expect(container.querySelector('[data-testid="battery-curve-cutoff"]')).not.toBeNull();
    expect(curve('alkaline')?.getAttribute('data-selected')).toBe('true');
    expect(curve('nimh')?.getAttribute('data-selected')).toBe('false');
    expect(container.querySelector('[data-testid="battery-curve-marker"]')).toBeNull();
    expect(findButton('Alkaline (6×AA)').getAttribute('aria-pressed')).toBe('true');

    // Local preview only while disconnected
    await act(async () => {
      findButton('NiMH (6×AA)').click();
      await flushMicrotasks();
    });
    expect(curve('nimh')?.getAttribute('data-selected')).toBe('true');
    expect(curve('alkaline')?.getAttribute('data-selected')).toBe('false');
    expect(findButton('NiMH (6×AA)').getAttribute('aria-pressed')).toBe('true');
    expect(session.hub.listRemembered()).toEqual([]);

    await act(async () => {
      findButton('Connect').click();
      await flushMicrotasks();
      adapter.emitMessage(encodeBatteryPacket(100));
      adapter.emitMessage(new Uint8Array([0x06, 0x00, 0x45, HUB_VOLTAGE_PORT, 3094 & 0xff, 3094 >> 8]));
      await flushMicrotasks();
    });
    // Connected: selector follows the stored profile chemistry and shows the live marker
    expect(session.hub.getProfile()?.batteryType).toBe('alkaline');
    expect(curve('alkaline')?.getAttribute('data-selected')).toBe('true');
    expect(container.querySelector('[data-testid="battery-curve-marker"]')).not.toBeNull();
    expect(container.textContent).toContain('Battery: 50% (7.63V · hub 100%)');

    await act(async () => {
      findButton('NiMH (6×AA)').click();
      await flushMicrotasks();
    });
    expect(session.hub.getProfile()?.batteryType).toBe('nimh');
    expect(session.hub.listRemembered()[0]?.batteryType).toBe('nimh');
    expect(curve('nimh')?.getAttribute('data-selected')).toBe('true');
    expect(container.textContent).toContain('Battery: 53% (7.63V · hub 100%)');
  });

  it('keeps E-STOP disabled before a hub connects and enables it once connected', async () => {
    const adapter = new MockHubAdapter('hub-bench-estop', 'Buggy');
    const session = new VehicleSession(adapter);

    await act(async () => {
      root.render(<BenchApp session={session} />);
    });
    expect(container.querySelector('[data-testid="driver-state"]')?.textContent).toBe('DISCONNECTED');
    expect(findButton('E-STOP').disabled).toBe(true);

    await act(async () => {
      findButton('Connect').click();
      await flushMicrotasks();
      adapter.emitMessage(encodeBatteryPacket(90));
      await flushMicrotasks();
    });
    expect(findButton('E-STOP').disabled).toBe(false);
  });

  it('gates U-Turn Left / U-Turn Right on readiness inside Drive & Safety and shows the outcome summary', async () => {
    const adapter = new MockHubAdapter('hub-bench-uturn', 'Buggy');
    const logger = new DebugLogger({ enabled: true });
    const session = new VehicleSession(adapter, logger);

    await act(async () => {
      root.render(<BenchApp session={session} />);
    });

    const driveSection = Array.from(container.querySelectorAll('section')).find(
      (sec) => sec.querySelector('h2')?.textContent?.trim() === '5. Drive & Safety',
    );
    const sectionButtons = Array.from(driveSection?.querySelectorAll('button') ?? []).map((b) =>
      b.textContent?.trim(),
    );
    expect(sectionButtons).toContain('U-Turn Left');
    expect(sectionButtons).toContain('U-Turn Right');
    expect(findButton('U-Turn Left').disabled).toBe(true);
    expect(container.querySelector('[data-testid="uturn-status"]')?.textContent).toBe('U-Turn: --');

    await act(async () => {
      findButton('Connect').click();
      await flushMicrotasks();
      adapter.emitMessage(encodeBatteryPacket(85));
      await flushMicrotasks();
    });
    // Steering not calibrated yet
    expect(findButton('U-Turn Left').disabled).toBe(true);

    await act(async () => {
      findButton('Run Steering Cal').click();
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
    expect(findButton('U-Turn Left').disabled).toBe(false);
    expect(findButton('U-Turn Right').disabled).toBe(false);

    await act(async () => {
      findButton('U-Turn Left').click();
      await flushMicrotasks();
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
      await flushMicrotasks();
    });
    expect(container.querySelector('[data-testid="driver-state"]')?.textContent).toBe('DRIVING');
    expect(findButton('U-Turn Left').disabled).toBe(true);
    expect(container.querySelector('[data-testid="uturn-status"]')?.textContent).toBe('U-Turn: running left…');
    expect(logger.getEntries().some((e) => e.dir === 'cmd' && e.tag === 'drive.runUTurn' && e.detail === 'left')).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(UTURN_STEER_SETTLE_MS);
      let raw = 0;
      let angle = 0;
      for (let i = 0; i < 120; i += 1) {
        raw = Math.min(175, raw + 3);
        angle -= 4;
        adapter.emitMessage(encodePosPacket(0x00, angle));
        adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, raw, 0, 0));
        await vi.advanceTimersByTimeAsync(25);
      }
      await flushMicrotasks();
    });

    expect(container.querySelector('[data-testid="driver-state"]')?.textContent).toBe('READY');
    expect(findButton('U-Turn Right').disabled).toBe(false);
    expect(container.querySelector('[data-testid="uturn-status"]')?.textContent).toMatch(
      /^U-Turn left: completed \(target_reached\) · 1 leg · 17\d\.\d° · \d+(\.\d)? s$/,
    );
  });

  it('opens on Hardware Bench by default and switches cleanly to Motion Lab and back', async () => {
    const adapter = new MockHubAdapter('hub-switch', 'Buggy');
    const session = new VehicleSession(adapter);

    await act(async () => {
      root.render(<BenchApp session={session} />);
    });

    const benchTab = container.querySelector('[data-testid="workspace-tab-bench"]') as HTMLButtonElement;
    const motionTab = container.querySelector('[data-testid="workspace-tab-motion"]') as HTMLButtonElement;

    expect(benchTab).not.toBeNull();
    expect(motionTab).not.toBeNull();
    expect(benchTab.getAttribute('aria-pressed')).toBe('true');
    expect(motionTab.getAttribute('aria-pressed')).toBe('false');
    expect(container.querySelector('[data-testid="motion-lab"]')).toBeNull();

    await act(async () => {
      motionTab.click();
    });

    expect(benchTab.getAttribute('aria-pressed')).toBe('false');
    expect(motionTab.getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelector('[data-testid="motion-lab"]')).not.toBeNull();

    await act(async () => {
      benchTab.click();
    });

    expect(benchTab.getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelector('[data-testid="motion-lab"]')).toBeNull();
    expect(findButton('Connect')).not.toBeNull();
  });
});
