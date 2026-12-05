// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { HUB_VOLTAGE_PORT, STALL_HOLD_MS } from '../core/constants.ts';
import { MockHubAdapter } from '../__testing__/mock-hub-adapter.ts';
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

    // Enable Debug Logging
    const checkbox = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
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
      findButton('LED 5').click();
      await flushMicrotasks();
    });
    expect(session.hub.getProfile()?.ledColor).toBe(5);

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
});
