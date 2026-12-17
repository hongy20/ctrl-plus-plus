// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  HEADING_HOLD_SETTLE_MS,
  HUB_IMU_ORIENTATION_PORT,
  HUB_VOLTAGE_PORT,
  STALL_HOLD_MS,
  STATUS_TOAST_MS,
  STEER_CAL_SETTLE_MS,
} from '../core/constants.ts';
import { computeSpeedCalTargetDeg } from '../driver/telemetry.ts';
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
    expect(headings).toEqual(['1. Hub', '2. Hub LED', '3. Calibration', '4. Drive & Safety']);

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
    expect(container.textContent).toContain('Battery: 85% (8.38V)');
    expect(container.textContent).toContain('Heading: --');
    expect(container.textContent).not.toContain('Cancel Speed Cal');
    expect(findButton('Start 1m Speed Cal').disabled).toBe(true);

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
    expect(findButton('Start 1m Speed Cal').disabled).toBe(false);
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

  it('displays live IMU heading while active, runs rolling steering cal, adjusts 1m speed via SpeedCalRuler, and saves kCal', async () => {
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
    expect(findButton('Start 1m Speed Cal').disabled).toBe(true);
    expect(findButton('Save Speed Cal').disabled).toBe(true);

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
    expect(findButton('Start 1m Speed Cal').disabled).toBe(false);

    // Start 1m speed calibration -> subscribes IMU, renders live heading, completes drive, then clears Heading to '--'
    const speedTargetDeg = computeSpeedCalTargetDeg(75.1, 28 / 36);
    await act(async () => {
      findButton('Start 1m Speed Cal').click();
      await flushMicrotasks();
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
      await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
      await flushMicrotasks();
    });
    expect(container.textContent).toContain('Heading: 0.0°');

    await act(async () => {
      adapter.emitMessage(encodePosPacket(0x00, -speedTargetDeg));
      await flushMicrotasks();
      await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
      await flushMicrotasks();
    });
    expect(container.textContent).toContain('Heading: --');

    expect(container.querySelector('[data-testid="driver-state"]')?.textContent).toBe('CALIBRATING');
    expect(findButton('Save Speed Cal').disabled).toBe(false);
    expect(container.querySelector('[data-testid="speed-cal-kcal-preview"]')?.textContent).toBe(
      'kCal: 1.000',
    );

    for (let i = 0; i < 4; i += 1) {
      await act(async () => {
        findButton('+1 cm').click();
      });
    }
    expect(container.querySelector('[data-testid="speed-cal-kcal-preview"]')?.textContent).toBe(
      'kCal: 1.040',
    );

    await act(async () => {
      findButton('Save Speed Cal').click();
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
      (sec) => sec.querySelector('h2')?.textContent?.trim() === '4. Drive & Safety',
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
});
