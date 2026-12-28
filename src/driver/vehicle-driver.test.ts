import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  BRAKE_FULL_STOP_DURATION_MS,
  BRAKE_TICK_HZ,
  DISTANCE_CAL_DRIVE_SPEED,
  DISTANCE_CAL_IMU_WAIT_MS,
  DISTANCE_CAL_TIMEOUT_MS,
  DISTANCE_CAL_TRIM_METERS,
  DRIVE_STALL_GRACE_MS,
  DRIVE_STALL_WINDOW_MS,
  GATT_WRITE_TIMEOUT_MS,
  HEADING_HOLD_IMU_STALE_MS,
  HEADING_HOLD_MAX_HZ,
  HEADING_HOLD_SETTLE_MS,
  HUB_IMU_ACCEL_DELTA_RAW,
  HUB_IMU_ACCEL_IO_TYPE_ID,
  HUB_IMU_ACCEL_LSB_PER_G,
  HUB_IMU_ACCEL_PORT,
  HUB_IMU_DELTA_DEG,
  HUB_IMU_ORIENTATION_PORT,
  HUB_TEMP_DELTA_DECI_C,
  HUB_TEMP_PORT,
  HUB_VOLTAGE_DELTA_RAW,
  HUB_VOLTAGE_PORT,
  HUB_VOLTAGE_RAW_MAX,
  HUB_VOLTAGE_SCALE_MV,
  LWP_USE_PROFILE_BOTH,
  STANDARD_GRAVITY_MPS2,
  STALL_HOLD_MS,
  STEER_CAL_SETTLE_MS,
  STEER_CORRECTION_MIN_INTERVAL_MS,
  STEER_END_STATE,
  STEER_MAX_POWER,
  STEER_RELEASE_POWER,
  STEER_SPEED,
  STEER_STALL_SETTLE_MS,
  UTURN_IMU_WAIT_MS,
  UTURN_LEG_TIMEOUT_MS,
  UTURN_STALL_WINDOW_MS,
  UTURN_STEER_SETTLE_MS,
  WATCHDOG_TIMEOUT_MS,
} from '../core/constants.ts';
import type { BrakeMode } from '../core/contracts.ts';
import { DebugLogger } from '../core/debug-logger.ts';
import {
  forgetHub,
  getOrCreateHubProfile,
  resetHubCalibration,
  updateHubParameters,
} from '../core/storage.ts';
import { computeDistanceCalTargetDeg, computeTheoreticalMeters } from './telemetry.ts';
import { VehicleDriver } from './vehicle-driver.ts';
import { decodeLwpMessage } from '../lwp/codec.ts';
import { MockHubAdapter } from '../__testing__/mock-hub-adapter.ts';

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

