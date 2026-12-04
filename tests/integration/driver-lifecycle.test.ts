import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  BRAKE_TICK_HZ,
  STALL_HOLD_MS,
  WATCHDOG_TIMEOUT_MS,
} from '../../src/core/constants.ts';
import {
  forgetHub,
  getOrCreateHubProfile,
  listRememberedHubs,
  resetHubCalibration,
  updateHubParameters,
} from '../../src/core/storage.ts';
import { computeSpeedCalTargetDeg } from '../../src/driver/telemetry.ts';
import { VehicleDriver } from '../../src/driver/vehicle-driver.ts';
import { decodeLwpMessage } from '../../src/lwp/codec.ts';
import { MockHubAdapter } from '../mock-hub-adapter.ts';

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

async function connectWithBattery(driver: VehicleDriver, adapter: MockHubAdapter, pct = 90) {
  const connectPromise = driver.connect();
  await flushMicrotasks();
  expect(adapter.sentPackets.length).toBeGreaterThanOrEqual(18);
  adapter.emitMessage(encodeBatteryPacket(pct));
  await connectPromise;
}

describe('End-to-End Driver Lifecycle Integration (tests/integration/driver-lifecycle.test.ts)', () => {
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
    const driver = new VehicleDriver(adapter);

    await connectWithBattery(driver, adapter, 90);
    expect(driver.getState()).toBe('READY');
    expect(driver.isSteeringReady()).toBe(false);

    // Update nickname & LED across storage and hardware
    await updateHubParameters('hub-e2e-1', { name: 'Desert Fox', ledColor: 4 });
    await driver.refreshHubProfile();
    await driver.setHubLed(4);
    expect(driver.getHubProfile()?.name).toBe('Desert Fox');
    expect(Array.from(adapter.sentPackets[adapter.sentPackets.length - 1])).toEqual([
      0x08, 0x00, 0x81, 0x32, 0x11, 0x51, 0x00, 0x04,
    ]);

    // Steering calibration
    adapter.clearSentPackets();
    const startSpeedPackets = () =>
      adapter.sentPackets.filter((p) => p[2] === 0x81 && p[5] === 0x07);
    const steerCal = driver.runSteeringCalibration();
    await flushMicrotasks();
    expect(startSpeedPackets().length).toBe(1);

    adapter.emitMessage(encodePosPacket(0x01, -100));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flushMicrotasks();
    expect(startSpeedPackets().length).toBe(2);

    adapter.emitMessage(encodePosPacket(0x01, 100));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await steerCal;

    expect(driver.isSteeringReady()).toBe(true);
    expect(driver.getHubProfile()?.calibration.centerPos).toBe(0);

    // Drive & steer, then partial brake, then full brake
    await driver.setSpeed(1.0);
    await driver.setSteering(0.5);
    expect(driver.getState()).toBe('DRIVING');

    // Simulate moving telemetry
    adapter.emitMessage(encodePosPacket(0x00, 0));
    vi.advanceTimersByTime(100);
    adapter.emitMessage(encodePosPacket(0x00, -360));
    expect(driver.getCurrentSpeedMps()).toBeGreaterThan(0.2);

    const partialBrake = driver.brake(1.0, 0.2);
    await vi.advanceTimersByTimeAsync((1000 / BRAKE_TICK_HZ) * 10);
    expect(await partialBrake).toEqual({ completed: true });
    expect(driver.getState()).toBe('DRIVING');

    const fullBrake = driver.brake(1.0, 0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await fullBrake).toEqual({ completed: true });
    expect(driver.getState()).toBe('READY');

    // 2-step 1m speed calibration
    const targetDeg = computeSpeedCalTargetDeg(71.6, 28 / 12);
    const speedRun = driver.startSpeedCalibration();
    await flushMicrotasks();
    const startAngle = driver.getDriveTelemetry()?.angleDeg ?? 0;
    adapter.emitMessage(encodePosPacket(0x00, startAngle - targetDeg));
    await speedRun;
    const updated = await driver.saveSpeedCalibration(1.08);
    expect(updated.calibration.kCal).toBeGreaterThan(1.05);
    expect(driver.getState()).toBe('READY');

    // Moving disconnect holds GATT open until stopped or WATCHDOG_TIMEOUT_MS
    await driver.setSpeed(1.0);
    adapter.emitMessage(encodePosPacket(0x00, startAngle - targetDeg));
    vi.advanceTimersByTime(100);
    adapter.emitMessage(encodePosPacket(0x00, startAngle - targetDeg - 500));
    const disconnectPromise = driver.disconnect();
    await vi.advanceTimersByTimeAsync(WATCHDOG_TIMEOUT_MS);
    await disconnectPromise;
    expect(driver.getState()).toBe('DISCONNECTED');

    // Reconnect preserves persisted name & kCal, while requiring fresh session steering calibration
    await connectWithBattery(driver, adapter, 88);
    expect(driver.getHubProfile()?.name).toBe('Desert Fox');
    expect(driver.getHubProfile()?.calibration.kCal).toBeGreaterThan(1.05);
    expect(driver.isSteeringReady()).toBe(false);
    await expect(driver.setSteering(0.2)).rejects.toThrow(/not calibrated/i);
  });

  it('handles safety and fault lifecycle: low-battery cutoff, watchdog E-STOP, and unexpected disconnect recovery', async () => {
    const adapter = new MockHubAdapter('hub-e2e-safe', 'Buggy');
    const driver = new VehicleDriver(adapter);
    await connectWithBattery(driver, adapter, 80);

    await driver.setSpeed(0.9);
    expect(driver.getState()).toBe('DRIVING');

    // Low-battery notification drops below 10% mid-drive
    adapter.emitMessage(encodeBatteryPacket(8));
    await flushMicrotasks();
    expect(driver.getState()).toBe('EMERGENCY_STOP');
    expect(driver.isLowBatteryCutoff()).toBe(true);
    await expect(driver.resetEmergencyStop()).rejects.toThrow(/battery/i);

    // Battery recovers >= 10% -> resume succeeds
    adapter.emitMessage(encodeBatteryPacket(15));
    await driver.resetEmergencyStop();
    expect(driver.getState()).toBe('READY');

    // Watchdog silence triggers E-STOP
    await driver.setSpeed(0.8);
    await vi.advanceTimersByTimeAsync(WATCHDOG_TIMEOUT_MS + 50);
    expect(driver.getState()).toBe('EMERGENCY_STOP');
    const lastEmergency = adapter.sentCalls.filter((c) => c.options?.priority === 'emergency');
    expect(lastEmergency.length).toBeGreaterThanOrEqual(2);
    expect(decodeLwpMessage(lastEmergency[0].packet).messageType).toBe(0x81);

    await driver.resetEmergencyStop();
    await driver.setSpeed(0.8);
    expect(driver.getState()).toBe('DRIVING');

    // Unexpected BLE link loss sets flag and allows direct reconnect
    adapter.simulateUnexpectedDisconnect();
    expect(driver.getState()).toBe('DISCONNECTED');
    expect(driver.hasUnexpectedDisconnect()).toBe(true);

    await connectWithBattery(driver, adapter, 75);
    expect(driver.getState()).toBe('READY');
    expect(driver.hasUnexpectedDisconnect()).toBe(false);
  });

  it('invalidates steering readiness and stale speed calibration across resetHubCalibration and forgetHub', async () => {
    const adapter = new MockHubAdapter('hub-e2e-reset', 'Buggy');
    const driver = new VehicleDriver(adapter);
    await connectWithBattery(driver, adapter, 85);

    // Complete steering calibration
    const startSpeedPackets = () =>
      adapter.sentPackets.filter((p) => p[2] === 0x81 && p[5] === 0x07);
    adapter.clearSentPackets();
    const cal = driver.runSteeringCalibration();
    await flushMicrotasks();
    expect(startSpeedPackets().length).toBe(1);
    adapter.emitMessage(encodePosPacket(0x01, -90));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flushMicrotasks();
    expect(startSpeedPackets().length).toBe(2);
    adapter.emitMessage(encodePosPacket(0x01, 90));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await cal;
    expect(driver.isSteeringReady()).toBe(true);

    // Reset calibration invalidates steering readiness
    await resetHubCalibration('hub-e2e-reset');
    expect(driver.isSteeringReady()).toBe(false);
    await expect(driver.setSteering(0.1)).rejects.toThrow(/not calibrated/i);

    // Start + finish speed cal, then forget + recreate hub -> stale save rejected
    const targetDeg = computeSpeedCalTargetDeg(71.6, 28 / 12);
    const speedRun = driver.startSpeedCalibration();
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x00, -targetDeg));
    await speedRun;

    await forgetHub('hub-e2e-reset');
    expect(listRememberedHubs().some((h) => h.hubId === 'hub-e2e-reset')).toBe(false);
    await getOrCreateHubProfile('hub-e2e-reset', 'Recreated');
    await expect(driver.saveSpeedCalibration(1.0)).rejects.toThrow(/epoch/i);
    await driver.cancelSpeedCalibration();
    expect(driver.getState()).toBe('READY');
  });
});
