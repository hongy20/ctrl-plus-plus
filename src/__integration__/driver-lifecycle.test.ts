import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  BRAKE_TICK_HZ,
  STALL_HOLD_MS,
  WATCHDOG_TIMEOUT_MS,
} from '../core/constants.ts';
import {
  getOrCreateHubProfile,
  listRememberedHubs,
} from '../core/storage.ts';
import { computeSpeedCalTargetDeg } from '../driver/telemetry.ts';
import { decodeLwpMessage } from '../lwp/codec.ts';
import { VehicleSession } from '../session/vehicle-session.ts';
import { MockHubAdapter } from '../__testing__/mock-hub-adapter.ts';
import { replayRxTrace } from '../__testing__/trace-replay.ts';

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

async function connectWithBattery(session: VehicleSession, adapter: MockHubAdapter, pct = 90) {
  const connectPromise = session.hub.connect();
  await flushMicrotasks();
  expect(adapter.sentPackets.length).toBeGreaterThanOrEqual(18);
  adapter.emitMessage(encodeBatteryPacket(pct));
  await connectPromise;
}

describe('End-to-End Session & Driver Lifecycle Integration (src/__integration__/driver-lifecycle.test.ts)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(20000);
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('executes full session lifecycle: connect, personalize, calibrate, drive/brake, speed cal, and reconnect', async () => {
    const adapter = new MockHubAdapter('hub-e2e-1', 'Technic Hub');
    const session = new VehicleSession(adapter);

    await connectWithBattery(session, adapter, 90);
    expect(session.getState()).toBe('READY');
    expect(session.drive.isSteeringReady()).toBe(false);

    // Update nickname & LED across storage and hardware
    await session.hub.updateParameters('hub-e2e-1', { name: 'Desert Fox' });
    await session.hub.setLed(4);
    expect(session.hub.getProfile()?.name).toBe('Desert Fox');
    expect(session.hub.getProfile()?.ledColor).toBe(4);
    expect(Array.from(adapter.sentPackets[adapter.sentPackets.length - 1])).toEqual([
      0x08, 0x00, 0x81, 0x32, 0x11, 0x51, 0x00, 0x04,
    ]);

    // Steering calibration
    adapter.clearSentPackets();
    const startSpeedPackets = () =>
      adapter.sentPackets.filter((p) => p[2] === 0x81 && p[5] === 0x07);
    const steerCal = session.calibration.runSteering();
    await flushMicrotasks();
    expect(startSpeedPackets().length).toBe(1);

    adapter.emitMessage(encodePosPacket(0x01, -100));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flushMicrotasks();
    expect(startSpeedPackets().length).toBe(2);

    adapter.emitMessage(encodePosPacket(0x01, 100));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await steerCal;

    expect(session.drive.isSteeringReady()).toBe(true);
    expect(session.hub.getProfile()?.calibration.centerPos).toBe(0);

    // Drive & steer, then partial brake, then full brake
    await session.drive.setSpeed(1.0);
    await session.drive.setSteering(0.5);
    expect(session.getState()).toBe('DRIVING');

    adapter.emitMessage(encodePosPacket(0x00, 0));
    vi.advanceTimersByTime(100);
    adapter.emitMessage(encodePosPacket(0x00, -360));
    expect(session.drive.getCurrentSpeedMps()).toBeGreaterThan(0.2);

    const partialBrake = session.drive.brake(1.0, 0.2);
    await vi.advanceTimersByTimeAsync((1000 / BRAKE_TICK_HZ) * 10);
    expect(await partialBrake).toEqual({ completed: true });
    expect(session.getState()).toBe('DRIVING');

    const fullBrake = session.drive.brake(1.0, 0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await fullBrake).toEqual({ completed: true });
    expect(session.getState()).toBe('READY');

    // 2-step 1m speed calibration
    const targetDeg = computeSpeedCalTargetDeg(71.6, 28 / 12);
    const speedRun = session.calibration.startSpeed();
    await flushMicrotasks();
    const startAngle = session.drive.getDriveTelemetry()?.angleDeg ?? 0;
    adapter.emitMessage(encodePosPacket(0x00, startAngle - targetDeg));
    await speedRun;
    expect(session.calibration.isSpeedRunCompleted()).toBe(true);
    const updated = await session.calibration.saveSpeed(1.08);
    expect(updated.calibration.kCal).toBeGreaterThan(1.05);
    expect(session.getState()).toBe('READY');

    // Moving disconnect holds GATT open until stopped or WATCHDOG_TIMEOUT_MS
    await session.drive.setSpeed(1.0);
    adapter.emitMessage(encodePosPacket(0x00, startAngle - targetDeg));
    vi.advanceTimersByTime(100);
    adapter.emitMessage(encodePosPacket(0x00, startAngle - targetDeg - 500));
    const disconnectPromise = session.hub.disconnect();
    await vi.advanceTimersByTimeAsync(WATCHDOG_TIMEOUT_MS);
    await disconnectPromise;
    expect(session.getState()).toBe('DISCONNECTED');

    // Reconnect preserves persisted name & kCal, while requiring fresh session steering calibration
    await connectWithBattery(session, adapter, 88);
    expect(session.hub.getProfile()?.name).toBe('Desert Fox');
    expect(session.hub.getProfile()?.calibration.kCal).toBeGreaterThan(1.05);
    expect(session.drive.isSteeringReady()).toBe(false);
    await expect(session.drive.setSteering(0.2)).rejects.toThrow(/not calibrated/i);
  });

  it('handles safety and fault lifecycle: low-battery cutoff, watchdog E-STOP, and unexpected disconnect recovery', async () => {
    const adapter = new MockHubAdapter('hub-e2e-safe', 'Buggy');
    const session = new VehicleSession(adapter);
    await connectWithBattery(session, adapter, 80);

    await session.drive.setSpeed(0.9);
    expect(session.getState()).toBe('DRIVING');

    // Low-battery notification drops below 10% mid-drive
    adapter.emitMessage(encodeBatteryPacket(8));
    await flushMicrotasks();
    expect(session.getState()).toBe('EMERGENCY_STOP');
    expect(session.drive.isLowBatteryCutoff()).toBe(true);
    await expect(session.drive.resetEmergencyStop()).rejects.toThrow(/battery/i);

    // Battery recovers >= 10% -> resume succeeds
    adapter.emitMessage(encodeBatteryPacket(15));
    await session.drive.resetEmergencyStop();
    expect(session.getState()).toBe('READY');

    // Watchdog silence triggers E-STOP
    await session.drive.setSpeed(0.8);
    await vi.advanceTimersByTimeAsync(WATCHDOG_TIMEOUT_MS + 50);
    expect(session.getState()).toBe('EMERGENCY_STOP');
    const lastEmergency = adapter.sentCalls.filter((c) => c.options?.priority === 'emergency');
    expect(lastEmergency.length).toBeGreaterThanOrEqual(2);
    expect(decodeLwpMessage(lastEmergency[0].packet).messageType).toBe(0x81);

    await session.drive.resetEmergencyStop();
    await session.drive.setSpeed(0.8);
    expect(session.getState()).toBe('DRIVING');

    // Unexpected BLE link loss sets flag and allows direct reconnect
    adapter.simulateUnexpectedDisconnect();
    expect(session.getState()).toBe('DISCONNECTED');
    expect(session.hub.hasUnexpectedDisconnect()).toBe(true);

    await connectWithBattery(session, adapter, 75);
    expect(session.getState()).toBe('READY');
    expect(session.hub.hasUnexpectedDisconnect()).toBe(false);
  });

  it('invalidates steering readiness and stale speed calibration across reset and forget', async () => {
    const adapter = new MockHubAdapter('hub-e2e-reset', 'Buggy');
    const session = new VehicleSession(adapter);
    await connectWithBattery(session, adapter, 85);

    const startSpeedPackets = () =>
      adapter.sentPackets.filter((p) => p[2] === 0x81 && p[5] === 0x07);
    adapter.clearSentPackets();
    const cal = session.calibration.runSteering();
    await flushMicrotasks();
    expect(startSpeedPackets().length).toBe(1);
    adapter.emitMessage(encodePosPacket(0x01, -90));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flushMicrotasks();
    expect(startSpeedPackets().length).toBe(2);
    adapter.emitMessage(encodePosPacket(0x01, 90));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await cal;
    expect(session.drive.isSteeringReady()).toBe(true);

    await session.calibration.reset();
    expect(session.drive.isSteeringReady()).toBe(false);
    await expect(session.drive.setSteering(0.1)).rejects.toThrow(/not calibrated/i);

    const targetDeg = computeSpeedCalTargetDeg(71.6, 28 / 12);
    const speedRun = session.calibration.startSpeed();
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x00, -targetDeg));
    await speedRun;

    await session.hub.forget('hub-e2e-reset');
    expect(listRememberedHubs().some((h) => h.hubId === 'hub-e2e-reset')).toBe(false);
    await getOrCreateHubProfile('hub-e2e-reset', 'Recreated');
    await expect(session.calibration.saveSpeed(1.0)).rejects.toThrow(/epoch/i);
    await session.calibration.cancelSpeed();
    expect(session.getState()).toBe('READY');
  });

  it('records a live session trace and replays rx frames deterministically into a fresh session', async () => {
    const adapter1 = new MockHubAdapter('hub-trace', 'Buggy');
    const session1 = new VehicleSession(adapter1);
    session1.debugLog.setEnabled(true);

    await connectWithBattery(session1, adapter1, 82);
    await session1.drive.setSpeed(0.8);
    adapter1.emitMessage(encodePosPacket(0x00, 0));
    await vi.advanceTimersByTimeAsync(100);
    adapter1.emitMessage(encodePosPacket(0x00, -180));
    // Sudden battery drop mid-drive captured in trace
    adapter1.emitMessage(encodeBatteryPacket(7));
    await flushMicrotasks();
    expect(session1.getState()).toBe('EMERGENCY_STOP');

    const exportedTrace = session1.debugLog.exportTrace({ scenario: 'low-battery-replay' });

    // Replay the exact recorded RX trace into a brand new session
    const adapter2 = new MockHubAdapter('hub-trace-replay', 'Buggy');
    const session2 = new VehicleSession(adapter2);
    const connect2 = session2.hub.connect();
    await flushMicrotasks();
    adapter2.emitMessage(encodeBatteryPacket(82));
    await connect2;
    await session2.drive.setSpeed(0.8);

    const replayed = await replayRxTrace(exportedTrace, adapter2, async (ms) => {
      await vi.advanceTimersByTimeAsync(ms);
    });
    await flushMicrotasks();

    expect(replayed).toBeGreaterThanOrEqual(4);
    expect(session2.getState()).toBe('EMERGENCY_STOP');
    expect(session2.drive.isLowBatteryCutoff()).toBe(true);
  });
});