/** Hub `0x3c` pack-voltage notification for the given pack millivolts (nearest raw ADC step). */
function encodeVoltagePacket(packMv: number): Uint8Array {
  const raw = Math.round((packMv * HUB_VOLTAGE_RAW_MAX) / HUB_VOLTAGE_SCALE_MV);
  return new Uint8Array([0x06, 0x00, 0x45, HUB_VOLTAGE_PORT, raw & 0xff, (raw >> 8) & 0xff]);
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

async function connectDriver(driver: VehicleDriver, adapter: MockHubAdapter, batteryPct = 85) {
  const p = driver.connect();
  await flushMicrotasks();
  expect(adapter.sentPackets.length).toBeGreaterThanOrEqual(18);
  adapter.emitMessage(encodeBatteryPacket(batteryPct));
  await p;
}

async function completeSteeringHoming(
  driver: VehicleDriver,
  adapter: MockHubAdapter,
  leftStop = -110,
  rightStop = 90,
) {
  const start1 = driver.getDriveTelemetry()?.angleDeg ?? 0;
  const calPromise = driver.runSteeringCalibration();
  await flushMicrotasks();
  adapter.emitMessage(encodePosPacket(0x00, start1 - 80));
  adapter.emitMessage(encodePosPacket(0x01, leftStop));
  await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
  await flushMicrotasks();
  await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
  await flushMicrotasks();
  adapter.emitMessage(encodePosPacket(0x00, start1));
  await flushMicrotasks();
  await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
  await flushMicrotasks();

  const start2 = driver.getDriveTelemetry()?.angleDeg ?? start1;
  adapter.emitMessage(encodePosPacket(0x00, start2 - 80));
  adapter.emitMessage(encodePosPacket(0x01, rightStop));
  await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
  await flushMicrotasks();
  await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
  await flushMicrotasks();
  adapter.emitMessage(encodePosPacket(0x00, start2));
  await flushMicrotasks();
  await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
  await flushMicrotasks();

  const midpoint = Math.round((leftStop + rightStop) / 2);
  const center = Object.is(midpoint, -0) ? 0 : midpoint;
  adapter.emitMessage(encodePosPacket(0x01, center));
  await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
  await flushMicrotasks();
  return calPromise;
}

describe('VehicleDriver State Machine & Safety (src/driver/vehicle-driver.ts)', () => {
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

  it('completes volatile handshake without subscribing IMU, waits for fresh battery, and handles rollback', async () => {
    const adapter = new MockHubAdapter('hub-1', 'Buggy Hub');
    const driver = new VehicleDriver(adapter);

    expect(driver.getState()).toBe('DISCONNECTED');
    await connectDriver(driver, adapter, 80);

    expect(driver.getState()).toBe('READY');
    expect(driver.isSteeringReady()).toBe(false);
    expect(driver.getHubProfile()?.hubId).toBe('hub-1');
    expect(driver.getBatteryPct()).toBe(80);
    expect(driver.getImuTelemetry()).toBeNull();
    expect(driver.getHeadingDeg()).toBeNull();

    // No persistent HubProperty 0x01 or 0x04 operations emitted
    const propWrites = adapter.sentPackets
      .map((p) => decodeLwpMessage(p))
      .filter((m) => m.messageType === 0x01);
    expect(propWrites.length).toBe(14);
    for (const pkt of adapter.sentPackets) {
      if (pkt[2] === 0x01) {
        expect([0x02, 0x03, 0x05]).toContain(pkt[4]);
      }
    }

    // Hub Temp & Voltage Mode 0 subscribed + initial reads, while IMU stays unsubscribed in READY
    expect(
      adapter.sentPackets.some(
        (p) =>
          p[2] === 0x41 &&
          p[3] === HUB_TEMP_PORT &&
          p[4] === 0x00 &&
          p[5] === HUB_TEMP_DELTA_DECI_C,
      ),
    ).toBe(true);
    expect(adapter.sentPackets.some((p) => p[2] === 0x21 && p[3] === HUB_TEMP_PORT)).toBe(true);
    expect(
      adapter.sentPackets.some(
        (p) =>
          p[2] === 0x41 &&
          p[3] === HUB_VOLTAGE_PORT &&
          p[4] === 0x00 &&
          p[5] === HUB_VOLTAGE_DELTA_RAW,
      ),
    ).toBe(true);
    expect(adapter.sentPackets.some((p) => p[2] === 0x21 && p[3] === HUB_VOLTAGE_PORT)).toBe(true);
    expect(
      adapter.sentPackets.some((p) => p[2] === 0x41 && p[3] === HUB_IMU_ORIENTATION_PORT),
    ).toBe(false);
    expect(
      adapter.sentPackets.some((p) => p[2] === 0x21 && p[3] === HUB_IMU_ORIENTATION_PORT),
    ).toBe(false);

    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -175, 2, -4));
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 175, 2, -4));
    expect(driver.getHeadingDeg()).toBeNull();
    expect(driver.getImuTelemetry()).toBeNull();

    adapter.emitMessage(new Uint8Array([0x06, 0x00, 0x45, HUB_VOLTAGE_PORT, 0x48, 0x0d]));
    expect(driver.getVoltageMv()).toBe(8384);
    expect(driver.getDriveTelemetry()).toBeNull();
    expect(adapter.sentPackets.some((p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x05)).toBe(
      true,
    );
    expect(adapter.sentPackets.some((p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x06)).toBe(
      true,
    );

    // Reconnect waits for fresh battery reading and resets IMU state
    await driver.disconnect();
    expect(driver.getState()).toBe('DISCONNECTED');
    expect(driver.getHeadingDeg()).toBeNull();

    const reconnectPromise = driver.connect();
    await flushMicrotasks();
    expect(adapter.sentPackets.length).toBeGreaterThanOrEqual(18);
    expect(driver.getState()).toBe('CONNECTING');
    await expect(driver.setSpeed(0.5)).rejects.toThrow(/CONNECTING/);
    adapter.emitMessage(encodeBatteryPacket(9)); // low battery enters cutoff on connect
    await reconnectPromise;
    expect(driver.getState()).toBe('EMERGENCY_STOP');
    expect(driver.isLowBatteryCutoff()).toBe(true);
    await driver.disconnect();

    // Handshake error rolls back to DISCONNECTED
    adapter.connectError = new Error('BLE canceled');
    await expect(driver.connect()).rejects.toThrow('BLE canceled');
    expect(driver.getState()).toBe('DISCONNECTED');
    expect(adapter.isConnected()).toBe(false);
  });

  it('enforces calibration interlock, steering-before-speed gating, and session steering readiness', async () => {
    const adapter = new MockHubAdapter('hub-2', 'Buggy');
    const driver = new VehicleDriver(adapter);

    await connectDriver(driver, adapter, 85);

    // Steering & distance calibration reject before session steering calibration
    await expect(driver.setSteering(0.5)).rejects.toThrow(/not calibrated/i);
    adapter.clearSentPackets();
    await expect(driver.startDistanceCalibration()).rejects.toThrow(/steering calibration/i);
    expect(driver.getState()).toBe('READY');
    expect(adapter.sentPackets.length).toBe(0);

    // Run steering calibration
    adapter.clearSentPackets();
    const startSpeedPackets = () =>
      adapter.sentPackets.filter((p) => p[2] === 0x81 && p[5] === 0x07);
    const calPromise = driver.runSteeringCalibration();
    await flushMicrotasks();
    expect(startSpeedPackets().length).toBe(2);
    await expect(driver.setSpeed(0.5)).rejects.toThrow(/CALIBRATING/);
    await expect(driver.setSteering(0.2)).rejects.toThrow(/CALIBRATING/);
    await expect(driver.brake()).rejects.toThrow(/CALIBRATING/);

    adapter.emitMessage(encodePosPacket(0x00, -80));
    adapter.emitMessage(encodePosPacket(0x01, -110));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x00, 0));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();
    expect(startSpeedPackets().length).toBe(5);
    adapter.emitMessage(encodePosPacket(0x00, -80));
    adapter.emitMessage(encodePosPacket(0x01, 90));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();
    // Pass 2 must hold rightStop (90) with STEER_MAX_POWER and NOT center to -10 before reverseReturn finishes
    const steerGoTosDuringReturn = adapter.sentPackets
      .filter((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x0d)
      .map((p) => new DataView(p.buffer).getInt32(6, true));
    expect(steerGoTosDuringReturn).toEqual([-110, 90]);
    const holdRightPacket = adapter.sentPackets.find(
      (p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x0d && new DataView(p.buffer).getInt32(6, true) === 90,
    );
    expect(holdRightPacket?.[11]).toBe(STEER_MAX_POWER);

    adapter.emitMessage(encodePosPacket(0x00, 0));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();
    const steerGoTosAfterReturn = adapter.sentPackets
      .filter((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x0d)
      .map((p) => new DataView(p.buffer).getInt32(6, true));
    expect(steerGoTosAfterReturn).toEqual([-110, 90, -10]);
    adapter.emitMessage(encodePosPacket(0x01, -10));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    const calResult = await calPromise;

    expect(driver.getState()).toBe('READY');
    expect(driver.isSteeringReady()).toBe(true);
    expect(calResult).toEqual({
      leftLimit: -110,
      rightLimit: 90,
      centerPos: -10,
    });
    expect(driver.getLastSteeringCalibrationResult()).toEqual(calResult);
    expect(driver.getHubProfile()?.calibration).toEqual({ kCal: 1.0 });

    // setSteering maps 100% of calibrated stops [-110, 90] with STEER_SPEED/STEER_MAX_POWER, STEER_END_STATE (127), and useProfile = 0
    await driver.setSteering(1.0);
    const steerPacket = adapter.sentPackets[adapter.sentPackets.length - 1];
    const steerDecoded = decodeLwpMessage(steerPacket);
    expect(steerDecoded.messageType).toBe(0x81);
    const steerView = new DataView(steerPacket.buffer);
    expect(steerView.getInt32(6, true)).toBe(90);
    expect(steerPacket[10]).toBe(STEER_SPEED);
    expect(steerPacket[11]).toBe(STEER_MAX_POWER);
    expect(STEER_END_STATE).toBe(127);
    expect(steerPacket[12]).toBe(STEER_END_STATE);
    expect(steerPacket[13]).toBe(0);

    await driver.setSteering(-1.0);
    const leftSteerPacket = adapter.sentPackets[adapter.sentPackets.length - 1];
    expect(new DataView(leftSteerPacket.buffer).getInt32(6, true)).toBe(-110);

    // ±1° stationary encoder jitter is clamped to +0 (never -0.00)
    adapter.emitMessage(encodePosPacket(0x00, -5052));
    vi.advanceTimersByTime(200);
    adapter.emitMessage(encodePosPacket(0x00, -5052));
    vi.advanceTimersByTime(45);
    adapter.emitMessage(encodePosPacket(0x00, -5053));
    expect(Object.is(driver.getCurrentSpeedMps(), 0)).toBe(true);
    vi.advanceTimersByTime(45);
    adapter.emitMessage(encodePosPacket(0x00, -5052));
    expect(Object.is(driver.getCurrentSpeedMps(), 0)).toBe(true);
  });

  it('centers steering before distance calibration, handles epoch aborts cleanly, and gates invalid runs', async () => {
    const adapter = new MockHubAdapter('hub-cal', 'Buggy');
    const driver = new VehicleDriver(adapter);
    await connectDriver(driver, adapter, 85);

    const targetDeg = computeDistanceCalTargetDeg(75.1, 28 / 36);
    expect(driver.getDistanceCalibrationTheoreticalMeters()).toBeCloseTo(
      computeTheoreticalMeters(targetDeg, 75.1, 28 / 36),
      6,
    );

    await completeSteeringHoming(driver, adapter);
    expect(driver.isSteeringReady()).toBe(true);

    // startDistanceCalibration centers steering to -10 with STEER_MAX_POWER and waits for IMU before fallback driving 1m
    adapter.clearSentPackets();
    const run1 = driver.startDistanceCalibration();
    await flushMicrotasks();
    expect(driver.getState()).toBe('CALIBRATING');
    await vi.advanceTimersByTimeAsync(DISTANCE_CAL_IMU_WAIT_MS);
    await flushMicrotasks();
    const steerCenterIdx = adapter.sentPackets.findIndex(
      (p) =>
        p[2] === 0x81 &&
        p[3] === 0x01 &&
        p[5] === 0x0d &&
        new DataView(p.buffer).getInt32(6, true) === -10,
    );
    const driveStartIdx = adapter.sentPackets.findIndex(
      (p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x07,
    );
    expect(steerCenterIdx).toBeGreaterThanOrEqual(0);
    expect(adapter.sentPackets[steerCenterIdx][11]).toBe(STEER_MAX_POWER);
    expect(driveStartIdx).toBeGreaterThan(steerCenterIdx);

    // Epoch rotation via resetHubCalibration aborts pending CALIBRATING run, stops motors, and returns to READY
    adapter.clearSentPackets();
    await resetHubCalibration('hub-cal');
    await expect(run1).rejects.toThrow(/invalidated/i);
    expect(driver.getState()).toBe('READY');
    expect(driver.isSteeringReady()).toBe(false);
    expect(driver.getLastSteeringCalibrationResult()).toBeNull();
    expect(driver.getDistanceCalibrationWarning()).toBeNull();
    expect(
      adapter.sentPackets.some((p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x51 && p[7] === 0),
    ).toBe(true);
    expect(
      adapter.sentPackets.some((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x51 && p[7] === 0),
    ).toBe(true);

    // Drive past DISTANCE_CAL_TIMEOUT_MS: aborted run timer cannot stop active drive
    await driver.setSpeed(1.0);
    expect(driver.getState()).toBe('DRIVING');
    for (let t = 0; t < DISTANCE_CAL_TIMEOUT_MS + 500; t += 500) {
      await vi.advanceTimersByTimeAsync(500);
      adapter.emitMessage(encodePosPacket(0x00, -t));
    }
    expect(driver.getState()).toBe('DRIVING');

    // setSpeed uses LWP_USE_PROFILE_BOTH while progressive brake ticks use useProfile = 0
    adapter.clearSentPackets();
    await driver.setSpeed(0.8);
    const driveSpeedPkt = adapter.sentPackets.find(
      (p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x07,
    );
    expect(driveSpeedPkt?.[8]).toBe(LWP_USE_PROFILE_BOTH);

    adapter.emitMessage(encodePosPacket(0x00, 0));
    vi.advanceTimersByTime(100);
    adapter.emitMessage(encodePosPacket(0x00, -115));
    adapter.clearSentPackets();

    const brakePromise = driver.brake('step');
    await vi.advanceTimersByTimeAsync((1000 / BRAKE_TICK_HZ) * 10);
    adapter.emitMessage(encodePosPacket(0x00, -150));
    await vi.advanceTimersByTimeAsync((1000 / BRAKE_TICK_HZ) * 10);
    expect(await brakePromise).toEqual({ completed: true });
    const brakeSpeedPkts = adapter.sentPackets.filter(
      (p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x07,
    );
    expect(brakeSpeedPkts.length).toBeGreaterThanOrEqual(2);
    expect(brakeSpeedPkts.every((p) => p[8] === 0)).toBe(true);

    // Calibration rejects while driving
    await expect(driver.runSteeringCalibration()).rejects.toThrow(/DRIVING/);
    await expect(driver.startDistanceCalibration()).rejects.toThrow(/DRIVING/);

    await driver.setSpeed(0);
    expect(driver.getState()).toBe('READY');

    // Re-calibrate steering, verify 1m drive resets non-default kCal to 1.0 and returns straight to READY
    await driver.saveDistanceCalibration(1.12);
    expect(driver.getHubProfile()?.calibration.kCal).toBeGreaterThan(1.1);
    await completeSteeringHoming(driver, adapter);
    const run2 = driver.startDistanceCalibration();
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(DISTANCE_CAL_IMU_WAIT_MS);
    await flushMicrotasks();
    const startAngle = driver.getDriveTelemetry()?.angleDeg ?? 0;
    adapter.emitMessage(encodePosPacket(0x00, startAngle - targetDeg));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await run2;
    expect(driver.getState()).toBe('READY');
    expect(driver.getHubProfile()?.calibration.kCal).toBe(1.0);

    // resetHubCalibration resets steering and keeps kCal = 1.0; saveDistanceCalibration still works in READY
    await resetHubCalibration('hub-cal');
    expect(driver.getState()).toBe('READY');
    expect(driver.getHubProfile()?.calibration.kCal).toBe(1.0);
    await expect(driver.saveDistanceCalibration(1.0)).resolves.toBeDefined();

    // forgetHub removes profile and rejects saveDistanceCalibration with hub-not-found error
    await forgetHub('hub-cal');
    expect(driver.getState()).toBe('READY');
    await expect(driver.saveDistanceCalibration(1.0)).rejects.toThrow(/not found/i);
    await getOrCreateHubProfile('hub-cal', 'Recreated');
    await driver.refreshHubProfile();

    // Saving distance calibration works anytime in READY, DRIVING, and EMERGENCY_STOP with zero BLE writes
    adapter.clearSentPackets();
    const saved = await driver.saveDistanceCalibration(1.08);
    expect(saved.calibration.kCal).toBeGreaterThan(1.05);
    expect(driver.getState()).toBe('READY');
    expect(adapter.sentPackets.length).toBe(0);

    await driver.setSpeed(0.5);
    expect(driver.getState()).toBe('DRIVING');
    adapter.clearSentPackets();
    const savedDriving = await driver.saveDistanceCalibration(1.05);
    expect(savedDriving.calibration.kCal).toBeGreaterThan(1.03);
    expect(driver.getState()).toBe('DRIVING');
    expect(adapter.sentPackets.length).toBe(0);

    await driver.emergencyStop();
    expect(driver.getState()).toBe('EMERGENCY_STOP');
    adapter.clearSentPackets();
    const savedEstop = await driver.saveDistanceCalibration(1.02);
    expect(savedEstop.calibration.kCal).toBeGreaterThan(1.0);
    expect(driver.getState()).toBe('EMERGENCY_STOP');
    expect(adapter.sentPackets.length).toBe(0);
    await driver.resetEmergencyStop();

    // Re-calibrate steering and verify diameter change updates profile and resets kCal to 1.0 while keeping steering ready
    await completeSteeringHoming(driver, adapter);
    await driver.saveDistanceCalibration(1.08);
    await updateHubParameters('hub-cal', { tireDiameterMm: 80 });
    await driver.refreshHubProfile();
    expect(driver.getHubProfile()?.calibration.kCal).toBe(1.0);
    expect(driver.isSteeringReady()).toBe(true);
    await expect(driver.setSteering(0.5)).resolves.toBeUndefined();

    // Switching vehicle preset invalidates session steering as well as kCal
    await updateHubParameters('hub-cal', { legoSetId: 'other-set' });
    await driver.refreshHubProfile();
    expect(driver.isSteeringReady()).toBe(false);
    expect(driver.getLastSteeringCalibrationResult()).toBeNull();
    await expect(driver.setSteering(0.5)).rejects.toThrow(/not calibrated/i);
  });

  it('enforces monitored-port watchdog, synchronous E-STOP, resume guards, and low-battery cutoff', async () => {
    const adapter = new MockHubAdapter('hub-safe', 'Buggy');
    const driver = new VehicleDriver(adapter);

    // E-STOP while disconnected stays DISCONNECTED without GATT writes
    await driver.emergencyStop();
    expect(driver.getState()).toBe('DISCONNECTED');
    expect(adapter.sentPackets.length).toBe(0);
    await expect(driver.resetEmergencyStop()).rejects.toThrow(/disconnected/i);

    await connectDriver(driver, adapter, 85);
    await driver.setSpeed(1.0);
    expect(driver.getState()).toBe('DRIVING');

    // Non-monitored steering port telemetry does NOT feed drive watchdog
    await vi.advanceTimersByTimeAsync(600);
    adapter.emitMessage(encodePosPacket(0x01, 15));
    await vi.advanceTimersByTimeAsync(450);
    expect(driver.getState()).toBe('EMERGENCY_STOP');

    // Resume succeeds when connected and battery >= cutoff
    await driver.resetEmergencyStop();
    expect(driver.getState()).toBe('READY');

    // Synchronous E-STOP latch blocks concurrent setSpeed and reset while write is pending
    const emergencyResolvers: Array<() => void> = [];
    adapter.sendHandler = async (_pkt, opts) => {
      if (opts?.priority === 'emergency') {
        await new Promise<void>((resolve) => {
          emergencyResolvers.push(resolve);
        });
      }
    };

    await driver.setSpeed(0.8);
    const estopPromise = driver.emergencyStop();
    expect(driver.getState()).toBe('EMERGENCY_STOP');
    await expect(driver.setSpeed(0.5)).rejects.toThrow(/EMERGENCY_STOP/);
    await expect(driver.resetEmergencyStop()).rejects.toThrow(/pending/i);
    await flushMicrotasks();
    expect(emergencyResolvers.length).toBe(1);
    emergencyResolvers[0]();
    await flushMicrotasks();
    expect(emergencyResolvers.length).toBe(2);
    emergencyResolvers[1]();
    await estopPromise;
    adapter.sendHandler = undefined;
    await driver.resetEmergencyStop();

    // In-flight setSpeed completion cannot overwrite EMERGENCY_STOP
    let releaseSpeed!: () => void;
    adapter.sendHandler = async (_pkt, opts) => {
      if (opts?.priority !== 'emergency') {
        await new Promise<void>((resolve) => {
          releaseSpeed = resolve;
        });
      }
    };
    const inFlightSpeed = driver.setSpeed(0.5);
    const stopNow = driver.emergencyStop();
    releaseSpeed();
    await inFlightSpeed;
    await stopNow;
    expect(driver.getState()).toBe('EMERGENCY_STOP');
    adapter.sendHandler = undefined;
    await driver.resetEmergencyStop();

    // Low-battery drop triggers E-STOP and blocks resume until recovery
    adapter.emitMessage(encodeBatteryPacket(9));
    await flushMicrotasks();
    expect(driver.getState()).toBe('EMERGENCY_STOP');
    expect(driver.isLowBatteryCutoff()).toBe(true);
    await expect(driver.resetEmergencyStop()).rejects.toThrow(/battery/i);

    adapter.emitMessage(encodeBatteryPacket(10));
    await driver.resetEmergencyStop();
    expect(driver.getState()).toBe('READY');
    expect(driver.isLowBatteryCutoff()).toBe(false);
  });

  it('holds GATT open during moving disconnect and handles unexpected disconnect + reconnect', async () => {
    const adapter = new MockHubAdapter('hub-disc', 'Buggy');
    const driver = new VehicleDriver(adapter);
    await connectDriver(driver, adapter, 85);

    // Emit moving drive telemetry (-720 deg over 100ms -> high speed)
    await driver.setSpeed(1.2);
    adapter.emitMessage(encodePosPacket(0x00, 0));
    vi.advanceTimersByTime(100);
    adapter.emitMessage(encodePosPacket(0x00, -720));
    expect(Math.abs(driver.getCurrentSpeedMps())).toBeGreaterThan(0.5);

    const discPromise = driver.disconnect();
    // Concurrent motor commands rejected while disconnecting
    await expect(driver.setSpeed(0.5)).rejects.toThrow(/disconnecting/i);
    await expect(driver.runSteeringCalibration()).rejects.toThrow(/disconnecting/i);

    // Adapter stays connected while still moving before WATCHDOG_TIMEOUT_MS
    await vi.advanceTimersByTimeAsync(100);
    expect(adapter.isConnected()).toBe(true);

    // Stops once vehicle speed drops below HOLD_BRAKE_SPEED_MPS or WATCHDOG_TIMEOUT_MS elapses
    await vi.advanceTimersByTimeAsync(WATCHDOG_TIMEOUT_MS);
    await discPromise;
    expect(adapter.isConnected()).toBe(false);
    expect(driver.getState()).toBe('DISCONNECTED');
    expect(driver.hasUnexpectedDisconnect()).toBe(false);

    // Emergency brake write uses full GATT_WRITE_TIMEOUT_MS
    const emergencyCalls = adapter.sentCalls.filter((c) => c.options?.priority === 'emergency');
    expect(emergencyCalls.length).toBeGreaterThanOrEqual(2);
    expect(emergencyCalls[0].options?.timeoutMs).toBe(GATT_WRITE_TIMEOUT_MS);

    // Unexpected BLE drop while driving sets flag and allows direct reconnect
    await connectDriver(driver, adapter, 85);
    await driver.setSpeed(0.9);
    adapter.simulateUnexpectedDisconnect();
    expect(driver.getState()).toBe('DISCONNECTED');
    expect(driver.hasUnexpectedDisconnect()).toBe(true);
    driver.clearUnexpectedDisconnect();
    expect(driver.hasUnexpectedDisconnect()).toBe(false);

    await connectDriver(driver, adapter, 85);
    expect(driver.getState()).toBe('READY');
  });

  it('deduplicates unchanged consecutive integer StartSpeed commands during a brake ramp', async () => {
    const adapter = new MockHubAdapter('hub-dedup', 'Buggy');
    const driver = new VehicleDriver(adapter);
    await connectDriver(driver, adapter, 85);

    await driver.setSpeed(0.45); // step target 0.45 − 0.2 × max ≈ 0.2 m/s stays partial
    let angle = 0;
    for (let i = 0; i < 12; i += 1) {
      await vi.advanceTimersByTimeAsync(50);
      angle -= 30;
      adapter.emitMessage(encodePosPacket(0x00, angle));
    }
    const startSpeed = driver.getCurrentSpeedMps();
    expect(startSpeed).toBeGreaterThan(0.14);

    adapter.clearSentPackets();
    // 800 ms ease-out step ramp: tail ticks map to the same integer % step and must be skipped
    const brakePromise = driver.brake('step');
    const rampTicks = BRAKE_FULL_STOP_DURATION_MS / (1000 / BRAKE_TICK_HZ);
    for (let tick = 0; tick < rampTicks + 4; tick += 1) {
      await vi.advanceTimersByTimeAsync(1000 / BRAKE_TICK_HZ);
      if (tick % 8 === 7) {
        angle -= 24;
        adapter.emitMessage(encodePosPacket(0x00, angle));
      }
    }
    expect(await brakePromise).toEqual({ completed: true });
    expect(driver.getState()).toBe('DRIVING');

    const brakeSpeedPkts = adapter.sentPackets.filter(
      (p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x07,
    );
    const sentSpeeds = brakeSpeedPkts.map((p) => new DataView(p.buffer).getInt8(6));
    expect(sentSpeeds.length).toBeGreaterThanOrEqual(2);
    expect(sentSpeeds.length).toBeLessThan(rampTicks);
    for (let i = 1; i < sentSpeeds.length; i += 1) {
      expect(sentSpeeds[i]).not.toBe(sentSpeeds[i - 1]);
    }
  });

  it('enforces multi-port watchdog across homing-forward and homing-return and aborts cleanly on epoch rotation', async () => {
    const adapter = new MockHubAdapter('hub-imu-driver', 'Buggy');
    const driver = new VehicleDriver(adapter);
    await connectDriver(driver, adapter, 85);

    // Passive 0x04 attach on port 0x61 in READY records port without subscribing
    adapter.clearSentPackets();
    adapter.emitMessage(new Uint8Array([0x07, 0x00, 0x04, 0x61, 0x01, 0x3b, 0x00]));
    await flushMicrotasks();
    expect(adapter.sentPackets.some((p) => p[2] === 0x41 && p[3] === 0x61)).toBe(false);
    expect(adapter.sentPackets.some((p) => p[2] === 0x21 && p[3] === 0x61)).toBe(false);
    adapter.emitMessage(encodeImuPacket(0x61, 0, 0, 0));
    expect(driver.getHeadingDeg()).toBeNull();

    // Entering DRIVING subscribes discovered port 0x61 and returning to READY unsubscribes & clears IMU
    await driver.setSpeed(0.5);
    await flushMicrotasks();
    expect(
      adapter.sentPackets.some(
        (p) =>
          p[2] === 0x41 &&
          p[3] === 0x61 &&
          p[4] === 0x00 &&
          p[5] === HUB_IMU_DELTA_DEG &&
          p[9] === 0x01,
      ),
    ).toBe(true);
    expect(adapter.sentPackets.some((p) => p[2] === 0x21 && p[3] === 0x61)).toBe(true);
    adapter.emitMessage(encodeImuPacket(0x61, 0, 0, 0));
    expect(driver.getHeadingDeg()).toBe(0);
    await driver.setSpeed(0);
    await flushMicrotasks();
    expect(
      adapter.sentPackets.some(
        (p) =>
          p[2] === 0x41 &&
          p[3] === 0x61 &&
          p[4] === 0x00 &&
          p[5] === HUB_IMU_DELTA_DEG &&
          p[9] === 0x00,
      ),
    ).toBe(true);
    expect(driver.getHeadingDeg()).toBeNull();

    // 1. During homing-forward, feeding ONLY steerPort while drivePort stays silent triggers EMERGENCY_STOP at 1000 ms
    const pSilentDrive = driver.runSteeringCalibration();
    const silentDriveAssert = expect(pSilentDrive).rejects.toThrow(/aborted/i);
    await flushMicrotasks();
    for (let i = 1; i <= 5; i += 1) {
      adapter.emitMessage(encodePosPacket(0x01, -i * 6));
      await vi.advanceTimersByTimeAsync(200);
    }
    await vi.advanceTimersByTimeAsync(50);
    await silentDriveAssert;
    expect(driver.getState()).toBe('EMERGENCY_STOP');
    await driver.resetEmergencyStop();

    // 2. During homing-forward, feeding ONLY drivePort while steerPort stays silent triggers EMERGENCY_STOP at 1000 ms
    const pSilentSteer = driver.runSteeringCalibration();
    const silentSteerAssert = expect(pSilentSteer).rejects.toThrow(/aborted/i);
    await flushMicrotasks();
    for (let i = 1; i <= 5; i += 1) {
      adapter.emitMessage(encodePosPacket(0x00, -i * 10));
      await vi.advanceTimersByTimeAsync(200);
    }
    await vi.advanceTimersByTimeAsync(50);
    await silentSteerAssert;
    expect(driver.getState()).toBe('EMERGENCY_STOP');
    await driver.resetEmergencyStop();

    // 3. During homing-return, only drivePort is polled/monitored (steerPort silence does not trigger E-STOP)
    const baseDriveDeg = driver.getDriveTelemetry()?.angleDeg ?? 0;
    const calPromise = driver.runSteeringCalibration();
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x00, baseDriveDeg - 90));
    adapter.emitMessage(encodePosPacket(0x01, -110));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x00, baseDriveDeg - 100));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();

    adapter.clearSentPackets();
    for (let step = 1; step <= 6; step += 1) {
      await vi.advanceTimersByTimeAsync(200);
      adapter.emitMessage(encodePosPacket(0x00, baseDriveDeg - 100 + step * 15));
    }
    expect(driver.getState()).toBe('CALIBRATING');
    // Poller only polls drivePort (0x00), never steerPort (0x01), during homing-return
    expect(adapter.sentPackets.some((p) => p[2] === 0x21 && p[3] === 0x01)).toBe(false);

    adapter.emitMessage(encodePosPacket(0x00, baseDriveDeg));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();

    // Pass 2 forward + return + settle completes cleanly
    adapter.emitMessage(encodePosPacket(0x00, baseDriveDeg - 80));
    adapter.emitMessage(encodePosPacket(0x01, 90));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x00, baseDriveDeg));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x01, -10));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);

    const res = await calPromise;
    expect(res).toEqual({
      leftLimit: -110,
      rightLimit: 90,
      centerPos: -10,
    });
    expect(driver.isSteeringReady()).toBe(true);
    expect(driver.getLastSteeringCalibrationResult()).toEqual(res);

    // 4. Resetting calibration mid-homing aborts without saving, sends zero power to both motors, and returns READY
    const abortCal = driver.runSteeringCalibration();
    const abortAssert = expect(abortCal).rejects.toThrow(/aborted/i);
    await flushMicrotasks();
    adapter.clearSentPackets();
    await resetHubCalibration('hub-imu-driver');
    await abortAssert;
    expect(driver.getState()).toBe('READY');
    expect(driver.isSteeringReady()).toBe(false);
    expect(driver.getLastSteeringCalibrationResult()).toBeNull();
    expect(
      adapter.sentPackets.some((p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x51 && p[7] === 0),
    ).toBe(true);
    expect(
      adapter.sentPackets.some((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x51 && p[7] === 0),
    ).toBe(true);
  });

  it('detects drive stall after grace period, cancels partial brake, leaves steering untouched, and logs drive:stall', async () => {
    const adapter = new MockHubAdapter('hub-stall-stop', 'Buggy');
    const logger = new DebugLogger({ enabled: true });
    const driver = new VehicleDriver(adapter, logger);
    await connectDriver(driver, adapter, 85);

    expect(driver.isBlocked()).toBe(false);
    await driver.setSpeed(0.45); // step target ≈ 0.2 m/s stays partial

    // Cruise well past grace period (2000 ms) so live speed > 0.15 m/s
    let angle = 0;
    for (let i = 0; i < 45; i += 1) {
      await vi.advanceTimersByTimeAsync(50);
      angle -= 30;
      adapter.emitMessage(encodePosPacket(0x00, angle));
    }
    expect(driver.getCurrentSpeedMps()).toBeGreaterThan(0.15);

    // Start an 800 ms brake step ramp while drive hits an obstacle
    const partialBrake = driver.brake('step');
    await vi.advanceTimersByTimeAsync(50);

    // Stationary/zero-delta encoder frames snap speed to 0 and sustain < 0.03 m/s for >= DRIVE_STALL_WINDOW_MS
    adapter.clearSentPackets();
    adapter.sentCalls.length = 0;
    await vi.advanceTimersByTimeAsync(160);
    adapter.emitMessage(encodePosPacket(0x00, angle)); // speed snaps to 0 (window starts)
    await vi.advanceTimersByTimeAsync(200);
    adapter.emitMessage(encodePosPacket(0x00, angle)); // +200 ms
    await vi.advanceTimersByTimeAsync(210);
    adapter.emitMessage(encodePosPacket(0x00, angle)); // +410 ms >= 400 ms -> triggers stall

    expect(await partialBrake).toEqual({ completed: false });
    expect(driver.getState()).toBe('READY');
    expect(driver.isBlocked()).toBe(true);
    expect(adapter.isConnected()).toBe(true);

    // Ordinary-priority brake hold on drivePort (0x00) only; no emergency priority and no steerPort writes
    const holdCall = adapter.sentCalls.find(
      (c) =>
        c.packet[2] === 0x81 &&
        c.packet[3] === 0x00 &&
        c.packet[5] === 0x51 &&
        c.packet[7] === 127,
    );
    expect(holdCall).toBeDefined();
    expect(holdCall?.options?.priority).toBe('ordinary');
    expect(adapter.sentCalls.some((c) => c.options?.priority === 'emergency')).toBe(false);
    expect(adapter.sentPackets.some((p) => p[2] === 0x81 && p[3] === 0x01)).toBe(false);
    expect(
      logger.getEntries().some((e) => e.dir === 'state' && e.tag === 'drive:stall'),
    ).toBe(true);

    // Rejected brake() with an unknown mode must NOT clear blocked flag
    await expect(driver.brake('partial' as BrakeMode)).rejects.toThrow(/mode/i);
    expect(driver.isBlocked()).toBe(true);

    // Accepted brake step while stationary holds the wheels and clears blocked flag
    await expect(driver.brake('step')).resolves.toEqual({ completed: true });
    expect(driver.isBlocked()).toBe(false);
    expect(driver.getState()).toBe('READY');
  });

  it('clears blocked flag on setSpeed, emergencyStop, and disconnect, and polls stalled dead-lock at 200ms with 30ms RTT', async () => {
    const adapter = new MockHubAdapter('hub-stall-poll', 'Buggy');
    const driver = new VehicleDriver(adapter);
    await connectDriver(driver, adapter, 85);

    const triggerDeadlockStall = async () => {
      adapter.clearSentPackets();
      let seenPollCount = 0;
      const sendSpy = vi.spyOn(adapter, 'send').mockImplementation(async (packet) => {
        adapter.sentPackets.push(packet);
        if (packet[2] === 0x21 && packet[3] === 0x00) {
          seenPollCount += 1;
          setTimeout(() => {
            if (adapter.isConnected()) {
              adapter.emitMessage(encodePosPacket(0x00, 0));
            }
          }, 30);
        }
      });

      await driver.setSpeed(0.15);
      // Grace period (2000ms) + stall window (400ms) + 200ms margin; every 200ms poll fires despite 30ms RTT
      await vi.advanceTimersByTimeAsync(DRIVE_STALL_GRACE_MS + DRIVE_STALL_WINDOW_MS + 200);
      sendSpy.mockRestore();
      return seenPollCount;
    };

    const pollCount = await triggerDeadlockStall();
    expect(pollCount).toBeGreaterThanOrEqual(11);
    expect(driver.getState()).toBe('READY');
    expect(driver.isBlocked()).toBe(true);

    // 1. Cleared by setSpeed (even before send finishes)
    await driver.setSpeed(0.2);
    expect(driver.isBlocked()).toBe(false);
    await driver.setSpeed(0);

    // 2. Re-stall and clear by emergencyStop
    await triggerDeadlockStall();
    expect(driver.isBlocked()).toBe(true);
    await driver.emergencyStop();
    expect(driver.isBlocked()).toBe(false);
    await driver.resetEmergencyStop();

    // 3. Re-stall and clear by disconnect
    await triggerDeadlockStall();
    expect(driver.isBlocked()).toBe(true);
    await driver.disconnect();
    expect(driver.isBlocked()).toBe(false);
  });

  it('resets drive stall window across >= 300 ms telemetry gaps until a fresh window completes', async () => {
    const adapter = new MockHubAdapter('hub-stall-gap', 'Buggy');
    const driver = new VehicleDriver(adapter);
    await connectDriver(driver, adapter, 85);

    await driver.setSpeed(0.2);
    // Advance past 2000 ms grace while cruising
    let angle = 0;
    for (let i = 0; i < 44; i += 1) {
      await vi.advanceTimersByTimeAsync(50);
      angle -= 30;
      adapter.emitMessage(encodePosPacket(0x00, angle));
    }

    // Start blocked telemetry (250 ms < 400 ms window)
    await vi.advanceTimersByTimeAsync(160);
    adapter.emitMessage(encodePosPacket(0x00, angle)); // window t0
    await vi.advanceTimersByTimeAsync(250);
    adapter.emitMessage(encodePosPacket(0x00, angle)); // +250 ms
    expect(driver.getState()).toBe('DRIVING');
    expect(driver.isBlocked()).toBe(false);

    // Missing telemetry for 350 ms (>= IDLE_ZERO_TIMEOUT_MS = 300 ms) resets stall window
    await vi.advanceTimersByTimeAsync(350);
    adapter.emitMessage(encodePosPacket(0x00, angle)); // new window starts here (not cumulating +250)
    expect(driver.getState()).toBe('DRIVING');
    expect(driver.isBlocked()).toBe(false);

    // After another 200 ms: still DRIVING; after +410 ms total from resumed frame: triggers
    await vi.advanceTimersByTimeAsync(200);
    adapter.emitMessage(encodePosPacket(0x00, angle));
    expect(driver.getState()).toBe('DRIVING');

    await vi.advanceTimersByTimeAsync(210);
    adapter.emitMessage(encodePosPacket(0x00, angle));
    expect(driver.getState()).toBe('READY');
    expect(driver.isBlocked()).toBe(true);
  });

  it('defers IMU subscribe on 0x04 attach during connect, enables once when driving starts, and waits for steer centering in startDistanceCalibration', async () => {
    const adapter = new MockHubAdapter('hub-imu-dedup-steer-wait', 'Buggy');
    const driver = new VehicleDriver(adapter);

    const connectP = driver.connect();
    await flushMicrotasks();
    // Port 0x63 (0x003B) attaches right after property queries during connect handshake
    adapter.emitMessage(new Uint8Array([0x07, 0x00, 0x04, 0x63, 0x01, 0x3b, 0x00]));
    await flushMicrotasks();
    adapter.emitMessage(encodeBatteryPacket(90));
    await connectP;

    const imuSetupPkts = () =>
      adapter.sentPackets.filter(
        (p) => p[2] === 0x41 && p[3] === 0x63 && p[4] === 0x00,
      );
    expect(imuSetupPkts().length).toBe(0);

    await completeSteeringHoming(driver, adapter);
    expect(driver.isSteeringReady()).toBe(true);
    expect(imuSetupPkts().length).toBe(0);

    // Entering DRIVING enables IMU once across consecutive speed changes; stopping disables once
    adapter.clearSentPackets();
    await driver.setSpeed(0.5);
    await driver.setSpeed(0.6);
    await flushMicrotasks();
    expect(imuSetupPkts().filter((p) => p[9] === 0x01).length).toBe(1);
    await driver.setSpeed(0);
    await flushMicrotasks();
    expect(imuSetupPkts().filter((p) => p[9] === 0x00).length).toBe(1);

    // Case 1: startDistanceCalibration waits while steerPort streams moving frames from +90 to centerPos (-10)
    await driver.setSteering(1.0);
    adapter.emitMessage(encodePosPacket(0x01, 90));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    adapter.clearSentPackets();
    const driveStartCmds = () =>
      adapter.sentPackets.filter((p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x07);

    const runWait = driver.startDistanceCalibration();
    await flushMicrotasks();
    expect(driveStartCmds().length).toBe(0);
    expect(imuSetupPkts().filter((p) => p[9] === 0x01).length).toBe(1);

    await vi.advanceTimersByTimeAsync(200);
    adapter.emitMessage(encodePosPacket(0x00, 0)); // Keep drive watchdog alive while steering moves
    adapter.emitMessage(encodePosPacket(0x01, 30));
    await vi.advanceTimersByTimeAsync(200);
    adapter.emitMessage(encodePosPacket(0x01, 0));
    expect(driveStartCmds().length).toBe(0);

    await vi.advanceTimersByTimeAsync(150);
    adapter.emitMessage(encodePosPacket(0x01, -10));
    adapter.emitMessage(encodePosPacket(0x00, 0));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flushMicrotasks();
    expect(driveStartCmds().length).toBe(1);

    const targetDeg = computeDistanceCalTargetDeg(75.1, 28 / 36);
    adapter.emitMessage(encodePosPacket(0x00, -targetDeg));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await runWait;
    expect(imuSetupPkts().filter((p) => p[9] === 0x00).length).toBe(1);
    expect(driver.getHeadingDeg()).toBeNull();
    await resetHubCalibration('hub-imu-dedup-steer-wait');

    // Case 2: when steerPort is already settled at centerPos (-10), waits up to 500 ms for IMU before fallback driving
    await completeSteeringHoming(driver, adapter);
    adapter.emitMessage(encodePosPacket(0x01, -10));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);

    adapter.clearSentPackets();
    const runImmediate = driver.startDistanceCalibration();
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(DISTANCE_CAL_IMU_WAIT_MS);
    await flushMicrotasks();
    expect(driveStartCmds().length).toBe(1);
    expect(imuSetupPkts().filter((p) => p[9] === 0x01).length).toBe(1);

    const baseAngle = driver.getDriveTelemetry()?.angleDeg ?? 0;
    adapter.emitMessage(encodePosPacket(0x00, baseAngle - targetDeg));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await runImmediate;
    expect(imuSetupPkts().filter((p) => p[9] === 0x00).length).toBe(1);
    expect(driver.getHeadingDeg()).toBeNull();
  });

  it('caps ordinary command timeouts to remaining watchdog budget while keeping 500 ms for emergency stops', async () => {
    const adapter = new MockHubAdapter('hub-timeouts', 'Buggy');
    const driver = new VehicleDriver(adapter);
    await connectDriver(driver, adapter, 85);

    // 1. Handshake & READY ordinary commands receive full GATT_WRITE_TIMEOUT_MS (500 ms)
    expect(
      adapter.sentCalls
        .filter((c) => c.options?.priority === 'ordinary')
        .every((c) => c.options?.timeoutMs === GATT_WRITE_TIMEOUT_MS),
    ).toBe(true);
    adapter.clearSentPackets();
    await driver.setSpeed(0);
    expect(adapter.sentCalls[0].options?.timeoutMs).toBe(GATT_WRITE_TIMEOUT_MS);

    // 2. While DRIVING with >= 500 ms remaining on 1000 ms watchdog -> capped at 500 ms
    await completeSteeringHoming(driver, adapter);
    await driver.setSpeed(0.6);
    await vi.advanceTimersByTimeAsync(200);
    adapter.clearSentPackets();
    await driver.setSteering(0.2);
    expect(adapter.sentCalls[0].options?.timeoutMs).toBe(GATT_WRITE_TIMEOUT_MS);

    // 3. While DRIVING with < 500 ms remaining (700 ms elapsed without drive feedback -> 300 ms left) -> shortened to 300 ms
    await vi.advanceTimersByTimeAsync(500); // 700 ms total since setSpeed(0.6) armed watchdog
    adapter.clearSentPackets();
    await driver.setSteering(0.4);
    expect(adapter.sentCalls[0].options?.timeoutMs).toBe(300);

    // 4. Emergency stop while < 500 ms watchdog left keeps full 500 ms on BOTH emergency writes (drive brake + steer coast)
    await vi.advanceTimersByTimeAsync(150); // 850 ms elapsed -> 150 ms left
    adapter.clearSentPackets();
    await driver.emergencyStop();
    const estopCalls = adapter.sentCalls.filter((c) => c.options?.priority === 'emergency');
    expect(estopCalls.length).toBe(2);
    expect(estopCalls[0].options?.timeoutMs).toBe(GATT_WRITE_TIMEOUT_MS);
    expect(estopCalls[1].options?.timeoutMs).toBe(GATT_WRITE_TIMEOUT_MS);
    await driver.resetEmergencyStop();

    // 5. Watchdog expiry at 1000 ms triggers emergencyStop keeping full 500 ms on BOTH emergency writes
    await driver.setSpeed(0.5);
    adapter.clearSentPackets();
    await vi.advanceTimersByTimeAsync(WATCHDOG_TIMEOUT_MS);
    await flushMicrotasks();
    expect(driver.getState()).toBe('EMERGENCY_STOP');
    const wdEstopCalls = adapter.sentCalls.filter((c) => c.options?.priority === 'emergency');
    expect(wdEstopCalls.length).toBe(2);
    expect(wdEstopCalls[0].options?.timeoutMs).toBe(GATT_WRITE_TIMEOUT_MS);
    expect(wdEstopCalls[1].options?.timeoutMs).toBe(GATT_WRITE_TIMEOUT_MS);
  });

  it('remembers straight intention after calibration, runs direction-aware rate-limited heading hold, and assists 1m distance calibration', async () => {
    const adapter = new MockHubAdapter('hub-hh-drive', 'Buggy');
    const logger = new DebugLogger({ enabled: true });
    const driver = new VehicleDriver(adapter, logger);
    await connectDriver(driver, adapter, 85);
    expect(driver.isHeadingHoldEnabled()).toBe(true);
    expect(driver.getHeadingHoldStatus()).toBeNull();

    // Complete calibration -> steering bounds [-100, 100], center 0, straight intention initialized
    await completeSteeringHoming(driver, adapter, -100, 100);

    const getSteerTargets = () =>
      adapter.sentPackets
        .filter((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x0d)
        .map((p) => new DataView(p.buffer).getInt32(6, true));

    // Drive forward WITHOUT calling setSteering(0) first; IMU activates on DRIVING entry
    adapter.clearSentPackets();
    await driver.setSpeed(0.6);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));

    // During 300 ms settle window: no hold writes and status stays null
    await vi.advanceTimersByTimeAsync(HEADING_HOLD_SETTLE_MS - 50);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 5, 0, 0));
    expect(getSteerTargets()).toEqual([]);
    expect(driver.getHeadingHoldStatus()).toBeNull();

    // At 300 ms: locks live heading (-5° with imuYawPolarity -1) as reference
    await vi.advanceTimersByTimeAsync(50);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 5, 0, 0));
    expect(driver.getHeadingHoldStatus()).toEqual({
      active: true,
      referenceHeadingDeg: -5,
      errorDeg: 0,
      correctionNorm: 0,
    });
    expect(
      logger.getEntries().some((e) => e.dir === 'state' && e.tag === 'HeadingHold' && e.detail?.includes('engage ref=-5.0° dir=fwd')),
    ).toBe(true);

    // CCW drift (-5 -> -15, raw 5 -> 15) sends positive clockwise steering right (> 0)
    await vi.advanceTimersByTimeAsync(100);
    adapter.emitMessage(encodePosPacket(0x00, -100));
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 15, 0, 0));
    await flushMicrotasks();
    const fwdTargets = getSteerTargets();
    expect(fwdTargets.length).toBe(1);
    expect(fwdTargets[0]).toBeGreaterThan(0);

    // Rate limiting: frame arriving 45 ms (< 100 ms at 10 Hz) later does NOT send even on large drift
    await vi.advanceTimersByTimeAsync(45);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 25, 0, 0));
    await flushMicrotasks();
    expect(getSteerTargets().length).toBe(1);

    // Reversing direction without calling setSteering(0) keeps straight intention, locks new ref after 300 ms, and flips sign
    adapter.clearSentPackets();
    await driver.setSpeed(-0.5);
    await vi.advanceTimersByTimeAsync(HEADING_HOLD_SETTLE_MS);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0)); // ref = 0
    await vi.advanceTimersByTimeAsync(1000 / HEADING_HOLD_MAX_HZ);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 10, 0, 0)); // CCW drift -10° -> rev steers left (< 0)
    await flushMicrotasks();
    const revTargets = getSteerTargets();
    expect(revTargets.length).toBe(1);
    expect(revTargets[0]).toBeLessThan(0);

    // Stopping sends one command back to exact centerPos (0), disables IMU, and logs disengage reason=stopped
    adapter.clearSentPackets();
    await driver.setSpeed(0);
    await flushMicrotasks();
    expect(getSteerTargets()).toEqual([0]);
    expect(driver.getHeadingHoldStatus()).toBeNull();
    expect(driver.getHeadingDeg()).toBeNull();
    expect(
      logger.getEntries().some((e) => e.dir === 'state' && e.tag === 'HeadingHold' && e.detail === 'disengage reason=stopped'),
    ).toBe(true);

    // Manual steering clears straight intention across stop/restart until user centers again
    await driver.setSteering(0.6);
    await driver.setSpeed(0.5);
    await vi.advanceTimersByTimeAsync(HEADING_HOLD_SETTLE_MS + 150);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 20, 0, 0));
    expect(driver.getHeadingHoldStatus()).toBeNull();

    // Stop and restart without re-centering -> still does NOT engage heading hold
    await driver.setSpeed(0);
    await driver.setSpeed(0.5);
    await vi.advanceTimersByTimeAsync(HEADING_HOLD_SETTLE_MS + 150);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 30, 0, 0));
    expect(driver.getHeadingHoldStatus()).toBeNull();

    // Re-centering while driving re-engages heading hold after 300 ms settle
    await driver.setSteering(0);
    await vi.advanceTimersByTimeAsync(HEADING_HOLD_SETTLE_MS);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 30, 0, 0));
    expect(driver.getHeadingHoldStatus()?.referenceHeadingDeg).toBe(-30);
    await driver.setSpeed(0);

    // 1-meter distance calibration runs pre-drive straight trim first (HH off), then engages HH on launch and re-centers on finish
    adapter.emitMessage(encodePosPacket(0x01, 0));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    adapter.clearSentPackets();

    const trimDeg = computeDistanceCalTargetDeg(75.1, 28 / 36, DISTANCE_CAL_TRIM_METERS);
    const speedStartDeg = driver.getDriveTelemetry()?.angleDeg ?? 0;
    adapter.echoSteerGoTos();
    const speedPromise = driver.startDistanceCalibration();
    await flushMicrotasks();
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    await flushMicrotasks();
    // HeadingHold stays off during pre-drive straight-tracking trim
    expect(driver.getHeadingHoldStatus()).toBeNull();
    adapter.emitMessage(encodePosPacket(0x00, speedStartDeg - trimDeg));
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    await vi.advanceTimersByTimeAsync(120);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x00, speedStartDeg));
    await vi.advanceTimersByTimeAsync(120);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flushMicrotasks();

    expect(driver.getHeadingHoldStatus()).toEqual({
      active: true,
      referenceHeadingDeg: 0,
      errorDeg: 0,
      correctionNorm: 0,
    });

    await vi.advanceTimersByTimeAsync(110);
    adapter.emitMessage(encodePosPacket(0x00, speedStartDeg - 50));
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 10, 0, 0));
    await flushMicrotasks();
    expect(getSteerTargets().some((pos) => pos > 0)).toBe(true);

    const speedTargetDeg = computeDistanceCalTargetDeg(75.1, 28 / 36);
    adapter.emitMessage(encodePosPacket(0x00, speedStartDeg - speedTargetDeg));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await speedPromise;
    expect(driver.getHeadingHoldStatus()).toBeNull();
    expect(driver.getHeadingDeg()).toBeNull();
    expect(getSteerTargets()[getSteerTargets().length - 1]).toBe(0);
    await driver.saveDistanceCalibration(1.0);

    // 1-meter distance calibration still engages heading hold after user previously steered off-center
    await driver.setSteering(0.6);
    adapter.emitMessage(encodePosPacket(0x01, 60));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    adapter.clearSentPackets();
    const speedStartDeg2 = driver.getDriveTelemetry()?.angleDeg ?? 0;
    const speedPromise2 = driver.startDistanceCalibration();
    await flushMicrotasks();
    // Centering from 60 and the trim's pre-load/center moves settle on stall detection (the fast
    // echoed jumps read as motion): keep IMU and drive telemetry fresh until the trim roll starts.
    const isDriveSpeedCmd = (p: Uint8Array) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x07;
    for (let i = 0; i < 60 && !adapter.sentPackets.some(isDriveSpeedCmd); i += 1) {
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
      adapter.emitMessage(encodePosPacket(0x00, speedStartDeg2));
      await vi.advanceTimersByTimeAsync(25);
    }
    expect(adapter.sentPackets.some(isDriveSpeedCmd)).toBe(true);
    expect(getSteerTargets().slice(0, 3)).toEqual([0, -10, 0]);
    adapter.emitMessage(encodePosPacket(0x00, speedStartDeg2 - trimDeg));
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    await vi.advanceTimersByTimeAsync(120);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x00, speedStartDeg2));
    await vi.advanceTimersByTimeAsync(120);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flushMicrotasks();

    expect(driver.getHeadingHoldStatus()).toEqual({
      active: true,
      referenceHeadingDeg: 0,
      errorDeg: 0,
      correctionNorm: 0,
    });
    adapter.emitMessage(encodePosPacket(0x00, speedStartDeg2 - speedTargetDeg));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await speedPromise2;
    expect(driver.getHeadingHoldStatus()).toBeNull();
    expect(driver.getHeadingDeg()).toBeNull();
    expect(getSteerTargets()[getSteerTargets().length - 1]).toBe(0);
  });

  it('handles heading-hold exits (stale, disable, diverge, overrides, and in-flight epoch race) without trailing writes', async () => {
    const adapter = new MockHubAdapter('hub-hh-exits', 'Buggy');
    const logger = new DebugLogger({ enabled: true });
    const driver = new VehicleDriver(adapter, logger);
    await connectDriver(driver, adapter, 85);

    await completeSteeringHoming(driver, adapter, -100, 100);

    const getSteerPositions = () =>
      adapter.sentPackets
        .filter((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x0d)
        .map((p) => new DataView(p.buffer).getInt32(6, true));

    let driveAngle = driver.getDriveTelemetry()?.angleDeg ?? 0;
    const engageAndDrift = async () => {
      await driver.setSpeed(0.6);
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
      driveAngle -= 50;
      adapter.emitMessage(encodePosPacket(0x00, driveAngle));
      await vi.advanceTimersByTimeAsync(HEADING_HOLD_SETTLE_MS);
      driveAngle -= 50;
      adapter.emitMessage(encodePosPacket(0x00, driveAngle));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
      await vi.advanceTimersByTimeAsync(110);
      driveAngle -= 30;
      adapter.emitMessage(encodePosPacket(0x00, driveAngle));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 10, 0, 0));
      await flushMicrotasks();
    };

    // 1. Stale IMU (> 300 ms) triggers quiet keepalive poll then disengages and sends one centerPos (0)
    await engageAndDrift();
    adapter.clearSentPackets();
    await vi.advanceTimersByTimeAsync(HEADING_HOLD_IMU_STALE_MS + 1);
    await flushMicrotasks();
    expect(driver.getHeadingHoldStatus()).toBeNull();
    expect(getSteerPositions()).toEqual([0]);
    expect(
      adapter.sentPackets.some((p) => p[2] === 0x21 && p[3] === HUB_IMU_ORIENTATION_PORT),
    ).toBe(true);
    expect(
      logger.getEntries().some((e) => e.dir === 'state' && e.tag === 'HeadingHold' && e.detail === 'disengage reason=stale_imu'),
    ).toBe(true);

    // Regaining fresh IMU while driving re-engages heading hold
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    driveAngle -= 50;
    adapter.emitMessage(encodePosPacket(0x00, driveAngle));
    await vi.advanceTimersByTimeAsync(HEADING_HOLD_SETTLE_MS);
    driveAngle -= 50;
    adapter.emitMessage(encodePosPacket(0x00, driveAngle));
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    expect(driver.getHeadingHoldStatus()).not.toBeNull();

    // 2. Disabling while active disengages, logs disabled, and sends one centerPos (0)
    adapter.clearSentPackets();
    driver.setHeadingHoldEnabled(false);
    await flushMicrotasks();
    expect(driver.isHeadingHoldEnabled()).toBe(false);
    expect(driver.getHeadingHoldStatus()).toBeNull();
    expect(getSteerPositions()).toEqual([0]);
    expect(
      logger.getEntries().some((e) => e.dir === 'state' && e.tag === 'HeadingHold' && e.detail === 'disengage reason=disabled'),
    ).toBe(true);
    driver.setHeadingHoldEnabled(true);
    await driver.setSpeed(0);

    // 3. Runaway diverging error disengages WITHOUT sending centerPos and stays latched until reset/stop
    await engageAndDrift();
    adapter.clearSentPackets();
    await vi.advanceTimersByTimeAsync(110);
    driveAngle -= 30;
    adapter.emitMessage(encodePosPacket(0x00, driveAngle));
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 20, 0, 0));
    await vi.advanceTimersByTimeAsync(110);
    driveAngle -= 30;
    adapter.emitMessage(encodePosPacket(0x00, driveAngle));
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 45, 0, 0));
    await vi.advanceTimersByTimeAsync(110);
    driveAngle -= 30;
    adapter.emitMessage(encodePosPacket(0x00, driveAngle));
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 55, 0, 0));
    await flushMicrotasks();
    expect(driver.getHeadingHoldStatus()).toBeNull();
    expect(
      logger.getEntries().some((e) => e.dir === 'state' && e.tag === 'HeadingHold' && e.detail === 'disengage reason=diverging'),
    ).toBe(true);
    expect(getSteerPositions().includes(0)).toBe(false);

    // Further IMU frames while still driving in same run stay disarmed (diverged latch)
    adapter.clearSentPackets();
    await vi.advanceTimersByTimeAsync(110);
    driveAngle -= 30;
    adapter.emitMessage(encodePosPacket(0x00, driveAngle));
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 60, 0, 0));
    await flushMicrotasks();
    expect(driver.getHeadingHoldStatus()).toBeNull();
    expect(getSteerPositions()).toEqual([]);
    await driver.setSpeed(0);

    // 4. Brake to stop returns steering once to centerPos (0)
    await engageAndDrift();
    adapter.clearSentPackets();
    const brakeDone = driver.brake('full');
    await vi.advanceTimersByTimeAsync(500);
    adapter.emitMessage(encodePosPacket(0x00, driveAngle));
    await vi.advanceTimersByTimeAsync(500);
    expect(await brakeDone).toEqual({ completed: true });
    expect(driver.getHeadingHoldStatus()).toBeNull();
    expect(driver.getHeadingDeg()).toBeNull();
    expect(getSteerPositions()).toEqual([0]);

    // 5. User steering override during in-flight hold write drops stale state and sends no trailing hold write
    await engageAndDrift();
    let releaseInFlight!: () => void;
    let holdHoldWrite = true;
    adapter.sendHandler = async (pkt) => {
      if (holdHoldWrite && pkt[2] === 0x81 && pkt[3] === 0x01 && pkt[5] === 0x0d) {
        holdHoldWrite = false;
        await new Promise<void>((resolve) => {
          releaseInFlight = resolve;
        });
      }
    };
    await vi.advanceTimersByTimeAsync(110);
    driveAngle -= 30;
    adapter.emitMessage(encodePosPacket(0x00, driveAngle));
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 15, 0, 0));
    await flushMicrotasks();

    adapter.clearSentPackets();
    const userSteerPromise = driver.setSteering(-0.8); // -80
    releaseInFlight();
    await userSteerPromise;
    adapter.sendHandler = undefined;
    expect(driver.getHeadingHoldStatus()).toBeNull();
    expect(getSteerPositions()).toEqual([-80]);
    await driver.setSpeed(0);

    // 6. Emergency stop disengages with reason=emergency_stop, writes emergency stops before IMU disable, and clears heading
    await driver.setSteering(0);
    await engageAndDrift();
    adapter.clearSentPackets();
    await driver.emergencyStop();
    await flushMicrotasks();
    expect(driver.getState()).toBe('EMERGENCY_STOP');
    expect(driver.getHeadingHoldStatus()).toBeNull();
    expect(driver.getHeadingDeg()).toBeNull();
    expect(getSteerPositions()).toEqual([]);
    const estopIdx = adapter.sentCalls.findIndex((c) => c.options?.priority === 'emergency');
    const imuDisableIdx = adapter.sentPackets.findIndex(
      (p) => p[2] === 0x41 && p[3] === HUB_IMU_ORIENTATION_PORT && p[9] === 0x00,
    );
    expect(estopIdx).toBe(0);
    expect(imuDisableIdx).toBeGreaterThanOrEqual(2);
    expect(
      logger.getEntries().some((e) => e.dir === 'state' && e.tag === 'HeadingHold' && e.detail === 'disengage reason=emergency_stop'),
    ).toBe(true);
    await driver.resetEmergencyStop();

    // 7. Low battery cutoff disengages with reason=low_battery and zero trailing hold/re-center writes
    await engageAndDrift();
    adapter.clearSentPackets();
    adapter.emitMessage(encodeBatteryPacket(9));
    await flushMicrotasks();
    expect(driver.getState()).toBe('EMERGENCY_STOP');
    expect(driver.getHeadingHoldStatus()).toBeNull();
    expect(driver.getHeadingDeg()).toBeNull();
    expect(getSteerPositions()).toEqual([]);
    expect(
      logger.getEntries().some((e) => e.dir === 'state' && e.tag === 'HeadingHold' && e.detail === 'disengage reason=low_battery'),
    ).toBe(true);
  });

  it('polls quiet IMU orientation at >= 120 ms while driving straight and ignores delayed notifications after E-STOP', async () => {
    const adapter = new MockHubAdapter('hub-imu-poll-keepalive', 'Buggy');
    const driver = new VehicleDriver(adapter);
    await connectDriver(driver, adapter, 90);
    await completeSteeringHoming(driver, adapter, -100, 100);

    let driveAngle = driver.getDriveTelemetry()?.angleDeg ?? 0;
    await driver.setSpeed(0.6);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    driveAngle -= 50;
    adapter.emitMessage(encodePosPacket(0x00, driveAngle));
    await vi.advanceTimersByTimeAsync(HEADING_HOLD_SETTLE_MS);
    driveAngle -= 50;
    adapter.emitMessage(encodePosPacket(0x00, driveAngle));
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    expect(driver.getHeadingHoldStatus()?.referenceHeadingDeg).toBe(0);

    // At +100 ms (< 120 ms quiet): no IMU keepalive poll yet
    adapter.clearSentPackets();
    await vi.advanceTimersByTimeAsync(100);
    await flushMicrotasks();
    expect(
      adapter.sentPackets.some((p) => p[2] === 0x21 && p[3] === HUB_IMU_ORIENTATION_PORT),
    ).toBe(false);

    // At +120 ms (>= 120 ms quiet): dedicated timer sends 0x21 IMU request; steady reply keeps hold alive past 400 ms
    await vi.advanceTimersByTimeAsync(20);
    await flushMicrotasks();
    expect(
      adapter.sentPackets.some((p) => p[2] === 0x21 && p[3] === HUB_IMU_ORIENTATION_PORT),
    ).toBe(true);
    driveAngle -= 50;
    adapter.emitMessage(encodePosPacket(0x00, driveAngle));
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));

    // Second 120 ms quiet interval polls again cleanly and prevents stale_imu past 400 ms total steady driving
    adapter.clearSentPackets();
    await vi.advanceTimersByTimeAsync(120);
    await flushMicrotasks();
    expect(
      adapter.sentPackets.some((p) => p[2] === 0x21 && p[3] === HUB_IMU_ORIENTATION_PORT),
    ).toBe(true);
    driveAngle -= 50;
    adapter.emitMessage(encodePosPacket(0x00, driveAngle));
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    await vi.advanceTimersByTimeAsync(160);
    expect(driver.getHeadingHoldStatus()?.active).toBe(true);

    // Emergency stop sends 2 emergency writes first, queues IMU disable after, and ignores delayed 0x45 frames
    adapter.clearSentPackets();
    await driver.emergencyStop();
    await flushMicrotasks();
    expect(driver.getState()).toBe('EMERGENCY_STOP');
    expect(driver.getHeadingDeg()).toBeNull();
    expect(adapter.sentCalls[0].options?.priority).toBe('emergency');
    expect(adapter.sentCalls[1].options?.priority).toBe('emergency');
    expect(
      adapter.sentPackets.some(
        (p) => p[2] === 0x41 && p[3] === HUB_IMU_ORIENTATION_PORT && p[9] === 0x00,
      ),
    ).toBe(true);

    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 5, 0, 0));
    expect(driver.getHeadingDeg()).toBeNull();
  });

  it('releases steering active hold to passive brake (127) after stall/settle in READY, holds while DRIVING, and cancels on overrides/safety', async () => {
    const adapter = new MockHubAdapter('hub-steer-release', 'Buggy');
    const logger = new DebugLogger({ enabled: true });
    const driver = new VehicleDriver(adapter, logger);
    await connectDriver(driver, adapter, 90);
    await completeSteeringHoming(driver, adapter, -33, 40);

    const getSteerPowerValues = () =>
      adapter.sentPackets
        .filter((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x51)
        .map((p) => new DataView(p.buffer).getInt8(7));

    // 1. Stationary full-left in READY stalling short at -26 deg with +-1 deg chatter releases with StartPower(127) at 250 ms
    adapter.clearSentPackets();
    await driver.setSteering(-1);
    await vi.advanceTimersByTimeAsync(50);
    adapter.emitMessage(encodePosPacket(0x01, -26));
    await vi.advanceTimersByTimeAsync(100);
    adapter.emitMessage(encodePosPacket(0x01, -25));
    await vi.advanceTimersByTimeAsync(100);
    adapter.emitMessage(encodePosPacket(0x01, -26));
    expect(getSteerPowerValues()).toEqual([]);

    await vi.advanceTimersByTimeAsync(50);
    await flushMicrotasks();
    expect(getSteerPowerValues()).toEqual([STEER_RELEASE_POWER]);
    expect(
      logger.getEntries().some((e) => e.dir === 'state' && e.tag === 'steer:release' && e.detail === 'power=127'),
    ).toBe(true);

    // 2. Manual steering in DRIVING keeps active hold (no passive-brake release)
    await driver.setSpeed(0.5);
    let driveDeg = driver.getDriveTelemetry()?.angleDeg ?? 0;
    const feedDrive = async () => {
      driveDeg -= 40;
      adapter.emitMessage(encodePosPacket(0x00, driveDeg));
    };

    adapter.clearSentPackets();
    await driver.setSteering(0.8);
    await vi.advanceTimersByTimeAsync(100);
    await feedDrive();
    adapter.emitMessage(encodePosPacket(0x01, 30));
    await vi.advanceTimersByTimeAsync(STEER_STALL_SETTLE_MS - 25);
    await feedDrive();
    expect(getSteerPowerValues()).toEqual([]);
    await vi.advanceTimersByTimeAsync(25);
    await flushMicrotasks();
    expect(driver.getState()).toBe('DRIVING');
    expect(getSteerPowerValues()).toEqual([]);

    // Mid-turn setSpeed(0) transitions DRIVING -> READY and arms a fresh 250 ms settle release
    adapter.clearSentPackets();
    await driver.setSteering(-0.7);
    await vi.advanceTimersByTimeAsync(100);
    await driver.setSpeed(0);
    expect(driver.getState()).toBe('READY');
    await vi.advanceTimersByTimeAsync(150);
    await flushMicrotasks();
    expect(getSteerPowerValues()).toEqual([]);
    await vi.advanceTimersByTimeAsync(100);
    await flushMicrotasks();
    expect(getSteerPowerValues()).toEqual([STEER_RELEASE_POWER]);

    // 3. Rapid overlapping setSteering cancels earlier settle watcher and emits only once for latest command
    adapter.clearSentPackets();
    await driver.setSteering(-0.5);
    await vi.advanceTimersByTimeAsync(200);
    await driver.setSteering(0.5);
    await vi.advanceTimersByTimeAsync(100);
    expect(getSteerPowerValues()).toEqual([]);
    await vi.advanceTimersByTimeAsync(150);
    await flushMicrotasks();
    expect(getSteerPowerValues()).toEqual([STEER_RELEASE_POWER]);

    // 4. Active Heading Hold does NOT trigger passive-brake release, while post-stop recenter DOES settle & release
    await driver.setSteering(0);
    await vi.advanceTimersByTimeAsync(STEER_STALL_SETTLE_MS);
    await driver.setSpeed(0.6);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    await vi.advanceTimersByTimeAsync(HEADING_HOLD_SETTLE_MS);
    await feedDrive();
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    expect(driver.getHeadingHoldStatus()?.active).toBe(true);

    adapter.clearSentPackets();
    await vi.advanceTimersByTimeAsync(STEER_STALL_SETTLE_MS + 100);
    await feedDrive();
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    expect(getSteerPowerValues()).toEqual([]);

    await driver.setSpeed(0);
    await flushMicrotasks();
    expect(driver.getHeadingHoldStatus()).toBeNull();
    await vi.advanceTimersByTimeAsync(STEER_STALL_SETTLE_MS);
    await flushMicrotasks();
    expect(getSteerPowerValues()).toEqual([STEER_RELEASE_POWER]);

    // 5. E-STOP, calibration, and disconnect cancel pending steer release without trailing 127 write
    adapter.clearSentPackets();
    await driver.setSteering(0.6);
    await vi.advanceTimersByTimeAsync(100);
    await driver.emergencyStop();
    await vi.advanceTimersByTimeAsync(STEER_STALL_SETTLE_MS + 50);
    expect(getSteerPowerValues()).toEqual([0]);
    await driver.resetEmergencyStop();

    adapter.clearSentPackets();
    await driver.setSteering(-0.6);
    await vi.advanceTimersByTimeAsync(100);
    const calRun = driver.runSteeringCalibration();
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_STALL_SETTLE_MS + 50);
    expect(getSteerPowerValues()).toEqual([]);
    // Complete calibration cleanly before testing disconnect cancellation
    const calStart = driver.getDriveTelemetry()?.angleDeg ?? 0;
    adapter.emitMessage(encodePosPacket(0x00, calStart - 40));
    adapter.emitMessage(encodePosPacket(0x01, -33));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x00, calStart));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x00, calStart - 40));
    adapter.emitMessage(encodePosPacket(0x01, 40));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x00, calStart));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x01, 4));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flushMicrotasks();
    await calRun;

    adapter.clearSentPackets();
    await driver.setSteering(0.6);
    await vi.advanceTimersByTimeAsync(100);
    await driver.disconnect();
    await vi.advanceTimersByTimeAsync(STEER_STALL_SETTLE_MS + 50);
    expect(getSteerPowerValues()).toEqual([0]);
  });

  it('runs pre-drive straight-tracking trim before 1m distance calibration, commits confirmed center, and keeps heading hold off until 1m drive', async () => {
    const adapter = new MockHubAdapter('hub-trim-hh', 'Buggy');
    const logger = new DebugLogger({ enabled: true });
    const driver = new VehicleDriver(adapter, logger);

    const connectP = driver.connect();
    await flushMicrotasks();
    adapter.emitMessage(new Uint8Array([0x07, 0x00, 0x04, 0x63, 0x01, 0x3b, 0x00]));
    await flushMicrotasks();
    adapter.emitMessage(encodeBatteryPacket(90));
    await connectP;

    await completeSteeringHoming(driver, adapter, -110, 90);
    expect(driver.getLastSteeringCalibrationResult()).toEqual({
      leftLimit: -110,
      rightLimit: 90,
      centerPos: -10,
    });
    driver.setHeadingHoldEnabled(false);

    const trimDeg = computeDistanceCalTargetDeg(75.1, 28 / 36, DISTANCE_CAL_TRIM_METERS);
    const distanceTargetDeg = computeDistanceCalTargetDeg(75.1, 28 / 36);
    const baseAngle = driver.getDriveTelemetry()?.angleDeg ?? 0;

    adapter.emitMessage(encodePosPacket(0x01, -10));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    adapter.clearSentPackets();

    adapter.echoSteerGoTos();
    const distPromise = driver.startDistanceCalibration();
    await flushMicrotasks();
    // Initial IMU arrives within 500 ms -> enters trim with HeadingHold still disengaged
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    await flushMicrotasks();
    expect(driver.getHeadingHoldStatus()).toBeNull();

    // Toggling heading hold ON while trimming still keeps HeadingHold disengaged during pre-drive passes
    driver.setHeadingHoldEnabled(true);
    expect(driver.getHeadingHoldStatus()).toBeNull();

    // Pass 1 (at homed -10): drifts +12° clockwise (raw -12 for imuYawPolarity=-1) -> reverses -> adjusts center to -14
    adapter.emitMessage(encodePosPacket(0x00, baseAngle - trimDeg));
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -12, 0, 0));
    await vi.advanceTimersByTimeAsync(120);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -12, 0, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x00, baseAngle));
    await vi.advanceTimersByTimeAsync(120);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -12, 0, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flushMicrotasks();
    expect(driver.getHeadingHoldStatus()).toBeNull();

    // Pass 2 (steer positioned to -14): drifts +1° (raw -13 -> headingDeg +13) -> confirms straight & reverses to baseAngle
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -12, 0, 0));
    adapter.emitMessage(encodePosPacket(0x01, -14));
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x00, baseAngle - trimDeg));
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -13, 0, 0));
    await vi.advanceTimersByTimeAsync(120);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -13, 0, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x00, baseAngle));
    await vi.advanceTimersByTimeAsync(120);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -13, 0, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flushMicrotasks();

    // Session center updated to -14, DistanceCal logged, and HeadingHold now engages for the 1m drive
    expect(driver.getLastSteeringCalibrationResult()).toEqual({
      leftLimit: -110,
      rightLimit: 90,
      centerPos: -14,
    });
    expect(
      logger
        .getEntries()
        .some((e) => e.tag === 'DistanceCal' && /trim confirmed center=-14/.test(e.detail ?? '')),
    ).toBe(true);
    expect(driver.getHeadingHoldStatus()).toEqual({
      active: true,
      referenceHeadingDeg: 13,
      errorDeg: 0,
      correctionNorm: 0,
    });
    expect(driver.getDistanceCalibrationWarning()).toBeNull();

    // Complete 1.0 m drive; disengage re-centers steering to confirmed -14
    adapter.clearSentPackets();
    adapter.emitMessage(encodePosPacket(0x00, baseAngle - distanceTargetDeg));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await distPromise;

    expect(driver.getHeadingHoldStatus()).toBeNull();
    const steerGoTos = adapter.sentPackets
      .filter((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x0d)
      .map((p) => new DataView(p.buffer).getInt32(6, true));
    expect(steerGoTos[steerGoTos.length - 1]).toBe(-14);

    await driver.saveDistanceCalibration(1.0);
    expect(driver.getState()).toBe('READY');
    // Subsequent setSteering(0) also uses trimmed center -14
    adapter.clearSentPackets();
    await driver.setSteering(0);
    const centerPkt = adapter.sentPackets.find((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x0d);
    expect(centerPkt ? new DataView(centerPkt.buffer).getInt32(6, true) : null).toBe(-14);
  });

  it('keeps homed center on trim non-convergence, emits dismissible fallback warning without IMU, and aborts wait/trim on safety events', async () => {
    // 1. Trim non-convergence leaves centerPos unchanged and skips 1m drive
    const adapter = new MockHubAdapter('hub-trim-abort', 'Buggy');
    const logger = new DebugLogger({ enabled: true });
    const driver = new VehicleDriver(adapter, logger);
    const connectP = driver.connect();
    await flushMicrotasks();
    adapter.emitMessage(new Uint8Array([0x07, 0x00, 0x04, 0x63, 0x01, 0x3b, 0x00]));
    await flushMicrotasks();
    adapter.emitMessage(encodeBatteryPacket(90));
    await connectP;

    await completeSteeringHoming(driver, adapter, -110, 90);
    adapter.emitMessage(encodePosPacket(0x01, -10));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);

    const trimDeg = computeDistanceCalTargetDeg(75.1, 28 / 36, DISTANCE_CAL_TRIM_METERS);
    const targetDeg = computeDistanceCalTargetDeg(75.1, 28 / 36);
    let driveAngle = driver.getDriveTelemetry()?.angleDeg ?? 0;

    adapter.clearSentPackets();
    adapter.echoSteerGoTos();
    const failRun = driver.startDistanceCalibration();
    const failAssert = expect(failRun).rejects.toThrow(/5 passes/i);
    await flushMicrotasks();
    let expectedCenter = -10;
    let totalRawYaw = 0;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, totalRawYaw, 0, 0));
      adapter.emitMessage(encodePosPacket(0x01, expectedCenter));
      await flushMicrotasks();
      adapter.emitMessage(encodePosPacket(0x00, driveAngle - trimDeg));
      totalRawYaw -= 5; // +5 deg heading clockwise with imuYawPolarity=-1
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, totalRawYaw, 0, 0));
      await vi.advanceTimersByTimeAsync(120);
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, totalRawYaw, 0, 0));
      await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
      await flushMicrotasks();
      adapter.emitMessage(encodePosPacket(0x00, driveAngle));
      await vi.advanceTimersByTimeAsync(120);
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, totalRawYaw, 0, 0));
      await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
      await flushMicrotasks();
      expectedCenter -= 2; // round(-5 * 0.35)
    }
    await failAssert;
    expect(driver.getState()).toBe('READY');
    expect(driver.getLastSteeringCalibrationResult()?.centerPos).toBe(-10);
    // 1.0 m drive speed (40%) was never sent
    expect(
      adapter.sentPackets.some(
        (p) =>
          p[2] === 0x81 &&
          p[3] === 0x00 &&
          p[5] === 0x07 &&
          Math.abs(new DataView(p.buffer).getInt8(6)) === DISTANCE_CAL_DRIVE_SPEED,
      ),
    ).toBe(false);

    // 2. Missing IMU falls back after 500 ms with warning + DistanceCal log, dismissed explicitly or on save/reset/disconnect
    const fallbackRun1 = driver.startDistanceCalibration();
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(DISTANCE_CAL_IMU_WAIT_MS);
    await flushMicrotasks();
    expect(driver.getDistanceCalibrationWarning()).toMatch(/unavailable/i);
    expect(
      logger.getEntries().some((e) => e.tag === 'DistanceCal' && /unavailable/i.test(e.detail ?? '')),
    ).toBe(true);
    driveAngle = driver.getDriveTelemetry()?.angleDeg ?? driveAngle;
    adapter.emitMessage(encodePosPacket(0x00, driveAngle - targetDeg));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await fallbackRun1;
    expect(driver.getDistanceCalibrationWarning()).toMatch(/unavailable/i);
    driver.clearDistanceCalibrationWarning();
    expect(driver.getDistanceCalibrationWarning()).toBeNull();
    await driver.saveDistanceCalibration(1.0);

    // Also clears on saveDistanceCalibration (keeps warning when save rejects) and on reset/disconnect
    const fallbackRun2 = driver.startDistanceCalibration();
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(DISTANCE_CAL_IMU_WAIT_MS);
    await flushMicrotasks();
    expect(driver.getDistanceCalibrationWarning()).not.toBeNull();
    driveAngle = driver.getDriveTelemetry()?.angleDeg ?? driveAngle;
    adapter.emitMessage(encodePosPacket(0x00, driveAngle - targetDeg));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await fallbackRun2;
    await expect(driver.saveDistanceCalibration(-1)).rejects.toThrow();
    expect(driver.getDistanceCalibrationWarning()).not.toBeNull();
    await driver.saveDistanceCalibration(1.0);
    expect(driver.getDistanceCalibrationWarning()).toBeNull();

    // 3. Aborts cleanly during 500 ms IMU wait (E-STOP, low battery, disconnect) and mid-trim (epoch/low battery)
    const waitEstopRun = driver.startDistanceCalibration();
    const waitEstopAssert = expect(waitEstopRun).rejects.toThrow(/aborted/i);
    await flushMicrotasks();
    await driver.emergencyStop();
    await waitEstopAssert;
    expect(driver.getState()).toBe('EMERGENCY_STOP');
    await driver.resetEmergencyStop();

    await completeSteeringHoming(driver, adapter, -110, 90);
    adapter.emitMessage(encodePosPacket(0x01, -10));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);

    // Mid-trim low-battery cutoff (< 10%) aborts without starting 1m drive
    const midTrimLowBatt = driver.startDistanceCalibration();
    const midTrimLowBattAssert = expect(midTrimLowBatt).rejects.toThrow(/aborted/i);
    await flushMicrotasks();
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    await flushMicrotasks();
    adapter.emitMessage(encodeBatteryPacket(5));
    await midTrimLowBattAssert;
    expect(driver.getState()).toBe('EMERGENCY_STOP');

    await driver.disconnect();
    expect(driver.getDistanceCalibrationWarning()).toBeNull();
  });
});

