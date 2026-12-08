import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { STALL_HOLD_MS } from '../core/constants.ts';
import type { HubLedColor } from '../core/contracts.ts';
import { DebugLogger } from '../core/debug-logger.ts';
import { MockHubAdapter } from '../__testing__/mock-hub-adapter.ts';
import { VehicleSession } from './vehicle-session.ts';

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

async function connectSession(session: VehicleSession, adapter: MockHubAdapter, pct = 85) {
  const p = session.hub.connect();
  await flushMicrotasks();
  adapter.emitMessage(encodeBatteryPacket(pct));
  await p;
}

describe('VehicleSession Facade (src/session/vehicle-session.ts)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(10000);
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('exposes accurate state capabilities, manages LED & hub params, and keeps debugLog off by default', async () => {
    const adapter = new MockHubAdapter('hub-sess-1', 'Buggy');
    const session = new VehicleSession(adapter);

    expect(session.debugLog.isEnabled()).toBe(false);
    expect(session.getState()).toBe('DISCONNECTED');
    expect(session.getCapabilities()).toMatchObject({
      canConnect: true,
      canDisconnect: false,
      canSetLed: false,
      canCalibrate: false,
      canDrive: false,
      canSteer: false,
      canResume: false,
    });

    await expect(session.hub.setLed('cyan')).rejects.toThrow(/DISCONNECTED/);

    await connectSession(session, adapter, 85);
    expect(session.debugLog.getEntries()).toEqual([]); // still off
    expect(session.getCapabilities()).toMatchObject({
      canConnect: false,
      canDisconnect: true,
      canSetLed: true,
      canCalibrate: true,
      canDrive: true,
      canSteer: false,
    });

    await session.hub.setLed('cyan');
    expect(session.hub.getProfile()?.ledColor).toBe('cyan');
    expect(Array.from(adapter.sentPackets[adapter.sentPackets.length - 1])).toEqual([
      0x08, 0x00, 0x81, 0x32, 0x11, 0x51, 0x00, 0x05,
    ]);
    const sentCountBeforeReject = adapter.sentPackets.length;
    await expect(session.hub.setLed('magenta' as HubLedColor)).rejects.toThrow(/must be one of/i);
    await expect(session.hub.setLed(5 as unknown as HubLedColor)).rejects.toThrow(/must be one of/i);
    expect(adapter.sentPackets.length).toBe(sentCountBeforeReject);

    await session.hub.updateParameters('hub-sess-1', { name: 'Crawler' });
    expect(session.hub.getProfile()?.name).toBe('Crawler');
    expect(session.hub.listRemembered().length).toBe(1);

    // Steering calibration flips canSteer to true
    adapter.clearSentPackets();
    const calPromise = session.calibration.runSteering();
    await flushMicrotasks();
    expect(session.getCapabilities().canDrive).toBe(false);
    adapter.emitMessage(encodePosPacket(0x01, -90));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x01, 90));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await calPromise;

    expect(session.getCapabilities().canSteer).toBe(true);
    await session.calibration.reset();
    expect(session.getCapabilities().canSteer).toBe(false);
  });

  it('captures TX/RX/cmd/state/err entries when DebugLogger is enabled and exports JSON trace', async () => {
    const adapter = new MockHubAdapter('hub-log-1', 'Buggy');
    const logger = new DebugLogger({ enabled: false });
    const session = new VehicleSession(adapter, logger);

    session.debugLog.setEnabled(true);
    await connectSession(session, adapter, 85);
    await session.drive.setSpeed(1.0);
    await session.drive.emergencyStop();

    const entries = session.debugLog.getEntries();
    expect(entries.some((e) => e.dir === 'cmd' && e.tag === 'drive.setSpeed')).toBe(true);
    expect(entries.some((e) => e.dir === 'tx')).toBe(true);
    expect(entries.some((e) => e.dir === 'rx')).toBe(true);
    expect(entries.some((e) => e.dir === 'state' && e.detail === 'READY -> DRIVING')).toBe(true);
    expect(entries.some((e) => e.dir === 'tx' && e.tag === 'tx:emergency')).toBe(true);

    // Disallowed call records err
    await expect(session.drive.setSpeed(0.5)).rejects.toThrow(/EMERGENCY_STOP/);
    expect(session.debugLog.getEntries().some((e) => e.dir === 'err')).toBe(true);

    const traceJson = session.debugLog.exportTraceJson({ note: 'bench-trace' });
    const parsed = JSON.parse(traceJson) as { version: number; meta?: { note?: string }; entries: unknown[] };
    expect(parsed.version).toBe(1);
    expect(parsed.meta?.note).toBe('bench-trace');
    expect(parsed.entries.length).toBeGreaterThan(5);

    session.debugLog.clear();
    expect(session.debugLog.getEntries()).toEqual([]);
  });

  it('notifies subscribers and logs drive:stall on session.drive.isBlocked(), clearing on setSpeed, brake, E-STOP, and disconnect', async () => {
    const adapter = new MockHubAdapter('hub-sess-stall', 'Buggy');
    const session = new VehicleSession(adapter);
    session.debugLog.setEnabled(true);
    await connectSession(session, adapter, 85);

    const listener = vi.fn();
    const unsub = session.subscribe(listener);

    expect(session.drive.isBlocked()).toBe(false);

    let angle = 0;
    const triggerStall = async () => {
      await session.drive.setSpeed(0.25);
      for (let i = 0; i < 45; i += 1) {
        await vi.advanceTimersByTimeAsync(50);
        angle -= 30;
        adapter.emitMessage(encodePosPacket(0x00, angle));
      }
      await vi.advanceTimersByTimeAsync(160);
      adapter.emitMessage(encodePosPacket(0x00, angle));
      await vi.advanceTimersByTimeAsync(200);
      adapter.emitMessage(encodePosPacket(0x00, angle));
      await vi.advanceTimersByTimeAsync(210);
      adapter.emitMessage(encodePosPacket(0x00, angle));
    };

    listener.mockClear();
    await triggerStall();
    expect(session.getState()).toBe('READY');
    expect(session.drive.isBlocked()).toBe(true);
    expect(listener).toHaveBeenCalled();
    expect(
      session.debugLog.getEntries().some((e) => e.dir === 'state' && e.tag === 'drive:stall'),
    ).toBe(true);

    // Cleared on accepted setSpeed
    await session.drive.setSpeed(0.2);
    expect(session.drive.isBlocked()).toBe(false);
    await session.drive.setSpeed(0);

    // Cleared on accepted brake
    await triggerStall();
    expect(session.drive.isBlocked()).toBe(true);
    await session.drive.brake(undefined, 0);
    expect(session.drive.isBlocked()).toBe(false);

    // Cleared on E-STOP
    await triggerStall();
    expect(session.drive.isBlocked()).toBe(true);
    await session.drive.emergencyStop();
    expect(session.drive.isBlocked()).toBe(false);
    await session.drive.resetEmergencyStop();

    // Cleared on disconnect
    await triggerStall();
    expect(session.drive.isBlocked()).toBe(true);
    await session.hub.disconnect();
    expect(session.drive.isBlocked()).toBe(false);

    unsub();
  });
});
