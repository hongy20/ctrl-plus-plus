// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { HUB_VOLTAGE_PORT, STALL_HOLD_MS } from '../core/constants.ts';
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
    const checkbox = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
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

    // LED update
    await act(async () => {
      findButton('Cyan').click();
      await flushMicrotasks();
    });
    expect(session.hub.getProfile()?.ledColor).toBe('cyan');
    expect(findButton('Cyan').className).toContain('bg-sky-700');

    // Steering calibration
    await act(async () => {
      findButton('Run Steering Cal').click();
      await flushMicrotasks();
      adapter.emitMessage(encodePosPacket(0x01, -90));
      await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
      await flushMicrotasks();
      adapter.emitMessage(encodePosPacket(0x01, 90));
      await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
      await flushMicrotasks();
    });
    expect(session.drive.isSteeringReady()).toBe(true);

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

    const checkbox = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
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

  it('latches EMERGENCY_STOP on tab switch (hidden) while keeping BLE connected until Resume', async () => {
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

      await act(async () => {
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
    const driveSection = Array.from(container.querySelectorAll('section')).find(
      (sec) => sec.querySelector('h2')?.textContent?.trim() === '4. Drive & Safety',
    );
    expect(driveSection).toBeDefined();
    expect(
      driveSection?.querySelector('[data-testid="drive-blocked-banner"]')?.textContent,
    ).toBe('Blocked: drive stalled');

    // Subsequent speed command clears banner
    await act(async () => {
      findButton('Speed -50%').click();
      await flushMicrotasks();
    });
    expect(container.querySelector('[data-testid="drive-blocked-banner"]')).toBeNull();
  });
});