describe('VehicleDriver chemistry-aware battery estimation', () => {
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

  it('subscribes pack voltage with the tightened 10-raw delta', () => {
    expect(HUB_VOLTAGE_DELTA_RAW).toBe(10);
  });

  it('falls back to raw hub 0x06 before the first voltage reading arrives', async () => {
    const adapter = new MockHubAdapter('hub-bat-1', 'Buggy');
    const driver = new VehicleDriver(adapter);
    await connectDriver(driver, adapter, 85);

    expect(driver.getBatteryPct()).toBe(85);
    expect(driver.getHubBatteryPct()).toBe(85);
    expect(driver.getVoltageMv()).toBeNull();
  });

  it('exposes curved percentage, live voltage, and raw hub reading independently', async () => {
    const adapter = new MockHubAdapter('hub-bat-2', 'Buggy');
    const driver = new VehicleDriver(adapter);
    await connectDriver(driver, adapter, 100);

    adapter.emitMessage(encodeVoltagePacket(7630));
    expect(driver.getHubBatteryPct()).toBe(100);
    expect(Math.abs((driver.getVoltageMv() ?? 0) - 7630)).toBeLessThanOrEqual(3);
    expect(driver.getBatteryPct()).toBe(50);
  });

  it('smooths idle voltage samples with an EMA (alpha 0.25)', async () => {
    const adapter = new MockHubAdapter('hub-bat-ema', 'Buggy');
    const driver = new VehicleDriver(adapter);
    await connectDriver(driver, adapter, 100);

    adapter.emitMessage(encodeVoltagePacket(9000));
    expect(driver.getBatteryPct()).toBe(100);
    // 9000 -> 7000 sample: EMA = 9000 + 0.25 * (7000 - 9000) = 8500 mV -> 1416.7 mV/cell -> ~87% alkaline
    adapter.emitMessage(encodeVoltagePacket(7000));
    expect(driver.getVoltageMv()).toBeLessThan(7010);
    expect(driver.getBatteryPct()).toBeGreaterThanOrEqual(86);
    expect(driver.getBatteryPct()).toBeLessThanOrEqual(88);
  });

  it('ignores motor-load voltage sag for battery percentage and cutoff while driving', async () => {
    const adapter = new MockHubAdapter('hub-bat-sag', 'Buggy');
    const driver = new VehicleDriver(adapter);
    await connectDriver(driver, adapter, 100);
    adapter.emitMessage(encodeVoltagePacket(7800));
    const idlePct = driver.getBatteryPct();
    expect(idlePct).toBeGreaterThan(50);

    await driver.setSpeed(0.5);
    expect(driver.getState()).toBe('DRIVING');
    adapter.emitMessage(encodeVoltagePacket(6200));
    await flushMicrotasks();

    expect(Math.abs((driver.getVoltageMv() ?? 0) - 6200)).toBeLessThanOrEqual(3);
    expect(driver.getBatteryPct()).toBe(idlePct);
    expect(driver.isLowBatteryCutoff()).toBe(false);
    expect(driver.getState()).toBe('DRIVING');

    // A new idle reading in READY updates the resting estimate again
    await driver.setSpeed(0);
    expect(driver.getState()).toBe('READY');
    adapter.emitMessage(encodeVoltagePacket(7600));
    expect(driver.getBatteryPct()).not.toBe(idlePct);
  });

  it('latches low-battery cutoff when idle voltage maps under 10% on the active curve', async () => {
    const adapter = new MockHubAdapter('hub-bat-low', 'Buggy');
    const driver = new VehicleDriver(adapter);
    await connectDriver(driver, adapter, 100);

    adapter.emitMessage(encodeVoltagePacket(6000)); // alkaline 1000 mV/cell -> ~6%
    await flushMicrotasks();
    expect(driver.getBatteryPct()).toBeLessThan(10);
    expect(driver.isLowBatteryCutoff()).toBe(true);
    expect(driver.getState()).toBe('EMERGENCY_STOP');
    await expect(driver.resetEmergencyStop()).rejects.toThrow(/battery/i);
    // Raw hub 0x06 cannot override the curve once an idle voltage exists
    adapter.emitMessage(encodeBatteryPacket(100));
    expect(driver.isLowBatteryCutoff()).toBe(true);
  });

  it('re-evaluates cutoff immediately when switching chemistry from alkaline to nimh', async () => {
    const adapter = new MockHubAdapter('hub-bat-chem', 'Buggy');
    const driver = new VehicleDriver(adapter);
    await connectDriver(driver, adapter, 100);

    adapter.emitMessage(encodeVoltagePacket(6800));
    expect(driver.getHubProfile()?.batteryType).toBe('alkaline');
    expect(driver.getBatteryPct()).toBeGreaterThanOrEqual(18);
    expect(driver.isLowBatteryCutoff()).toBe(false);
    expect(driver.getState()).toBe('READY');

    await updateHubParameters('hub-bat-chem', { batteryType: 'nimh' });
    await driver.refreshHubProfile();
    await flushMicrotasks();

    expect(driver.getBatteryPct()).toBe(4);
    expect(driver.isLowBatteryCutoff()).toBe(true);
    expect(driver.getState()).toBe('EMERGENCY_STOP');
  });

  it('uses the stored nimh chemistry for the connect-time cutoff check', async () => {
    const adapter = new MockHubAdapter('hub-bat-nimh', 'Buggy');
    await getOrCreateHubProfile('hub-bat-nimh', 'Buggy');
    await updateHubParameters('hub-bat-nimh', { batteryType: 'nimh' });
    const driver = new VehicleDriver(adapter);

    const p = driver.connect();
    await flushMicrotasks();
    adapter.emitMessage(encodeVoltagePacket(6800)); // alkaline ~19%, nimh ~4%
    adapter.emitMessage(encodeBatteryPacket(100));
    await p;

    expect(driver.getBatteryPct()).toBe(4);
    expect(driver.isLowBatteryCutoff()).toBe(true);
    expect(driver.getState()).toBe('EMERGENCY_STOP');
  });
});

describe('VehicleDriver autonomous U-turn (runUTurn)', () => {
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

  const TICK = 25;

  const isMotorPacket = (p: Uint8Array) => p[2] === 0x81;
  const steerTargets = (adapter: MockHubAdapter) =>
    adapter.sentPackets
      .filter((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x0d)
      .map((p) => new DataView(p.buffer).getInt32(6, true));
  const driveSpeeds = (adapter: MockHubAdapter) =>
    adapter.sentPackets
      .filter((p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x07)
      .map((p) => ({ pct: new DataView(p.buffer).getInt8(6), useProfile: p[8] }));
  const driveBrakeHolds = (adapter: MockHubAdapter) =>
    adapter.sentPackets.filter((p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x51 && p[7] === 127);

  async function setupReady(hubId: string, logger?: DebugLogger) {
    const adapter = new MockHubAdapter(hubId, 'Buggy');
    const driver = new VehicleDriver(adapter, logger);
    await connectDriver(driver, adapter, 85);
    await completeSteeringHoming(driver, adapter, -100, 100);
    // Let the post-homing steering release fire before the test starts
    await vi.advanceTimersByTimeAsync(2000);
    const sim = { angle: driver.getDriveTelemetry()?.angleDeg ?? 0, raw: 0 };
    const step = async (ms: number, fn?: (s: typeof sim) => void) => {
      for (let t = 0; t < ms; t += TICK) {
        fn?.(sim);
        if (adapter.isConnected()) {
          adapter.emitMessage(encodePosPacket(0x00, sim.angle));
          adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, sim.raw, 0, 0));
        }
        await vi.advanceTimersByTimeAsync(TICK);
      }
    };
    return { adapter, driver, sim, step };
  }

  async function startUTurn(
    ctx: Awaited<ReturnType<typeof setupReady>>,
    direction: 'left' | 'right',
  ) {
    ctx.adapter.clearSentPackets();
    const p = ctx.driver.runUTurn(direction);
    await flushMicrotasks();
    // On-demand IMU subscription: first fresh heading frame unblocks the start
    ctx.adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, ctx.sim.raw, 0, 0));
    await flushMicrotasks();
    return { p };
  }

  it('rejects without Ready state, calibrated steering, or live heading before moving any motor', async () => {
    const adapter = new MockHubAdapter('hub-ut-pre', 'Buggy');
    const driver = new VehicleDriver(adapter);
    await expect(driver.runUTurn('left')).rejects.toThrow(/DISCONNECTED/);

    await connectDriver(driver, adapter, 85);
    adapter.clearSentPackets();
    await expect(driver.runUTurn('left')).rejects.toThrow(/steering/i);
    expect(adapter.sentPackets.some(isMotorPacket)).toBe(false);
    await expect(driver.runUTurn('up' as 'left')).rejects.toThrow(/direction/i);

    await completeSteeringHoming(driver, adapter, -100, 100);
    await vi.advanceTimersByTimeAsync(2000);

    // No orientation frame arrives within the IMU wait -> reject, unsubscribe, stay Ready
    adapter.clearSentPackets();
    const noImu = driver.runUTurn('left');
    expect(driver.isManeuverActive()).toBe(true);
    const noImuExpect = expect(noImu).rejects.toThrow(/heading/i);
    await vi.advanceTimersByTimeAsync(UTURN_IMU_WAIT_MS + 50);
    await noImuExpect;
    expect(adapter.sentPackets.some(isMotorPacket)).toBe(false);
    expect(driver.getState()).toBe('READY');
    expect(driver.isManeuverActive()).toBe(false);
    expect(driver.getHeadingDeg()).toBeNull();

    // Driving -> reject
    await driver.setSpeed(0.3);
    await expect(driver.runUTurn('left')).rejects.toThrow(/DRIVING/);
    await driver.setSpeed(0);

    // Emergency Stop -> reject
    await driver.emergencyStop();
    await expect(driver.runUTurn('right')).rejects.toThrow(/EMERGENCY_STOP/);
    expect(driver.getState()).toBe('EMERGENCY_STOP');
  });

  it('completes a single-arc left U-turn in DRIVING, keeps heading hold off, then brakes, centers, and returns to Ready', async () => {
    const logger = new DebugLogger({ enabled: true });
    const ctx = await setupReady('hub-ut-arc', logger);
    const { adapter, driver, step } = ctx;
    const { p } = await startUTurn(ctx, 'left');

    expect(driver.getState()).toBe('DRIVING');
    expect(driver.isManeuverActive()).toBe(true);
    expect(steerTargets(adapter)).toEqual([-100]);

    await step(UTURN_STEER_SETTLE_MS + TICK);
    // Low-speed crisp leg: no acceleration profile, forward (drivePolarity -1 => negative pct)
    expect(driveSpeeds(adapter)).toEqual([{ pct: -20, useProfile: 0 }]);

    // Heading hold re-enable toggle mid-maneuver must not engage or write steering
    driver.setHeadingHoldEnabled(false);
    driver.setHeadingHoldEnabled(true);

    // Counter-clockwise: heading = -raw, so raw rises; forward travel = falling encoder angle
    await step(3000, (s) => {
      s.raw = Math.min(175, s.raw + 3);
      s.angle -= 4;
    });

    const result = await p;
    expect(result).toMatchObject({ completed: true, reason: 'target_reached', direction: 'left', legsUsed: 1 });
    expect(result.turnedDeg).toBeGreaterThanOrEqual(172);
    expect(driver.getHeadingHoldStatus()).toBeNull();
    expect(steerTargets(adapter)).toEqual([-100, 0]);
    expect(driveBrakeHolds(adapter).length).toBe(1);
    expect(driver.getState()).toBe('READY');
    expect(driver.isManeuverActive()).toBe(false);
    expect(driver.getHeadingDeg()).toBeNull();
    expect(
      logger.getEntries().some((e) => e.tag === 'UTurn' && e.detail?.includes('target_reached')),
    ).toBe(true);
  });

  it('bypasses generic drive-stall stop on a wall contact and reverses into a 2-leg K-turn', async () => {
    const ctx = await setupReady('hub-ut-kturn');
    const { adapter, driver, step } = ctx;
    const { p } = await startUTurn(ctx, 'left');
    await step(UTURN_STEER_SETTLE_MS + TICK);

    await step(1000, (s) => {
      s.raw = Math.min(95, s.raw + 4);
      s.angle -= 4;
    });
    // Wall: encoder chatters ±1° around a fixed angle
    const wall = ctx.sim.angle;
    let flip = 1;
    await step(UTURN_STALL_WINDOW_MS + 100, (s) => {
      flip = -flip;
      s.angle = wall + flip;
    });
    expect(driver.isBlocked()).toBe(false);
    expect(driver.getState()).toBe('DRIVING');
    expect(steerTargets(adapter)).toEqual([-100, 100]);

    await step(UTURN_STEER_SETTLE_MS + TICK);
    expect(driveSpeeds(adapter).at(-1)).toEqual({ pct: 20, useProfile: 0 });

    await step(2000, (s) => {
      s.raw = Math.min(175, s.raw + 4);
      s.angle += 4; // reversing
    });
    const result = await p;
    expect(result).toMatchObject({ completed: true, reason: 'target_reached', legsUsed: 2 });
    expect(driver.isBlocked()).toBe(false);
    expect(driver.getState()).toBe('READY');
    expect(steerTargets(adapter)).toEqual([-100, 100, 0]);
  });

  it.each(['setSpeed', 'setSteering', 'brake'] as const)(
    'teleop %s preempts an active U-turn immediately with zero stale maneuver packets',
    async (command) => {
      const ctx = await setupReady(`hub-ut-${command}`);
      const { adapter, driver, step } = ctx;
      const { p } = await startUTurn(ctx, 'right');
      await step(UTURN_STEER_SETTLE_MS + TICK);
      await step(300, (s) => {
        s.raw -= 2;
        s.angle -= 4;
      });
      expect(driver.isManeuverActive()).toBe(true);

      adapter.clearSentPackets();
      if (command === 'setSpeed') {
        await driver.setSpeed(0.5);
      } else if (command === 'setSteering') {
        await driver.setSteering(0.2);
      } else {
        void driver.brake('full');
      }
      expect(driver.isManeuverActive()).toBe(false);
      const result = await p;
      expect(result).toMatchObject({ completed: false, reason: 'aborted', direction: 'right' });

      await step(UTURN_LEG_TIMEOUT_MS + 1000, (s) => {
        s.angle -= command === 'brake' ? 0 : 4;
      });
      // No maneuver-only packets: no profile-less leg StartSpeed, no full-lock or recenter GoTo
      expect(driveSpeeds(adapter).some((d) => d.useProfile === 0 && Math.abs(d.pct) === 20)).toBe(false);
      expect(steerTargets(adapter).some((t) => t === 100 || t === -100)).toBe(false);
      if (command === 'setSpeed') {
        expect(driveSpeeds(adapter)[0]).toEqual({ pct: expect.any(Number), useProfile: LWP_USE_PROFILE_BOTH });
        expect(driver.getState()).toBe('DRIVING');
        await driver.setSpeed(0);
      } else if (command === 'setSteering') {
        expect(steerTargets(adapter)).toEqual([20]);
        expect(driver.getState()).toBe('DRIVING');
        await driver.setSpeed(0);
      } else {
        expect(driver.getState()).toBe('READY');
      }
      expect(driver.getState()).toBe('READY');
    },
  );

  it('returns to Ready when manual steering preempts while stopped between legs', async () => {
    const ctx = await setupReady('hub-ut-steer-stopped');
    const { driver, step } = ctx;
    const { p } = await startUTurn(ctx, 'left');
    // Still in the steering settle window: drive not started
    await step(100);
    await driver.setSteering(0);
    expect((await p).reason).toBe('aborted');
    expect(driver.getState()).toBe('READY');
  });

  it.each(['emergencyStop', 'disconnect', 'lowBattery', 'watchdog'] as const)(
    '%s aborts an active U-turn and preserves the fault state without later commands',
    async (event) => {
      const ctx = await setupReady(`hub-ut-${event}`);
      const { adapter, driver, step } = ctx;
      const { p } = await startUTurn(ctx, 'left');
      await step(UTURN_STEER_SETTLE_MS + TICK);
      await step(200, (s) => {
        s.raw += 2;
        s.angle -= 4;
      });

      if (event === 'emergencyStop') {
        void driver.emergencyStop();
      } else if (event === 'disconnect') {
        adapter.simulateUnexpectedDisconnect();
      } else if (event === 'lowBattery') {
        adapter.emitMessage(encodeBatteryPacket(5));
      } else {
        // Telemetry silence: no drive frames until the watchdog fires
        await vi.advanceTimersByTimeAsync(WATCHDOG_TIMEOUT_MS + 100);
      }
      await flushMicrotasks();
      const result = await p;
      expect(result.reason).toBe('aborted');
      expect(driver.isManeuverActive()).toBe(false);
      const expectedState = event === 'disconnect' ? 'DISCONNECTED' : 'EMERGENCY_STOP';
      expect(driver.getState()).toBe(expectedState);

      const motorOrdinaryAfter = () =>
        adapter.sentCalls.filter((c) => isMotorPacket(c.packet) && c.options?.priority !== 'emergency').length;
      const before = motorOrdinaryAfter();
      await step(UTURN_LEG_TIMEOUT_MS, (s) => {
        s.raw += 2;
      });
      expect(motorOrdinaryAfter()).toBe(before);
      expect(driver.getState()).toBe(expectedState);
    },
  );
});

describe('VehicleDriver steering target hold (issue #57)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-20T12:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const getSteerGoToTargets = (adapter: MockHubAdapter) =>
    adapter.sentPackets
      .filter((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x0d)
      .map((p) => new DataView(p.buffer).getInt32(6, true));

  const getSteerPowers = (adapter: MockHubAdapter) =>
    adapter.sentPackets
      .filter((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x51)
      .map((p) => new DataView(p.buffer).getInt8(7));

  async function setupCalibratedDriver(leftLimit = -27, rightLimit = 45) {
    const adapter = new MockHubAdapter('hub-steer-hold', 'Buggy');
    const logger = new DebugLogger({ enabled: true });
    const driver = new VehicleDriver(adapter, logger);
    await connectDriver(driver, adapter, 90);
    await completeSteeringHoming(driver, adapter, leftLimit, rightLimit);
    return { adapter, logger, driver };
  }

  it('re-sends a parked 2-deg steering miss when driving starts, without overshoot-and-return', async () => {
    const { adapter, logger, driver } = await setupCalibratedDriver(-27, 45);
    // centerPos = 9, -0.5 -> -9 (test 2-deg miss at -11)
    adapter.clearSentPackets();
    await driver.setSteering(-0.5);
    expect(getSteerGoToTargets(adapter)).toEqual([-9]);

    adapter.emitMessage(encodePosPacket(0x01, -11));
    await vi.advanceTimersByTimeAsync(STEER_STALL_SETTLE_MS);
    await flushMicrotasks();
    expect(getSteerPowers(adapter)).toEqual([STEER_RELEASE_POWER]);

    adapter.clearSentPackets();
    await driver.setSpeed(0.5);
    await flushMicrotasks();
    expect(driver.getState()).toBe('DRIVING');
    expect(getSteerGoToTargets(adapter)).toEqual([-9]);
    expect(
      logger.getEntries().some((e) => e.dir === 'state' && e.tag === 'steer:correct' && e.detail === 'target=-9 at=-11'),
    ).toBe(true);
  });

  it('re-sends a parked steering stall (+27 held at 8) once driving starts', async () => {
    const { adapter, driver } = await setupCalibratedDriver(-27, 45);
    adapter.clearSentPackets();
    await driver.setSteering(0.5);
    expect(getSteerGoToTargets(adapter)).toEqual([27]);

    adapter.emitMessage(encodePosPacket(0x01, 8));
    await vi.advanceTimersByTimeAsync(STEER_STALL_SETTLE_MS);
    await flushMicrotasks();
    expect(getSteerPowers(adapter)).toEqual([STEER_RELEASE_POWER]);

    adapter.clearSentPackets();
    await driver.setSpeed(0.5);
    await flushMicrotasks();
    expect(getSteerGoToTargets(adapter)).toEqual([27]);
  });

  it('does not re-send when measured steering is within +-1 deg of target', async () => {
    const { adapter, driver } = await setupCalibratedDriver(-27, 45);
    await driver.setSteering(-0.5); // target -9
    adapter.emitMessage(encodePosPacket(0x01, -9));
    await driver.setSpeed(0.5);
    await vi.advanceTimersByTimeAsync(STEER_CORRECTION_MIN_INTERVAL_MS);

    adapter.clearSentPackets();
    for (const angle of [-8, -9, -10]) {
      adapter.emitMessage(encodePosPacket(0x01, angle));
      await vi.advanceTimersByTimeAsync(STEER_CORRECTION_MIN_INTERVAL_MS);
    }
    await flushMicrotasks();
    expect(getSteerGoToTargets(adapter)).toEqual([]);
    expect(getSteerPowers(adapter)).toEqual([]);
  });

  it('re-sends target on 3-deg drift while driving and rate-limits corrections to 150 ms', async () => {
    const { adapter, driver } = await setupCalibratedDriver(-27, 45);
    await driver.setSteering(0.5); // target 27
    adapter.emitMessage(encodePosPacket(0x01, 27));
    await driver.setSpeed(0.5);
    await vi.advanceTimersByTimeAsync(STEER_CORRECTION_MIN_INTERVAL_MS);

    adapter.clearSentPackets();
    adapter.emitMessage(encodePosPacket(0x01, 24)); // 3 deg off -> fires
    await vi.advanceTimersByTimeAsync(50);
    adapter.emitMessage(encodePosPacket(0x01, 24)); // within 150 ms -> suppressed
    await vi.advanceTimersByTimeAsync(50);
    adapter.emitMessage(encodePosPacket(0x01, 23)); // within 150 ms -> suppressed
    await flushMicrotasks();
    expect(getSteerGoToTargets(adapter)).toEqual([27]);

    await vi.advanceTimersByTimeAsync(50); // total 150 ms elapsed
    adapter.emitMessage(encodePosPacket(0x01, 23)); // allowed again
    await flushMicrotasks();
    expect(getSteerGoToTargets(adapter)).toEqual([27, 27]);
    expect(getSteerPowers(adapter)).toEqual([]);
  });

  it('does not interrupt steering actively moving toward target, and re-sends once stalled off target', async () => {
    const { adapter, driver } = await setupCalibratedDriver(-27, 45);
    await driver.setSteering(0.5); // target 27
    adapter.emitMessage(encodePosPacket(0x01, 8));
    await driver.setSpeed(0.5);
    await vi.advanceTimersByTimeAsync(STEER_CORRECTION_MIN_INTERVAL_MS);

    // Moving steadily closer toward 27 (8 -> 12 -> 17 -> 23) does not trigger mid-travel interrupts
    adapter.clearSentPackets();
    for (const angle of [12, 17, 23]) {
      await vi.advanceTimersByTimeAsync(STEER_CORRECTION_MIN_INTERVAL_MS);
      adapter.emitMessage(encodePosPacket(0x01, angle));
    }
    await flushMicrotasks();
    expect(getSteerGoToTargets(adapter)).toEqual([]);

    // Stall at 23 for >= 150 ms -> re-send fires
    await vi.advanceTimersByTimeAsync(STEER_CORRECTION_MIN_INTERVAL_MS);
    adapter.emitMessage(encodePosPacket(0x01, 23));
    await flushMicrotasks();
    expect(getSteerGoToTargets(adapter)).toEqual([27]);
  });

  it('pauses steer:correct while heading hold is engaged so it never competes with heading hold', async () => {
    const { adapter, driver } = await setupCalibratedDriver(-36, 44); // centerPos = 4
    let driveDeg = driver.getDriveTelemetry()?.angleDeg ?? 0;
    await driver.setSpeed(0.6);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));

    for (let i = 0; i < 7; i += 1) {
      await vi.advanceTimersByTimeAsync(45);
      driveDeg -= 38;
      adapter.emitMessage(encodePosPacket(0x00, driveDeg));
      adapter.emitMessage(encodePosPacket(0x01, 4));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    }
    expect(driver.getHeadingHoldStatus()?.active).toBe(true);

    // Yaw drift causes heading hold to write a non-center target
    adapter.clearSentPackets();
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 6, 0, 0));
    await flushMicrotasks();
    const hhTargets = getSteerGoToTargets(adapter);
    expect(hhTargets.length).toBe(1);
    expect(hhTargets[0]).not.toBe(4);

    // Even after 150 ms with wheel stuck at centerPos (4), steer:correct stays silent while heading hold owns steering
    adapter.clearSentPackets();
    await vi.advanceTimersByTimeAsync(STEER_CORRECTION_MIN_INTERVAL_MS + 50);
    adapter.emitMessage(encodePosPacket(0x01, 4));
    await flushMicrotasks();
    expect(getSteerGoToTargets(adapter)).toEqual([]);
  });

  it('resumes passive-brake release after clean stop returns from DRIVING to READY', async () => {
    const { adapter, driver } = await setupCalibratedDriver(-27, 45);
    await driver.setSpeed(0.5);
    await driver.setSteering(0.5);
    adapter.emitMessage(encodePosPacket(0x01, 20));
    await vi.advanceTimersByTimeAsync(STEER_STALL_SETTLE_MS + 100);
    await flushMicrotasks();
    expect(getSteerPowers(adapter)).toEqual([]);

    adapter.clearSentPackets();
    await driver.setSpeed(0);
    expect(driver.getState()).toBe('READY');
    await vi.advanceTimersByTimeAsync(STEER_STALL_SETTLE_MS);
    await flushMicrotasks();
    expect(getSteerPowers(adapter)).toEqual([STEER_RELEASE_POWER]);
  });

  it('sends no steering corrections in READY, CALIBRATING, EMERGENCY_STOP, low-battery cutoff, or after calibration reset', async () => {
    const { adapter, driver } = await setupCalibratedDriver(-27, 45);
    await driver.setSteering(0.5); // target 27
    await vi.advanceTimersByTimeAsync(STEER_STALL_SETTLE_MS);

    // READY
    adapter.clearSentPackets();
    adapter.emitMessage(encodePosPacket(0x01, 5));
    await vi.advanceTimersByTimeAsync(STEER_CORRECTION_MIN_INTERVAL_MS + 50);
    await flushMicrotasks();
    expect(getSteerGoToTargets(adapter)).toEqual([]);

    // EMERGENCY_STOP
    await driver.emergencyStop();
    adapter.clearSentPackets();
    adapter.emitMessage(encodePosPacket(0x01, 5));
    await vi.advanceTimersByTimeAsync(STEER_CORRECTION_MIN_INTERVAL_MS + 50);
    await flushMicrotasks();
    expect(getSteerGoToTargets(adapter)).toEqual([]);
    await driver.resetEmergencyStop();

    // Calibration reset clears remembered target -> re-entering DRIVING sends no stale GoTo
    await driver.refreshHubProfile();
    await completeSteeringHoming(driver, adapter, -27, 45);
    adapter.clearSentPackets();
    adapter.emitMessage(encodePosPacket(0x01, 5));
    await driver.setSpeed(0.5);
    await vi.advanceTimersByTimeAsync(STEER_CORRECTION_MIN_INTERVAL_MS + 50);
    await flushMicrotasks();
    expect(getSteerGoToTargets(adapter)).toEqual([]);

    // Low-battery cutoff stops corrections immediately
    await driver.setSteering(0.5);
    adapter.emitMessage(encodePosPacket(0x01, 5));
    await vi.advanceTimersByTimeAsync(STEER_CORRECTION_MIN_INTERVAL_MS);
    adapter.emitMessage(encodeBatteryPacket(5));
    await flushMicrotasks();
    expect(driver.getState()).toBe('EMERGENCY_STOP');
    adapter.clearSentPackets();
    adapter.emitMessage(encodePosPacket(0x01, 5));
    await vi.advanceTimersByTimeAsync(STEER_CORRECTION_MIN_INTERVAL_MS + 50);
    await flushMicrotasks();
    expect(getSteerGoToTargets(adapter)).toEqual([]);

    // Disconnect clears session/target cleanly
    await driver.disconnect();
    adapter.clearSentPackets();
    adapter.emitMessage(encodePosPacket(0x01, 5));
    await vi.advanceTimersByTimeAsync(STEER_CORRECTION_MIN_INTERVAL_MS + 50);
    await flushMicrotasks();
    expect(getSteerGoToTargets(adapter)).toEqual([]);
  });

  it('sends no steering corrections while CALIBRATING', async () => {
    const { adapter, driver } = await setupCalibratedDriver(-27, 45);
    await driver.setSteering(0.5); // target 27
    await vi.advanceTimersByTimeAsync(STEER_STALL_SETTLE_MS);

    const calPromise = driver.runSteeringCalibration();
    await flushMicrotasks();
    expect(driver.getState()).toBe('CALIBRATING');
    adapter.clearSentPackets();
    adapter.emitMessage(encodePosPacket(0x01, 5));
    await vi.advanceTimersByTimeAsync(STEER_CORRECTION_MIN_INTERVAL_MS + 50);
    await flushMicrotasks();
    expect(getSteerGoToTargets(adapter)).toEqual([]);

    await driver.emergencyStop();
    await expect(calPromise).rejects.toThrow();
  });

  it('gates lagging-steering heading-hold pull-backs while allowing stronger, large pull-back, reversal, and caught-up updates', async () => {
    const adapter = new MockHubAdapter('hub-hh-lag-guard', 'Buggy');
    const driver = new VehicleDriver(adapter);
    await connectDriver(driver, adapter, 85);
    await completeSteeringHoming(driver, adapter, -40, 40); // centerPos = 0

    const getSteerPackets = () =>
      adapter.sentPackets.filter((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x0d);
    const getTargets = () => getSteerPackets().map((p) => new DataView(p.buffer).getInt32(6, true));

    let driveDeg = driver.getDriveTelemetry()?.angleDeg ?? 0;
    const emitStep = async (ms: number, rawYaw: number, steerDeg?: number) => {
      await vi.advanceTimersByTimeAsync(ms);
      driveDeg += 80;
      adapter.emitMessage(encodePosPacket(0x00, driveDeg));
      if (steerDeg !== undefined) {
        adapter.emitMessage(encodePosPacket(0x01, steerDeg));
      }
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, rawYaw, 0, 0));
      await flushMicrotasks();
    };

    // Start reverse drive and lock ref = 5° (rawYaw = -5 with imuYawPolarity = -1)
    await driver.setSpeed(-0.6);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -5, 0, 0));
    await vi.advanceTimersByTimeAsync(HEADING_HOLD_SETTLE_MS);
    adapter.emitMessage(encodePosPacket(0x01, 0));
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -5, 0, 0));
    await flushMicrotasks();
    expect(driver.getHeadingHoldStatus()?.referenceHeadingDeg).toBe(5);

    // Warm up drive telemetry so getCurrentSpeedMps() exceeds HEADING_HOLD_MIN_SPEED_MPS from step 1
    adapter.emitMessage(encodePosPacket(0x00, driveDeg));

    // 1. Build non-saturated negative targets with wheels stalled at -4° -> sends -6 then -11 with STEER_MAX_POWER=100
    adapter.clearSentPackets();
    await emitStep(100, -3, -4); // heading=+3, err=+2 -> tgt=-6
    await emitStep(100, -1, -4); // heading=+1, err=+4 -> tgt=-11
    expect(getTargets()).toEqual([-6, -11]);
    expect(getSteerPackets()[0][11]).toBe(STEER_MAX_POWER);

    // 2. Lag = -7 (|lag| > 4°): small 5° same-direction pull-back (-11 -> -6) is SKIPPED
    adapter.clearSentPackets();
    await emitStep(100, -2, -4); // heading=+2, err=+3 -> computed tgt=-6 (pull-back = 5 < 6)
    expect(getTargets()).toEqual([]);

    // 3. Lag > 4° with a STRONGER correction further away from -4° (-11 -> -20) SENDS immediately
    await emitStep(100, 5, -4); // heading=-5, err=+10 -> tgt=-20
    expect(getTargets()).toEqual([-20]);

    // 4. Lag = -16 (> 4°): LARGE same-direction pull-back of 6° (-20 -> -14) SENDS immediately
    adapter.clearSentPackets();
    await emitStep(100, 2, -4); // heading=-2, err=+7 -> tgt=-14 (pull-back = 6 >= 6)
    expect(getTargets()).toEqual([-14]);

    // 5. Reversal across current wheel angle (-4°) SENDS immediately even while lag > 4°
    adapter.clearSentPackets();
    await emitStep(100, -10, -4); // heading=+10, err=-5 -> tgt=+20 (crosses -4°)
    expect(getTargets()).toEqual([20]);

    // 6. Caught up within <= 4° (actual=18 vs lastSent=20 -> lag=2): small pull-back < 6° SENDS normally
    adapter.clearSentPackets();
    await emitStep(100, -9, 18); // heading=+9, err=-4 -> small positive pull-back (< 6°)
    const caughtUp = getTargets();
    expect(caughtUp.length).toBe(1);
    expect(caughtUp[0]).toBeLessThan(20);
    expect(20 - caughtUp[0]).toBeLessThan(6);
  });

  it('subscribes 0x61 accelerometer only during manual DRIVING (not READY, CALIBRATING, or U-turn), polls every 120 ms, and excludes it from motor watchdogs', async () => {
    const adapter = new MockHubAdapter('hub-accel-lifecycle', 'Buggy');
    const driver = new VehicleDriver(adapter);

    // Passive 0x0039 discovery during connect stays unsubscribed in READY
    const connectP = driver.connect();
    await flushMicrotasks();
    adapter.emitMessage(
      new Uint8Array([
        0x07,
        0x00,
        0x04,
        HUB_IMU_ACCEL_PORT,
        0x01,
        HUB_IMU_ACCEL_IO_TYPE_ID & 0xff,
        (HUB_IMU_ACCEL_IO_TYPE_ID >> 8) & 0xff,
      ]),
    );
    await flushMicrotasks();
    adapter.emitMessage(encodeBatteryPacket(90));
    await connectP;

    const accelSetups = () =>
      adapter.sentPackets.filter((p) => p[2] === 0x41 && p[3] === HUB_IMU_ACCEL_PORT && p[4] === 0x00);
    const accelPolls = () =>
      adapter.sentPackets.filter((p) => p[2] === 0x21 && p[3] === HUB_IMU_ACCEL_PORT);

    expect(accelSetups().length).toBe(0);
    expect(accelPolls().length).toBe(0);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ACCEL_PORT, HUB_IMU_ACCEL_LSB_PER_G, 0, 0));
    expect(driver.getImuAccelTelemetry()).toBeNull();

    // Steering homing & distance calibration keep 0x61 unsubscribed
    adapter.clearSentPackets();
    await completeSteeringHoming(driver, adapter, -40, 40);
    expect(accelSetups().length).toBe(0);
    expect(accelPolls().length).toBe(0);

    const distRun = driver.startDistanceCalibration();
    await flushMicrotasks();
    expect(accelSetups().length).toBe(0);
    await vi.advanceTimersByTimeAsync(DISTANCE_CAL_IMU_WAIT_MS);
    await flushMicrotasks();
    const startDeg = driver.getDriveTelemetry()?.angleDeg ?? 0;
    adapter.emitMessage(encodePosPacket(0x00, startDeg - computeDistanceCalTargetDeg(75.1, 28 / 36)));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await distRun;
    expect(accelSetups().length).toBe(0);

    // Autonomous U-turn keeps 0x61 unsubscribed
    adapter.clearSentPackets();
    const uTurnPromise = driver.runUTurn('left');
    await flushMicrotasks();
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    await flushMicrotasks();
    expect(driver.getState()).toBe('DRIVING');
    expect(accelSetups().length).toBe(0);
    await driver.setSpeed(0);
    await uTurnPromise;
    expect(driver.getState()).toBe('READY');

    // Manual DRIVING subscribes once with delta=40 + immediate poll
    adapter.clearSentPackets();
    await driver.setSpeed(0.5);
    await driver.setSpeed(0.6);
    await flushMicrotasks();
    const enablePkts = accelSetups().filter((p) => p[9] === 0x01);
    expect(enablePkts.length).toBe(1);
    expect(new DataView(enablePkts[0].buffer).getUint32(5, true)).toBe(HUB_IMU_ACCEL_DELTA_RAW);
    expect(accelPolls().length).toBe(1);

    adapter.emitMessage(encodeImuPacket(HUB_IMU_ACCEL_PORT, 4096, 0, 0));
    expect(driver.getImuAccelTelemetry()?.accelMps2Tuple[0]).toBeCloseTo(STANDARD_GRAVITY_MPS2, 5);

    // Quiet interval keepalive polls at 120 ms (not at 100 ms)
    adapter.clearSentPackets();
    await vi.advanceTimersByTimeAsync(100);
    await flushMicrotasks();
    expect(accelPolls().length).toBe(0);
    await vi.advanceTimersByTimeAsync(20);
    await flushMicrotasks();
    expect(accelPolls().length).toBe(1);

    // Accelerometer packets never feed the drive motor watchdog (fires EMERGENCY_STOP at 1000 ms)
    let driveDeg = driver.getDriveTelemetry()?.angleDeg ?? 0;
    adapter.emitMessage(encodePosPacket(0x00, driveDeg));
    for (let i = 0; i < 6; i += 1) {
      await vi.advanceTimersByTimeAsync(180);
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ACCEL_PORT, 100, 0, 4096));
    }
    await flushMicrotasks();
    expect(driver.getState()).toBe('EMERGENCY_STOP');
    expect(driver.getImuAccelTelemetry()).toBeNull();
    await driver.resetEmergencyStop();

    // Emergency stop sends emergency motor stops BEFORE ordinary 0x61 disable packet
    await driver.setSpeed(0.5);
    await flushMicrotasks();
    driveDeg = driver.getDriveTelemetry()?.angleDeg ?? 0;
    adapter.emitMessage(encodePosPacket(0x00, driveDeg));
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ACCEL_PORT, 50, 0, 4096));
    expect(driver.getImuAccelTelemetry()).not.toBeNull();
    adapter.clearSentPackets();
    await driver.emergencyStop();
    await flushMicrotasks();
    expect(adapter.sentCalls[0].options?.priority).toBe('emergency');
    expect(adapter.sentCalls[1].options?.priority).toBe('emergency');
    expect(accelSetups().filter((p) => p[9] === 0x00).length).toBe(1);
    expect(driver.getImuAccelTelemetry()).toBeNull();
    await driver.resetEmergencyStop();

    // setSpeed(0) unsubscribes and clears accel telemetry
    await driver.setSpeed(0.5);
    await flushMicrotasks();
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ACCEL_PORT, 200, 0, 4096));
    adapter.clearSentPackets();
    await driver.setSpeed(0);
    await flushMicrotasks();
    expect(accelSetups().filter((p) => p[9] === 0x00).length).toBe(1);
    expect(driver.getImuAccelTelemetry()).toBeNull();

    // disconnect clears accel telemetry cleanly
    await driver.setSpeed(0.5);
    await flushMicrotasks();
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ACCEL_PORT, 200, 0, 4096));
    await driver.disconnect();
    expect(driver.getImuAccelTelemetry()).toBeNull();
  });

  it('wires kinematic stall inputs into DriveStallMonitor and logs encoder_lock, turn_slip, launch_slip, and impact_slip reasons', async () => {
    const adapter = new MockHubAdapter('hub-kinematic-reasons', 'Buggy');
    const logger = new DebugLogger({ enabled: true });
    const driver = new VehicleDriver(adapter, logger);
    await connectDriver(driver, adapter, 90);
    await completeSteeringHoming(driver, adapter, -40, 40); // centerPos = 0

    const gRaw = (mps2: number) => Math.round((mps2 / STANDARD_GRAVITY_MPS2) * HUB_IMU_ACCEL_LSB_PER_G);
    const gFwdRaw = (pitchDeg: number) =>
      gRaw(-Math.sin((pitchDeg * Math.PI) / 180) * STANDARD_GRAVITY_MPS2);
    const lastStallDetail = () => {
      const entries = logger.getEntries().filter((e) => e.dir === 'state' && e.tag === 'drive:stall');
      return entries[entries.length - 1]?.detail ?? '';
    };

    // 1. Early post-launch encoder_lock before full 2000 ms grace expires
    let driveDeg = driver.getDriveTelemetry()?.angleDeg ?? 0;
    await driver.setSpeed(0.45);
    await flushMicrotasks();
    for (let i = 0; i < 4; i += 1) {
      await vi.advanceTimersByTimeAsync(50);
      driveDeg -= 30;
      adapter.emitMessage(encodePosPacket(0x00, driveDeg));
    }
    expect(driver.getCurrentSpeedMps()).toBeGreaterThan(0.08);
    // Lock wheels immediately (zero-delta snaps at >= 150 ms, then sustains 400 ms)
    await vi.advanceTimersByTimeAsync(160);
    adapter.emitMessage(encodePosPacket(0x00, driveDeg));
    await vi.advanceTimersByTimeAsync(200);
    adapter.emitMessage(encodePosPacket(0x00, driveDeg));
    await vi.advanceTimersByTimeAsync(210);
    adapter.emitMessage(encodePosPacket(0x00, driveDeg));
    expect(driver.getState()).toBe('READY');
    expect(driver.isBlocked()).toBe(true);
    expect(lastStallDetail()).toContain('reason=encoder_lock');

    // 2. Manual turn_slip
    await driver.setSteering(0.6); // +24 deg
    await driver.setSpeed(0.45);
    await flushMicrotasks();
    for (let i = 0; i < 16; i += 1) {
      await vi.advanceTimersByTimeAsync(75);
      driveDeg -= 40;
      adapter.emitMessage(encodePosPacket(0x01, 24));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 7, 0));
      adapter.emitMessage(encodePosPacket(0x00, driveDeg));
      if (driver.isBlocked()) break;
    }
    expect(driver.getState()).toBe('READY');
    expect(driver.isBlocked()).toBe(true);
    expect(driver.getImuAccelTelemetry()).toBeNull();
    expect(lastStallDetail()).toContain('reason=turn_slip');

    // 3. Pinned straight launch_slip
    await driver.setSteering(0);
    await driver.setSpeed(0.5);
    await flushMicrotasks();
    for (let i = 0; i < 20; i += 1) {
      await vi.advanceTimersByTimeAsync(75);
      driveDeg -= 45;
      adapter.emitMessage(encodePosPacket(0x01, 0));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 7, 0));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ACCEL_PORT, gFwdRaw(7), 0, HUB_IMU_ACCEL_LSB_PER_G));
      adapter.emitMessage(encodePosPacket(0x00, driveDeg));
      if (driver.isBlocked()) break;
    }
    expect(driver.getState()).toBe('READY');
    expect(driver.isBlocked()).toBe(true);
    expect(lastStallDetail()).toContain('reason=launch_slip');

    // 4. Straight-on cruise impact_slip
    await driver.setSteering(0);
    await driver.setSpeed(0.5);
    await flushMicrotasks();
    for (let i = 0; i < 8; i += 1) {
      await vi.advanceTimersByTimeAsync(80);
      driveDeg -= 45;
      const aLin = i < 4 ? 0.9 : 0;
      adapter.emitMessage(encodePosPacket(0x01, 0));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 7, 0));
      adapter.emitMessage(
        encodeImuPacket(HUB_IMU_ACCEL_PORT, gFwdRaw(7) + gRaw(aLin), 0, HUB_IMU_ACCEL_LSB_PER_G),
      );
      adapter.emitMessage(encodePosPacket(0x00, driveDeg));
    }
    expect(driver.getState()).toBe('DRIVING');
    for (let i = 0; i < 10; i += 1) {
      await vi.advanceTimersByTimeAsync(80);
      driveDeg -= 45;
      const aLin = i === 0 ? -3.0 : 0;
      adapter.emitMessage(encodePosPacket(0x01, 0));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 7, 0));
      adapter.emitMessage(
        encodeImuPacket(HUB_IMU_ACCEL_PORT, gFwdRaw(7) + gRaw(aLin), 0, HUB_IMU_ACCEL_LSB_PER_G),
      );
      adapter.emitMessage(encodePosPacket(0x00, driveDeg));
      if (driver.isBlocked()) break;
    }
    expect(driver.getState()).toBe('READY');
    expect(driver.isBlocked()).toBe(true);
    expect(driver.getBlockedDirection()).toBe('forward');
    expect(lastStallDetail()).toContain('reason=impact_slip');
  });

  it('tracks forward/reverse blockedDirection and clears it on speed, brake, maneuver, E-STOP, and disconnect', async () => {
    const adapter = new MockHubAdapter('hub-blocked-dir', 'Buggy');
    const driver = new VehicleDriver(adapter);
    await connectDriver(driver, adapter, 90);
    await completeSteeringHoming(driver, adapter, -45, 45);
    expect(driver.getBlockedDirection()).toBeNull();

    const triggerEncoderStall = async () => {
      const pos = driver.getDriveTelemetry()?.angleDeg ?? 0;
      const totalTicks = Math.ceil((DRIVE_STALL_GRACE_MS + DRIVE_STALL_WINDOW_MS) / 100) + 3;
      for (let i = 0; i < totalTicks; i += 1) {
        await vi.advanceTimersByTimeAsync(100);
        adapter.emitMessage(encodePosPacket(0x00, pos));
        if (driver.isBlocked()) break;
      }
      await flushMicrotasks();
    };

    // Forward stall (wheel speed stays 0)
    await driver.setSpeed(0.5);
    await flushMicrotasks();
    await triggerEncoderStall();
    expect(driver.isBlocked()).toBe(true);
    expect(driver.getBlockedDirection()).toBe('forward');

    // Cleared by brake
    await driver.brake('full');
    expect(driver.isBlocked()).toBe(false);
    expect(driver.getBlockedDirection()).toBeNull();

    // Reverse stall
    await driver.setSpeed(-0.5);
    await flushMicrotasks();
    await triggerEncoderStall();
    expect(driver.isBlocked()).toBe(true);
    expect(driver.getBlockedDirection()).toBe('reverse');

    // Cleared by starting a recovery maneuver
    const recP = driver.runRecoveryManeuver('forward_left_90');
    await flushMicrotasks();
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    await flushMicrotasks();
    expect(driver.isBlocked()).toBe(false);
    expect(driver.getBlockedDirection()).toBeNull();

    // Preempted cleanly by E-STOP
    await driver.emergencyStop();
    const aborted = await recP;
    expect(aborted.completed).toBe(false);
    expect(aborted.reason).toBe('aborted');
    expect(driver.getState()).toBe('EMERGENCY_STOP');
    expect(driver.getBlockedDirection()).toBeNull();

    // Resume, stall again, clear by disconnect
    await driver.resetEmergencyStop();
    await driver.setSpeed(0.5);
    await flushMicrotasks();
    await triggerEncoderStall();
    expect(driver.getBlockedDirection()).toBe('forward');
    await driver.disconnect();
    expect(driver.getBlockedDirection()).toBeNull();
  });

  it('validates and executes reverse_uturn_180, reverse_left_90, and reverse_right_90 recovery maneuvers', async () => {
    const adapter = new MockHubAdapter('hub-recovery-drv', 'Buggy');
    const driver = new VehicleDriver(adapter);
    await expect(driver.runRecoveryManeuver('reverse_left_90')).rejects.toThrow(/DISCONNECTED/i);
    await connectDriver(driver, adapter, 90);
    await completeSteeringHoming(driver, adapter, -45, 45);
    await expect(
      driver.runRecoveryManeuver('invalid_kind' as Parameters<typeof driver.runRecoveryManeuver>[0]),
    ).rejects.toThrow(/invalid/i);

    const runOne = async (
      kind: 'reverse_left_90' | 'reverse_right_90' | 'reverse_uturn_180',
      turnDeg: number,
      sign: -1 | 1,
    ) => {
      const p = driver.runRecoveryManeuver(kind);
      await flushMicrotasks();
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
      await flushMicrotasks();
      // Reverse clearance settle + travel 0.25m (~250+ deg on drive encoder)
      await vi.advanceTimersByTimeAsync(UTURN_STEER_SETTLE_MS);
      let driveDeg = driver.getDriveTelemetry()?.angleDeg ?? 0;
      for (let i = 0; i < 15; i += 1) {
        driveDeg += 40; // reverse = positive raw delta on 42124 (polarity -1)
        adapter.emitMessage(encodePosPacket(0x00, driveDeg));
        await vi.advanceTimersByTimeAsync(25);
      }
      await vi.advanceTimersByTimeAsync(UTURN_STEER_SETTLE_MS);
      let rawYaw = 0;
      for (let i = 0; i < 80; i += 1) {
        // heading = -rawYaw for 42124; to turn left (heading negative), rawYaw increases
        rawYaw += sign === -1 ? 3 : -3;
        driveDeg -= 10;
        adapter.emitMessage(encodePosPacket(0x00, driveDeg));
        adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, rawYaw, 0, 0));
        await vi.advanceTimersByTimeAsync(25);
        if (Math.abs(rawYaw) >= turnDeg + 4) break;
      }
      const res = await p;
      expect(res).toMatchObject({ completed: true, reason: 'target_reached', kind });
    };

    await runOne('reverse_left_90', 84, -1);
    await runOne('reverse_right_90', 84, 1);
    await runOne('reverse_uturn_180', 172, -1);
  });

  it('supersedes an in-flight setSpeed write when brake(full) runs and ends in READY with StartPower(127) hold', async () => {
    const { adapter, driver } = await setupCalibratedDriver(-27, 45);
    let releaseSpeedWrite!: () => void;
    const speedWritePending = new Promise<void>((resolve) => {
      releaseSpeedWrite = resolve;
    });

    let blockedFirst = false;
    adapter.sendHandler = async (packet) => {
      // Delay the first StartSpeed packet (0x81, drivePort, ..., 0x07)
      if (!blockedFirst && packet[2] === 0x81 && packet[5] === 0x07) {
        blockedFirst = true;
        await speedWritePending;
      }
    };

    const speedPromise = driver.setSpeed(0.5);
    await flushMicrotasks();

    // While setSpeed write is still in flight, user holds brake -> full stop
    const brakePromise = driver.brake('full');
    await flushMicrotasks();

    releaseSpeedWrite();
    await speedPromise;
    const brakeResult = await brakePromise;

    expect(brakeResult.completed).toBe(true);
    expect(driver.getState()).toBe('READY');
    // Confirm electrical brake hold (StartPower 127 = 0x7f) was sent on drive port 0x00
    const hasHold = adapter.sentPackets.some(
      (p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x51 && p[6] === 0x00 && p[7] === 127,
    );
    expect(hasHold).toBe(true);
  });

  it('suppresses competing steer:correct while a manual setSteering write is in flight', async () => {
    const { adapter, driver } = await setupCalibratedDriver(-27, 45);
    await driver.setSteering(0.5); // target 27
    await driver.setSpeed(0.5);
    await vi.advanceTimersByTimeAsync(STEER_CORRECTION_MIN_INTERVAL_MS + 50);

    let releaseSteerWrite!: () => void;
    adapter.sendHandler = async (packet) => {
      if (packet[2] === 0x81 && packet[3] === 0x01 && packet[5] === 0x0d) {
        await new Promise<void>((resolve) => {
          releaseSteerWrite = resolve;
        });
      }
    };

    adapter.clearSentPackets();
    const steerPromise = driver.setSteering(-0.5); // target -9 (in flight)
    await flushMicrotasks();

    // Incoming steer encoder reading lagging far off target must NOT queue a competing steer:correct
    adapter.emitMessage(encodePosPacket(0x01, 20));
    await vi.advanceTimersByTimeAsync(STEER_CORRECTION_MIN_INTERVAL_MS + 50);
    await flushMicrotasks();
    expect(getSteerGoToTargets(adapter)).toEqual([-9]);

    releaseSteerWrite();
    await steerPromise;
  });

  it('exposes live getTargetSpeedMps and notifies subscribers on setSpeed, brake, and maneuver legs', async () => {
    const { adapter, driver } = await setupCalibratedDriver(-45, 45);
    const seenTargets: number[] = [];
    driver.subscribe(() => {
      seenTargets.push(driver.getTargetSpeedMps());
    });

    expect(driver.getTargetSpeedMps()).toBe(0);
    await driver.setSpeed(0.4);
    expect(driver.getTargetSpeedMps()).toBeCloseTo(0.4, 5);
    expect(seenTargets).toContain(0.4);

    // Progressive full brake drops target speed to 0 and notifies
    const brakePromise = driver.brake('full');
    await vi.advanceTimersByTimeAsync(900);
    await brakePromise;
    expect(driver.getTargetSpeedMps()).toBe(0);
    expect(seenTargets[seenTargets.length - 1]).toBe(0);

    // Autonomous U-turn updates target speed and notifies subscribers
    seenTargets.length = 0;
    const uTurnPromise = driver.runUTurn('left');
    await flushMicrotasks();
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(UTURN_STEER_SETTLE_MS + 50);
    await flushMicrotasks();
    expect(seenTargets.some((t) => t > 0)).toBe(true);

    // Abort cleanly to finish test
    await driver.emergencyStop();
    await uTurnPromise;
    expect(driver.getTargetSpeedMps()).toBe(0);
  });

  it('exposes calibrated getCurrentSteerNorm tracking live steering motor telemetry and clamping limits', async () => {
    const adapter = new MockHubAdapter('hub-steer-norm', 'Buggy');
    const driver = new VehicleDriver(adapter);
    expect(driver.getCurrentSteerNorm()).toBe(0);

    const { driver: calDriver, adapter: calAdapter } = await setupCalibratedDriver(-90, 90);
    // Calibration ended at center 0°
    expect(calDriver.getCurrentSteerNorm()).toBe(0);

    // Mid right (+45° -> +0.5), full left (-90° -> -1), beyond right (+120° -> clamped +1)
    calAdapter.emitMessage(encodePosPacket(0x01, 45));
    expect(calDriver.getCurrentSteerNorm()).toBeCloseTo(0.5, 4);

    calAdapter.emitMessage(encodePosPacket(0x01, -90));
    expect(calDriver.getCurrentSteerNorm()).toBeCloseTo(-1, 4);

    calAdapter.emitMessage(encodePosPacket(0x01, 120));
    expect(calDriver.getCurrentSteerNorm()).toBe(1);

    await calDriver.disconnect();
    expect(calDriver.getCurrentSteerNorm()).toBe(0);
  });

  it('exposes calibrated getTargetSteerNorm tracking commanded steering independent of encoder lag', async () => {
    const adapter = new MockHubAdapter('hub-steer-target', 'Buggy');
    const driver = new VehicleDriver(adapter);
    expect(driver.getTargetSteerNorm()).toBe(0);

    const { driver: calDriver } = await setupCalibratedDriver(-90, 90);
    expect(calDriver.getTargetSteerNorm()).toBe(0);

    await calDriver.setSteering(0.5);
    expect(calDriver.getTargetSteerNorm()).toBeCloseTo(0.5, 4);
    expect(calDriver.getCurrentSteerNorm()).toBe(0);

    await calDriver.setSteering(-1);
    expect(calDriver.getTargetSteerNorm()).toBe(-1);
    expect(calDriver.getCurrentSteerNorm()).toBe(0);

    await calDriver.disconnect();
    expect(calDriver.getTargetSteerNorm()).toBe(0);
  });
});
