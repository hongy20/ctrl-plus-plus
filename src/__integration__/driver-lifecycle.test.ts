import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  BRAKE_FULL_STOP_DURATION_MS,
  BRAKE_TICK_HZ,
  DISTANCE_CAL_DRIVE_SPEED,
  DISTANCE_CAL_IMU_WAIT_MS,
  DISTANCE_CAL_TRIM_METERS,
  DISTANCE_CAL_TRIM_MIN_METERS,
  GATT_WRITE_TIMEOUT_MS,
  HEADING_HOLD_MAX_HZ,
  HEADING_HOLD_SETTLE_MS,
  HOLD_BRAKE_SPEED_MPS,
  HUB_IMU_ORIENTATION_PORT,
  HUB_VOLTAGE_PORT,
  HUB_VOLTAGE_RAW_MAX,
  HUB_VOLTAGE_SCALE_MV,
  STALL_HOLD_MS,
  STEER_CAL_MAX_ROLL_METERS,
  STEER_CAL_SETTLE_MS,
  STEER_MAX_POWER,
  STEER_RELEASE_POWER,
  STEER_STALL_SETTLE_MS,
  UTURN_STALL_GRACE_MS,
  UTURN_STALL_WINDOW_MS,
  UTURN_STEER_SETTLE_MS,
  WATCHDOG_TIMEOUT_MS,
} from '../core/constants.ts';
import { HUB_LED_COLORS } from '../core/contracts.ts';
import type { DebugTrace } from '../core/debug-logger.ts';
import {
  getOrCreateHubProfile,
  listRememberedHubs,
} from '../core/storage.ts';
import { computeDistanceCalTargetDeg } from '../driver/telemetry.ts';
import { WebBleHubAdapter } from '../lwp/adapter.ts';
import { decodeLwpMessage } from '../lwp/codec.ts';
import { VehicleSession } from '../session/vehicle-session.ts';
import { installMobileLifecycleGuards } from '../lifecycle/mobile-guards.ts';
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

/** Hub `0x3c` pack-voltage notification for the given pack millivolts (nearest raw ADC step). */
function encodeVoltagePacket(packMv: number): Uint8Array {
  const raw = Math.round((packMv * HUB_VOLTAGE_RAW_MAX) / HUB_VOLTAGE_SCALE_MV);
  return new Uint8Array([0x06, 0x00, 0x45, HUB_VOLTAGE_PORT, raw & 0xff, (raw >> 8) & 0xff]);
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

async function completeRollingHoming(
  session: VehicleSession,
  adapter: MockHubAdapter,
  leftLimit = -90,
  rightLimit = 90,
) {
  const baseDriveDeg = session.drive.getDriveTelemetry()?.angleDeg ?? 0;
  const rawCenter = Math.round((leftLimit + rightLimit) / 2);
  const centerPos = Object.is(rawCenter, -0) ? 0 : rawCenter;

  const calPromise = session.calibration.runSteering();
  await flushMicrotasks();

  adapter.emitMessage(encodePosPacket(0x00, baseDriveDeg - 100));
  adapter.emitMessage(encodePosPacket(0x01, leftLimit));
  await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
  await flushMicrotasks();
  await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
  await flushMicrotasks();

  adapter.emitMessage(encodePosPacket(0x00, baseDriveDeg));
  await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
  await flushMicrotasks();

  adapter.emitMessage(encodePosPacket(0x00, baseDriveDeg - 100));
  adapter.emitMessage(encodePosPacket(0x01, rightLimit));
  await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
  await flushMicrotasks();
  await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
  await flushMicrotasks();

  adapter.emitMessage(encodePosPacket(0x00, baseDriveDeg));
  await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
  await flushMicrotasks();
  adapter.emitMessage(encodePosPacket(0x01, centerPos));
  await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);

  return calPromise;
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
    await session.hub.setLed('light-blue');
    expect(session.hub.getProfile()?.name).toBe('Desert Fox');
    expect(session.hub.getProfile()?.ledColor).toBe('light-blue');
    expect(Array.from(adapter.sentPackets[adapter.sentPackets.length - 1])).toEqual([
      0x08, 0x00, 0x81, 0x32, 0x11, 0x51, 0x00, 0x04,
    ]);

    // Rolling steering calibration + reverse return
    adapter.clearSentPackets();
    const startSpeedDrive = () =>
      adapter.sentPackets.filter((p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x07);
    const startSpeedSteer = () =>
      adapter.sentPackets.filter((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x07);
    const steerCal = session.calibration.runSteering();
    await flushMicrotasks();
    expect(startSpeedDrive().length).toBe(1);
    expect(startSpeedSteer().length).toBe(1);

    adapter.emitMessage(encodePosPacket(0x00, -100));
    adapter.emitMessage(encodePosPacket(0x01, -100));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();
    expect(startSpeedDrive().length).toBe(2);

    adapter.emitMessage(encodePosPacket(0x00, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();
    expect(startSpeedDrive().length).toBe(3);
    expect(startSpeedSteer().length).toBe(2);

    adapter.emitMessage(encodePosPacket(0x00, -100));
    adapter.emitMessage(encodePosPacket(0x01, 100));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x00, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x01, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    const steerResult = await steerCal;

    expect(session.drive.isSteeringReady()).toBe(true);
    expect(steerResult).toEqual({ leftLimit: -100, rightLimit: 100, centerPos: 0 });
    expect(session.hub.getProfile()?.calibration).toEqual({ kCal: 1.0 });

    // Drive & steer, then brake step, then full brake
    await session.drive.setSpeed(1.0);
    await session.drive.setSteering(0.5);
    expect(session.getState()).toBe('DRIVING');

    adapter.emitMessage(encodePosPacket(0x00, 0));
    vi.advanceTimersByTime(100);
    adapter.emitMessage(encodePosPacket(0x00, -115));
    expect(session.drive.getCurrentSpeedMps()).toBeGreaterThan(0.2);

    const partialBrake = session.drive.brake('step');
    await vi.advanceTimersByTimeAsync(BRAKE_FULL_STOP_DURATION_MS);
    expect(await partialBrake).toEqual({ completed: true });
    expect(session.getState()).toBe('DRIVING');

    const fullBrake = session.drive.brake('full');
    await vi.advanceTimersByTimeAsync(500);
    adapter.emitMessage(encodePosPacket(0x00, -120));
    await vi.advanceTimersByTimeAsync(500);
    expect(await fullBrake).toEqual({ completed: true });
    expect(session.getState()).toBe('READY');

    // 2-step 1m distance calibration
    const targetDeg = computeDistanceCalTargetDeg(75.1, 28 / 36);
    const speedRun = session.calibration.startDistance();
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(DISTANCE_CAL_IMU_WAIT_MS);
    await flushMicrotasks();
    const startAngle = session.drive.getDriveTelemetry()?.angleDeg ?? 0;
    adapter.emitMessage(encodePosPacket(0x00, startAngle - targetDeg));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await speedRun;
    expect(session.getState()).toBe('READY');
    expect(session.hub.getProfile()?.calibration.kCal).toBe(1.0);
    const updated = await session.calibration.saveDistance(1.08);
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

    // Reconnect preserves persisted name, ledColor & kCal, while requiring fresh session steering calibration
    await connectWithBattery(session, adapter, 88);
    expect(session.hub.getProfile()?.name).toBe('Desert Fox');
    expect(session.hub.getProfile()?.ledColor).toBe('light-blue');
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

    await completeRollingHoming(session, adapter, -90, 90);
    expect(session.drive.isSteeringReady()).toBe(true);

    await session.calibration.reset();
    expect(session.drive.isSteeringReady()).toBe(false);
    expect(session.getCapabilities().canStartDistanceCalibration).toBe(false);
    await expect(session.drive.setSteering(0.1)).rejects.toThrow(/not calibrated/i);
    await expect(session.calibration.startDistance()).rejects.toThrow(/steering calibration/i);

    // Re-run steering calibration before starting distance calibration
    await completeRollingHoming(session, adapter, -90, 90);
    expect(session.drive.isSteeringReady()).toBe(true);

    const targetDeg = computeDistanceCalTargetDeg(75.1, 28 / 36);
    const speedRun = session.calibration.startDistance();
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(DISTANCE_CAL_IMU_WAIT_MS);
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x00, -targetDeg));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await speedRun;

    await session.hub.forget('hub-e2e-reset');
    expect(listRememberedHubs().some((h) => h.hubId === 'hub-e2e-reset')).toBe(false);
    expect(session.getState()).toBe('READY');
    expect(session.drive.isSteeringReady()).toBe(false);
    await expect(session.calibration.saveDistance(1.0)).rejects.toThrow(/not found/i);
    await getOrCreateHubProfile('hub-e2e-reset', 'Recreated');
    const savedRecreated = await session.calibration.saveDistance(1.0);
    expect(savedRecreated.calibration.kCal).toBeCloseTo(1.0, 2);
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

  it('survives slow WebBLE picker delay before handshake and connects from recorded 42124 rx trace', async () => {
    const adapter = new MockHubAdapter('42124-real', 'Technic Hub');
    adapter.connectHandler = async () => {
      // Simulate 9s spent in browser BLE device picker (> HANDSHAKE_BATTERY_TIMEOUT_MS = 3s)
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 9000);
      });
    };

    const recordedConnectTrace: DebugTrace = {
      version: 1,
      createdAt: '2026-12-05T12:44:03.912Z',
      entries: [
        { dir: 'rx', tag: 'rx', hex: '0f 00 04 00 01 2e 00 00 10 00 00 00 10 00 00', t: 1796474640496 },
        { dir: 'rx', tag: 'rx', hex: '0f 00 04 01 01 2e 00 00 10 00 00 00 10 00 00', t: 1796474640497 },
        { dir: 'rx', tag: 'rx', hex: '10 00 01 01 06 54 65 63 68 6e 69 63 20 48 75 62', t: 1796474640541 },
        { dir: 'rx', tag: 'rx', hex: '09 00 01 03 06 00 00 00 12', t: 1796474640585 },
        { dir: 'rx', tag: 'rx', hex: '06 00 01 06 06 64', t: 1796474640676 },
        { dir: 'rx', tag: 'rx', hex: '0b 00 01 0d 06 90 84 2b 66 de b9', t: 1796474640900 },
        { dir: 'rx', tag: 'rx', hex: '08 00 45 00 00 00 00 00', t: 1796474640979 },
        { dir: 'rx', tag: 'rx', hex: '08 00 45 01 00 00 00 00', t: 1796474641009 },
      ],
    };

    const session = new VehicleSession(adapter);
    const connectPromise = session.hub.connect();

    // Advance 9s while user picks the hub in Chrome BLE dialog
    await vi.advanceTimersByTimeAsync(9000);
    await flushMicrotasks();

    // Replay real 42124 rx responses arriving during handshake
    await replayRxTrace(recordedConnectTrace, adapter);
    await connectPromise;

    expect(session.getState()).toBe('READY');
    expect(session.hub.getBatteryPct()).toBe(100);
    expect(session.hub.getProperties()[0x01]).toBe('Technic Hub');
    expect(session.hub.getAttachedIo()[0x00]).toEqual({ attached: true, ioTypeId: 46 });
  });

  it('skips redundant watchdog polls while streaming, preserves speed across duplicate-angle jitter, ramps brake cleanly, and polls when stalled', async () => {
    const adapter = new MockHubAdapter('42124-brake-regression', 'Technic Hub');
    const session = new VehicleSession(adapter);
    await connectWithBattery(session, adapter, 100);

    // 1. Start driving with native LWP profile
    adapter.clearSentPackets();
    await session.drive.setSpeed(0.8);
    const startDrivePacket = adapter.sentPackets.find(
      (p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x07,
    );
    expect(startDrivePacket?.[8]).toBe(0x03);

    // 2. Stream active 0x45 drive encoder notifications every 45ms past the 200ms poller tick
    adapter.clearSentPackets();
    let angleDeg = -8692;
    for (let i = 0; i < 6; i += 1) {
      adapter.emitMessage(encodePosPacket(0x00, angleDeg));
      angleDeg -= 15;
      await vi.advanceTimersByTimeAsync(45);
    }
    expect(adapter.sentPackets.some((p) => p[2] === 0x21 && p[3] === 0x00)).toBe(false);

    // 3. Inject short-interval duplicate angle (30ms later, matching 52311 -> 52341 trace)
    const lastAngle = angleDeg + 15;
    await vi.advanceTimersByTimeAsync(30);
    adapter.emitMessage(encodePosPacket(0x00, lastAngle));
    expect(session.drive.getCurrentSpeedMps()).toBeGreaterThan(0.15);

    // 4. Full brake should ramp with multiple StartSpeed(useProfile=0) steps before StartPower(127)
    adapter.clearSentPackets();
    const brakePromise = session.drive.brake('full');
    for (let tick = 0; tick < 30; tick += 1) {
      await vi.advanceTimersByTimeAsync(1000 / BRAKE_TICK_HZ);
      if (session.getState() === 'READY') {
        break;
      }
    }
    expect(await brakePromise).toEqual({ completed: true });
    expect(session.getState()).toBe('READY');

    const startSpeedIndices = adapter.sentPackets
      .map((p, idx) => (p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x07 ? idx : -1))
      .filter((idx) => idx >= 0);
    const brakeHoldIndex = adapter.sentPackets.findIndex(
      (p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x51 && p[7] === 127,
    );
    expect(startSpeedIndices.length).toBeGreaterThanOrEqual(2);
    expect(startSpeedIndices.every((idx) => adapter.sentPackets[idx][8] === 0)).toBe(true);
    expect(brakeHoldIndex).toBeGreaterThan(startSpeedIndices[startSpeedIndices.length - 1]);

    // Stopped ±1° encoder jitter stays exact 0.00 (never -0.00)
    adapter.emitMessage(encodePosPacket(0x00, lastAngle));
    await vi.advanceTimersByTimeAsync(200);
    adapter.emitMessage(encodePosPacket(0x00, lastAngle));
    for (let step = 0; step < 4; step += 1) {
      await vi.advanceTimersByTimeAsync(45);
      adapter.emitMessage(encodePosPacket(0x00, step % 2 === 0 ? lastAngle - 1 : lastAngle));
      const speed = session.drive.getCurrentSpeedMps();
      expect(Object.is(speed, 0)).toBe(true);
      expect(speed.toFixed(2)).toBe('0.00');
    }

    // 5. When stalled (no 0x45 notifications arriving), watchdog sends PortValueRequest(0x00) after >= 200ms
    await session.drive.setSpeed(0.5);
    adapter.clearSentPackets();
    await vi.advanceTimersByTimeAsync(220);
    expect(adapter.sentPackets.some((p) => p[2] === 0x21 && p[3] === 0x00)).toBe(true);
  });

  it('deletes legacy non-conforming stored profile on connect, re-seeds clean defaults, and sends a valid named preset LED byte', async () => {
    const legacyPayload = JSON.stringify({
      hubId: 'hub-legacy-e2e',
      name: 'Legacy Fox',
      legoSetId: '42124',
      ledColor: 9,
      tireDiameterMm: 75.1,
      steeringClampRatio: 0.9,
      defaultBrakeIntensity: 0.6,
      calibration: { leftLimit: -85, rightLimit: 85, centerPos: 0, kCal: 1.08 },
      lastConnectedAt: 1000,
    });
    globalThis.localStorage.setItem('ctrlpp:hub:hub-legacy-e2e', legacyPayload);
    globalThis.localStorage.setItem('ctrlpp:hub:hub-corrupt-list', '{bad json');

    const adapter = new MockHubAdapter('hub-legacy-e2e', 'Technic Hub');
    const session = new VehicleSession(adapter);

    expect(session.hub.listRemembered()).toEqual([]);
    expect(globalThis.localStorage.getItem('ctrlpp:hub:hub-legacy-e2e')).toBeNull();
    expect(globalThis.localStorage.getItem('ctrlpp:hub:hub-corrupt-list')).toBeNull();

    // Re-seed the legacy entry and verify connect purges it and seeds clean defaults
    globalThis.localStorage.setItem('ctrlpp:hub:hub-legacy-e2e', legacyPayload);
    await connectWithBattery(session, adapter, 85);

    expect(session.getState()).toBe('READY');
    expect(session.drive.isSteeringReady()).toBe(false);
    const loadedProfile = session.hub.getProfile();
    expect(loadedProfile).not.toBeNull();
    expect(loadedProfile?.name).toBe('Technic Hub');
    expect(HUB_LED_COLORS).toContain(loadedProfile?.ledColor);
    expect('steeringClampRatio' in (loadedProfile ?? {})).toBe(false);
    expect('defaultBrakeIntensity' in (loadedProfile ?? {})).toBe(false);
    expect(loadedProfile?.calibration).toEqual({ kCal: 1.0 });
    expect('leftLimit' in (loadedProfile?.calibration ?? {})).toBe(false);
    expect('rightLimit' in (loadedProfile?.calibration ?? {})).toBe(false);
    expect('centerPos' in (loadedProfile?.calibration ?? {})).toBe(false);

    const persistedRaw = JSON.parse(
      globalThis.localStorage.getItem('ctrlpp:hub:hub-legacy-e2e') ?? '{}',
    ) as Record<string, unknown>;
    expect(persistedRaw.name).toBe('Technic Hub');
    expect(persistedRaw.calibration).toEqual({ kCal: 1.0 });
    expect('steeringClampRatio' in persistedRaw).toBe(false);

    const ledPacket = adapter.sentPackets.find(
      (p) => p[2] === 0x81 && p[3] === 0x32 && p[5] === 0x51,
    );
    const expectedColorByte = HUB_LED_COLORS.indexOf(loadedProfile!.ledColor) + 1;
    expect(Array.from(ledPacket ?? [])).toEqual([
      0x08,
      0x00,
      0x81,
      0x32,
      0x11,
      0x51,
      0x00,
      expectedColorByte,
    ]);
  });

  it('completes rolling steering calibration promptly despite +-1 deg mechanical stop chatter from 42124 trace', async () => {
    const adapter = new MockHubAdapter('42124-steer-chatter', 'Technic Hub');
    const session = new VehicleSession(adapter);
    await connectWithBattery(session, adapter, 100);

    const startSteerSpeedPackets = () =>
      adapter.sentPackets.filter((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x07);
    const holdFirstStopPackets = () =>
      adapter.sentPackets.filter((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x0d);

    adapter.clearSentPackets();
    const calPromise = session.calibration.runSteering();
    await flushMicrotasks();
    expect(startSteerSpeedPackets().length).toBe(1);

    // Recorded Pass 1 approach to left hard stop at -33 deg while rolling forward
    let driveDeg = 0;
    const pass1Approach: Array<[number, number]> = [
      [166, -1],
      [30, -13],
      [60, -28],
      [45, -33],
    ];
    for (const [dt, angle] of pass1Approach) {
      await vi.advanceTimersByTimeAsync(dt);
      driveDeg -= 15;
      adapter.emitMessage(encodePosPacket(0x00, driveDeg));
      adapter.emitMessage(encodePosPacket(0x01, angle));
    }
    const stopReachedAt = Date.now();

    // Recorded +-1 deg chatter (-32 <-> -33) at the left stop; must latch stop hold within STALL_HOLD_MS + 50ms
    const pass1Chatter: Array<[number, number]> = [
      [45, -32],
      [60, -33],
      [60, -32],
      [30, -33],
      [90, -32],
    ];
    for (const [dt, angle] of pass1Chatter) {
      if (holdFirstStopPackets().length >= 1) {
        break;
      }
      await vi.advanceTimersByTimeAsync(dt);
      if (holdFirstStopPackets().length >= 1) {
        break;
      }
      driveDeg -= 15;
      adapter.emitMessage(encodePosPacket(0x00, driveDeg));
      adapter.emitMessage(encodePosPacket(0x01, angle));
    }

    expect(holdFirstStopPackets().length).toBeGreaterThanOrEqual(1);
    expect(Date.now() - stopReachedAt).toBeLessThanOrEqual(STALL_HOLD_MS + 50);

    // Pass 1 settles stop, then returns drive back to 0 before Pass 2 begins
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x00, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();
    expect(startSteerSpeedPackets().length).toBe(2);

    // Recorded Pass 2 progression to right hard stop at +40 deg while rolling forward
    let driveDeg2 = 0;
    const pass2Frames: Array<[number, number]> = [
      [45, -32],
      [60, -24],
      [90, -13],
      [60, 0],
      [45, 17],
      [105, 40],
    ];
    for (const [dt, angle] of pass2Frames) {
      await vi.advanceTimersByTimeAsync(dt);
      driveDeg2 -= 15;
      adapter.emitMessage(encodePosPacket(0x00, driveDeg2));
      adapter.emitMessage(encodePosPacket(0x01, angle));
    }
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS + 25);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();

    // Pass 2 return reverse reaches 0 and centers steering at 4
    adapter.emitMessage(encodePosPacket(0x00, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x01, 4));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);

    const calResult = await calPromise;
    expect(session.getState()).toBe('READY');
    expect(session.drive.isSteeringReady()).toBe(true);
    expect(calResult).toEqual({ leftLimit: -33, rightLimit: 40, centerPos: 4 });
    expect(session.hub.getProfile()?.calibration).toEqual({ kCal: 1.0 });

    // Runtime steering uses 100% of calibrated stops [-33, 40] and endState = 127 (BRAKE)
    adapter.clearSentPackets();
    await session.drive.setSteering(-1);
    await session.drive.setSteering(1);
    const steerCmds = adapter.sentPackets.filter((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x0d);
    expect(steerCmds.length).toBe(2);
    expect(new DataView(steerCmds[0].buffer).getInt32(6, true)).toBe(-33);
    expect(steerCmds[0][12]).toBe(127);
    expect(new DataView(steerCmds[1].buffer).getInt32(6, true)).toBe(40);
    expect(steerCmds[1][12]).toBe(127);
  });

  it('smoothly steps 42124 brake steps by 20% of max speed without command cliffs or duplicate speeds, then snaps to a held stop', async () => {
    const adapter = new MockHubAdapter('42124-smooth-brake', 'Technic Hub');
    const session = new VehicleSession(adapter);
    await connectWithBattery(session, adapter, 100);

    // 1. Speed -50% at 250 RPM (~0.632 m/s, ~+755 deg/s on port 0)
    await session.drive.setSpeed(-session.drive.getMaxSpeedMps() * 0.5);
    let driveAngle = 0;
    const feedSteadyDrive = async (deltaDegPer45ms: number, frames = 14) => {
      for (let i = 0; i < frames; i += 1) {
        await vi.advanceTimersByTimeAsync(45);
        driveAngle += deltaDegPer45ms;
        adapter.emitMessage(encodePosPacket(0x00, driveAngle));
      }
    };
    await feedSteadyDrive(34);
    expect(session.drive.getCurrentSpeedMps()).toBeCloseTo(-0.637, 2);

    const rampTicks = BRAKE_FULL_STOP_DURATION_MS / (1000 / BRAKE_TICK_HZ);
    const runPartialBrakeStep = async () => {
      adapter.clearSentPackets();
      const promise = session.drive.brake('step');
      for (let tick = 0; tick < rampTicks; tick += 1) {
        await vi.advanceTimersByTimeAsync(1000 / BRAKE_TICK_HZ);
      }
      expect(await promise).toEqual({ completed: true });
      const speedCmds = adapter.sentPackets
        .filter((p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x07)
        .map((p) => new DataView(p.buffer).getInt8(6));
      for (let i = 1; i < speedCmds.length; i += 1) {
        expect(speedCmds[i]).not.toBe(speedCmds[i - 1]);
      }
      return { speedCmds, hasHold: adapter.sentPackets.some((p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x51 && p[7] === 127) };
    };

    // 2. Brake Step #1 (~-0.637 -> ~-0.379 m/s, 50% -> 30%): cubic ease-out hard initial drop tapering to 30% over 800 ms
    const step1 = await runPartialBrakeStep();
    expect(step1.hasHold).toBe(false);
    expect(step1.speedCmds[0]).toBeLessThan(50);
    expect(step1.speedCmds[0]).toBeGreaterThan(30);
    expect(step1.speedCmds[step1.speedCmds.length - 1]).toBe(30);
    expect(step1.speedCmds.length).toBeLessThan(rampTicks);
    expect(50 - step1.speedCmds[0]).toBeGreaterThan(
      step1.speedCmds[step1.speedCmds.length - 2] - step1.speedCmds[step1.speedCmds.length - 1],
    );
    expect(session.getState()).toBe('DRIVING');

    // 3. Brake Step #2 (~-0.379 -> ~-0.126 m/s >= HOLD_BRAKE_SPEED_MPS): ends cleanly at 10% without hold
    await feedSteadyDrive(20);
    const step2 = await runPartialBrakeStep();
    expect(step2.hasHold).toBe(false);
    expect(step2.speedCmds[step2.speedCmds.length - 1]).toBe(10);
    expect(session.getState()).toBe('DRIVING');

    // 4. Brake Step #3 (~-0.13 m/s - 20% of max < HOLD_BRAKE_SPEED_MPS): snaps to an eased full stop + brake 127 + READY
    await feedSteadyDrive(7);
    const currentBeforeFinal = session.drive.getCurrentSpeedMps();
    expect(Math.abs(currentBeforeFinal) - session.drive.getMaxSpeedMps() * 0.2).toBeLessThan(
      HOLD_BRAKE_SPEED_MPS,
    );
    const step3 = await runPartialBrakeStep();
    expect(step3.hasHold).toBe(true);
    expect(step3.speedCmds.length).toBeGreaterThanOrEqual(1);
    expect(session.getState()).toBe('READY');
  });

  it('regression: snaps a 42124 brake step that would end below 0.05 m/s to an eased, held full stop in READY', async () => {
    const adapter = new MockHubAdapter('42124-step-snap', 'Technic Hub');
    const session = new VehicleSession(adapter);
    await connectWithBattery(session, adapter, 100);

    // Cruise at ~0.22 m/s: one 20%-of-max step (~0.253 m/s) would end below HOLD_BRAKE_SPEED_MPS
    await session.drive.setSpeed(0.22);
    let driveAngle = 0;
    for (let i = 0; i < 14; i += 1) {
      await vi.advanceTimersByTimeAsync(45);
      driveAngle -= 12;
      adapter.emitMessage(encodePosPacket(0x00, driveAngle));
    }
    expect(session.getState()).toBe('DRIVING');

    adapter.clearSentPackets();
    const step = session.drive.brake('step');
    for (let tick = 0; tick < BRAKE_FULL_STOP_DURATION_MS / (1000 / BRAKE_TICK_HZ); tick += 1) {
      await vi.advanceTimersByTimeAsync(1000 / BRAKE_TICK_HZ);
    }
    expect(await step).toEqual({ completed: true });
    expect(session.getState()).toBe('READY');

    const startSpeedIndices = adapter.sentPackets
      .map((p, idx) => (p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x07 ? idx : -1))
      .filter((idx) => idx >= 0);
    const brakeHoldIndex = adapter.sentPackets.findIndex(
      (p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x51 && p[7] === 127,
    );
    // Eased ramp first (not an instant hold), then electrical brake hold instead of a slow crawl
    expect(startSpeedIndices.length).toBeGreaterThanOrEqual(1);
    expect(brakeHoldIndex).toBeGreaterThan(startSpeedIndices[startSpeedIndices.length - 1]);
  });

  it('latches EMERGENCY_STOP on hidden while preserving BLE & steering cal, then disconnects on pagehide', async () => {
    const adapter = new MockHubAdapter('hub-lifecycle-guard', 'Technic Hub');
    const session = new VehicleSession(adapter);
    await connectWithBattery(session, adapter, 85);

    await completeRollingHoming(session, adapter, -90, 90);
    expect(session.drive.isSteeringReady()).toBe(true);

    class IntegrationDocument extends EventTarget {
      visibilityState: DocumentVisibilityState = 'visible';
      setVisibility(state: DocumentVisibilityState) {
        this.visibilityState = state;
        this.dispatchEvent(new Event('visibilitychange'));
      }
    }
    const doc = new IntegrationDocument();
    const win = new EventTarget();
    const cleanup = installMobileLifecycleGuards(session, { document: doc, window: win });

    try {
      // 1. Driving -> tab hidden latches EMERGENCY_STOP with brake & steer coast, keeps BLE connected
      await session.drive.setSpeed(-session.drive.getMaxSpeedMps() * 0.5);
      expect(session.getState()).toBe('DRIVING');
      adapter.clearSentPackets();

      doc.setVisibility('hidden');
      await flushMicrotasks();

      expect(session.getState()).toBe('EMERGENCY_STOP');
      expect(adapter.isConnected()).toBe(true);
      expect(session.drive.isSteeringReady()).toBe(true);
      expect(
        adapter.sentPackets.some((p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x51 && p[7] === 127),
      ).toBe(true);
      expect(
        adapter.sentPackets.some((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x51 && p[7] === 0),
      ).toBe(true);

      // 2. Return -> explicit Resume returns to READY with steering still calibrated
      doc.setVisibility('visible');
      await session.drive.resetEmergencyStop();
      expect(session.getState()).toBe('READY');
      expect(session.drive.isSteeringReady()).toBe(true);

      // 3. Switching tab while READY skips E-STOP and keeps BLE connected & steering calibrated
      adapter.clearSentPackets();
      doc.setVisibility('hidden');
      await flushMicrotasks();
      expect(session.getState()).toBe('READY');
      expect(adapter.isConnected()).toBe(true);
      expect(adapter.sentPackets.some((p) => p[2] === 0x81 && p[5] === 0x51)).toBe(false);

      // 4. Drive again, then pagehide flushes stop packets before disconnecting BLE
      doc.setVisibility('visible');
      await session.drive.setSpeed(session.drive.getMaxSpeedMps() * 0.3);
      adapter.clearSentPackets();

      win.dispatchEvent(new Event('pagehide'));
      cleanup();
      await flushMicrotasks();

      expect(
        adapter.sentPackets.some((p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x51 && p[7] === 127),
      ).toBe(true);
      expect(adapter.isConnected()).toBe(false);
      expect(session.getState()).toBe('DISCONNECTED');
    } finally {
      cleanup();
    }
  });

  it('guides centered heading-held 1m speed cal after rolling homing, respects disabled hold, and escapes CALIBRATING on Reset Cal', async () => {
    const adapter = new MockHubAdapter('hub-e2e-imu', 'Technic Hub');
    const session = new VehicleSession(adapter);
    await connectWithBattery(session, adapter, 90);

    // Steering-first gating before steering calibration runs
    expect(session.getCapabilities().canStartDistanceCalibration).toBe(false);
    await expect(session.calibration.startDistance()).rejects.toThrow(/steering calibration/i);

    // Passive IMU packet while READY stays unsubscribed/ignored
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    expect(session.hub.getHeadingDeg()).toBeNull();

    // Rolling mechanical homing: -36 and +44 => centerPos = 4
    const calResult = await completeRollingHoming(session, adapter, -36, 44);
    expect(calResult).toEqual({ leftLimit: -36, rightLimit: 44, centerPos: 4 });
    expect(session.calibration.getLastSteeringCalibrationResult()).toEqual(calResult);
    expect(session.getCapabilities().canStartDistanceCalibration).toBe(true);

    // Guided 1m distance calibration centers steering with STEER_MAX_POWER, runs straight trim with HH off, then engages HH for 1m drive
    const trimDeg = computeDistanceCalTargetDeg(75.1, 28 / 36, DISTANCE_CAL_TRIM_METERS);
    adapter.clearSentPackets();
    adapter.echoSteerGoTos();
    const speedRun = session.calibration.startDistance();
    await flushMicrotasks();
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    await flushMicrotasks();
    expect(session.hub.getHeadingDeg()).toBe(0);
    expect(session.drive.getHeadingHoldStatus()).toBeNull();

    // Pass 1 confirms straight tracking and reverses exact travel back to 0 before 1m launch
    adapter.emitMessage(encodePosPacket(0x00, -trimDeg));
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    await vi.advanceTimersByTimeAsync(120);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x00, 0));
    await vi.advanceTimersByTimeAsync(120);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flushMicrotasks();

    const steerCenterIdx = adapter.sentPackets.findIndex(
      (p) =>
        p[2] === 0x81 &&
        p[3] === 0x01 &&
        p[5] === 0x0d &&
        new DataView(p.buffer).getInt32(6, true) === 4 &&
        p[11] === STEER_MAX_POWER,
    );
    const driveStartIdx = adapter.sentPackets.findIndex(
      (p) =>
        p[2] === 0x81 &&
        p[3] === 0x00 &&
        p[5] === 0x07 &&
        Math.abs(new DataView(p.buffer).getInt8(6)) === DISTANCE_CAL_DRIVE_SPEED,
    );
    expect(steerCenterIdx).toBeGreaterThanOrEqual(0);
    expect(driveStartIdx).toBeGreaterThan(steerCenterIdx);
    expect(session.drive.getHeadingHoldStatus()).toEqual({
      active: true,
      referenceHeadingDeg: 0,
      errorDeg: 0,
      correctionNorm: 0,
    });

    await vi.advanceTimersByTimeAsync(110);
    adapter.emitMessage(encodePosPacket(0x00, -80));
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 10, 0, 0));
    await flushMicrotasks();
    const speedSteerTargets = adapter.sentPackets
      .filter((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x0d)
      .map((p) => new DataView(p.buffer).getInt32(6, true));
    expect(speedSteerTargets.some((pos) => pos > 4)).toBe(true);

    const speedTargetDeg = computeDistanceCalTargetDeg(75.1, 28 / 36);
    adapter.emitMessage(encodePosPacket(0x00, -speedTargetDeg));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await speedRun;
    expect(session.drive.getHeadingHoldStatus()).toBeNull();
    expect(session.hub.getHeadingDeg()).toBeNull();
    const finalTargets = adapter.sentPackets
      .filter((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x0d)
      .map((p) => new DataView(p.buffer).getInt32(6, true));
    expect(finalTargets[finalTargets.length - 1]).toBe(4);
    expect(session.getCapabilities().canSaveDistanceCalibration).toBe(true);

    const saved = await session.calibration.saveDistance(1.06);
    expect(saved.calibration.kCal).toBeGreaterThan(1.05);
    expect(session.getState()).toBe('READY');

    // When Heading Hold is disabled, 1m distance cal holds center directly with zero trim writes during 1m leg, and Reset Cal escapes CALIBRATING
    session.drive.setHeadingHoldEnabled(false);
    adapter.clearSentPackets();
    const escapeRun = session.calibration.startDistance();
    await flushMicrotasks();
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x00, -speedTargetDeg - trimDeg));
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    await vi.advanceTimersByTimeAsync(120);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x00, -speedTargetDeg));
    await vi.advanceTimersByTimeAsync(120);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flushMicrotasks();
    adapter.clearSentPackets();
    expect(session.getState()).toBe('CALIBRATING');
    expect(session.drive.getHeadingHoldStatus()).toBeNull();

    await vi.advanceTimersByTimeAsync(110);
    adapter.emitMessage(encodePosPacket(0x00, -speedTargetDeg - 80));
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 15, 0, 0));
    await flushMicrotasks();
    const disabledSteerPkts = adapter.sentPackets.filter(
      (p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x0d,
    );
    expect(disabledSteerPkts.length).toBe(0);

    adapter.clearSentPackets();
    const escapeReject = expect(escapeRun).rejects.toThrow(/invalidated|aborted/i);
    await session.calibration.reset();
    await escapeReject;

    expect(session.getState()).toBe('READY');
    expect(session.drive.isSteeringReady()).toBe(false);
    expect(session.getCapabilities().canStartDistanceCalibration).toBe(false);
    expect(session.calibration.getLastSteeringCalibrationResult()).toBeNull();
    expect(
      adapter.sentPackets.some((p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x51 && p[7] === 0),
    ).toBe(true);
    expect(
      adapter.sentPackets.some((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x51 && p[7] === 0),
    ).toBe(true);
  });

  it('replays captured 42124 blocked-drive trace, ignores cruise/creep lurches, applies protective stop, and clears on setSpeed', async () => {
    const adapter = new MockHubAdapter('42124-drive-stall-replay', 'Technic Hub');
    const session = new VehicleSession(adapter);
    await connectWithBattery(session, adapter, 100);
    session.debugLog.setEnabled(true);

    vi.setSystemTime(1796745228698);
    await session.drive.setSpeed(0.12050251821269421);
    expect(session.getState()).toBe('DRIVING');
    expect(session.drive.isBlocked()).toBe(false);

    // Advance from setSpeed(+0ms) to first captured port-0 frame(+228ms)
    await vi.advanceTimersByTimeAsync(228);

    const cruiseAndCreepTrace: DebugTrace = {
      version: 1,
      createdAt: '2026-12-08T15:53:56.303Z',
      entries: [
        { dir: 'rx', tag: 'rx', hex: '08 00 45 00 b1 f1 ff ff', t: 1796745228926 },
        { dir: 'rx', tag: 'rx', hex: '08 00 45 00 ad f1 ff ff', t: 1796745229029 },
        { dir: 'rx', tag: 'rx', hex: '08 00 45 00 a4 f1 ff ff', t: 1796745229119 },
        { dir: 'rx', tag: 'rx', hex: '08 00 45 00 92 f1 ff ff', t: 1796745229224 },
        { dir: 'rx', tag: 'rx', hex: '08 00 45 00 5b f1 ff ff', t: 1796745229375 },
        { dir: 'rx', tag: 'rx', hex: '08 00 45 00 0e f1 ff ff', t: 1796745229524 },
        { dir: 'rx', tag: 'rx', hex: '08 00 45 00 b4 f0 ff ff', t: 1796745229674 },
        { dir: 'rx', tag: 'rx', hex: '08 00 45 00 83 f0 ff ff', t: 1796745229824 },
        { dir: 'rx', tag: 'rx', hex: '08 00 45 00 4e f0 ff ff', t: 1796745229976 },
        { dir: 'rx', tag: 'rx', hex: '08 00 45 00 ff ef ff ff', t: 1796745230124 },
        { dir: 'rx', tag: 'rx', hex: '08 00 45 00 ac ef ff ff', t: 1796745230275 },
        { dir: 'rx', tag: 'rx', hex: '08 00 45 00 53 ef ff ff', t: 1796745230469 },
        { dir: 'rx', tag: 'rx', hex: '08 00 45 00 ff ee ff ff', t: 1796745230664 },
        { dir: 'rx', tag: 'rx', hex: '08 00 45 00 9c ee ff ff', t: 1796745230861 },
        { dir: 'rx', tag: 'rx', hex: '08 00 45 00 4e ee ff ff', t: 1796745231069 },
        { dir: 'rx', tag: 'rx', hex: '08 00 45 00 01 ee ff ff', t: 1796745231265 },
        { dir: 'rx', tag: 'rx', hex: '08 00 45 00 a1 ed ff ff', t: 1796745231459 },
        { dir: 'rx', tag: 'rx', hex: '08 00 45 00 5f ed ff ff', t: 1796745231656 },
        { dir: 'rx', tag: 'rx', hex: '08 00 45 00 1b ed ff ff', t: 1796745231864 },
        { dir: 'rx', tag: 'rx', hex: '08 00 45 00 ea ec ff ff', t: 1796745232060 },
        { dir: 'rx', tag: 'rx', hex: '08 00 45 00 b0 ec ff ff', t: 1796745232254 },
        { dir: 'rx', tag: 'rx', hex: '08 00 45 00 7f ec ff ff', t: 1796745232450 },
        { dir: 'rx', tag: 'rx', hex: '08 00 45 00 71 ec ff ff', t: 1796745232554 },
        { dir: 'rx', tag: 'rx', hex: '08 00 45 00 6c ec ff ff', t: 1796745232601 },
        { dir: 'rx', tag: 'rx', hex: '08 00 45 00 69 ec ff ff', t: 1796745232660 },
        { dir: 'rx', tag: 'rx', hex: '08 00 45 00 66 ec ff ff', t: 1796745232704 },
        { dir: 'rx', tag: 'rx', hex: '08 00 45 00 66 ec ff ff', t: 1796745232929 },
        { dir: 'rx', tag: 'rx', hex: '08 00 45 00 65 ec ff ff', t: 1796745233139 },
        { dir: 'rx', tag: 'rx', hex: '08 00 45 00 64 ec ff ff', t: 1796745233154 },
        { dir: 'rx', tag: 'rx', hex: '08 00 45 00 61 ec ff ff', t: 1796745233199 },
        { dir: 'rx', tag: 'rx', hex: '08 00 45 00 5c ec ff ff', t: 1796745233244 },
        { dir: 'rx', tag: 'rx', hex: '08 00 45 00 5b ec ff ff', t: 1796745233304 },
      ],
    };

    await replayRxTrace(cruiseAndCreepTrace, adapter, async (ms) => {
      await vi.advanceTimersByTimeAsync(ms);
    });
    expect(session.getState()).toBe('DRIVING');
    expect(session.drive.isBlocked()).toBe(false);

    // Under true 28/36 gear ratio, the -5 deg/45 ms lurch ending at 33304 resets the stall window;
    // subsequent stationary poll frames at 200ms intervals sustain < 0.03 m/s for >= 400ms to trigger stop
    adapter.clearSentPackets();
    adapter.sentCalls.length = 0;
    await vi.advanceTimersByTimeAsync(1796745233530 - 1796745233304);
    adapter.emitMessage(encodePosPacket(0x00, -5029));
    await vi.advanceTimersByTimeAsync(200);
    adapter.emitMessage(encodePosPacket(0x00, -5029));
    await vi.advanceTimersByTimeAsync(200);
    adapter.emitMessage(encodePosPacket(0x00, -5029));
    await flushMicrotasks();

    expect(session.getState()).toBe('READY');
    expect(session.drive.isBlocked()).toBe(true);
    expect(adapter.isConnected()).toBe(true);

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
      session.debugLog.getEntries().some((e) => e.dir === 'state' && e.tag === 'drive:stall'),
    ).toBe(true);

    // Next speed command clears blocked flag
    await session.drive.setSpeed(-session.drive.getMaxSpeedMps() * 0.3);
    expect(session.drive.isBlocked()).toBe(false);
    expect(session.getState()).toBe('DRIVING');
  });

  it('aborts rolling homing cleanly on drive stall, 0.6 m cap, or < 20 deg mechanical jam without applying invalid limits', async () => {
    const adapter = new MockHubAdapter('hub-e2e-rolling-fail', 'Technic Hub');
    const session = new VehicleSession(adapter);
    await connectWithBattery(session, adapter, 90);

    // Case 1: Obstacle stalls drive wheels during Pass 1 forward roll -> brakes & releases, restores READY
    const stallPromise = session.calibration.runSteering();
    const stallAssert = expect(stallPromise).rejects.toThrow(/drive motor stall/i);
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x01, -15));
    adapter.emitMessage(encodePosPacket(0x00, -10));
    await vi.advanceTimersByTimeAsync(150);
    adapter.emitMessage(encodePosPacket(0x01, -25));
    await vi.advanceTimersByTimeAsync(150);
    adapter.emitMessage(encodePosPacket(0x01, -35));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS - 250);
    await stallAssert;
    expect(session.getState()).toBe('READY');
    expect(session.drive.isSteeringReady()).toBe(false);
    expect(session.getCapabilities().canStartDistanceCalibration).toBe(false);

    // Case 2: Reaching 0.6 m forward cap without hitting steering stop aborts cleanly
    const capPromise = session.calibration.runSteering();
    const capAssert = expect(capPromise).rejects.toThrow(/forward roll limit/i);
    await flushMicrotasks();
    const capDeg = computeDistanceCalTargetDeg(75.1, 28 / 36, STEER_CAL_MAX_ROLL_METERS);
    const baseCap = session.drive.getDriveTelemetry()?.angleDeg ?? 0;
    adapter.emitMessage(encodePosPacket(0x01, -15));
    adapter.emitMessage(encodePosPacket(0x00, baseCap - Math.ceil(capDeg) - 5));
    await capAssert;
    expect(session.getState()).toBe('READY');
    expect(session.drive.isSteeringReady()).toBe(false);

    // Case 3: Mechanical jam (< 20 deg span between stops) releases both motors immediately without reversing Pass 2
    const jamPromise = session.calibration.runSteering();
    const jamAssert = expect(jamPromise).rejects.toThrow(/span too small/i);
    await flushMicrotasks();
    const baseJam = session.drive.getDriveTelemetry()?.angleDeg ?? 0;
    adapter.emitMessage(encodePosPacket(0x00, baseJam - 80));
    adapter.emitMessage(encodePosPacket(0x01, -5));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x00, baseJam));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();

    adapter.clearSentPackets();
    adapter.emitMessage(encodePosPacket(0x00, baseJam - 60));
    adapter.emitMessage(encodePosPacket(0x01, 5));
    await vi.advanceTimersByTimeAsync(200);
    adapter.emitMessage(encodePosPacket(0x00, baseJam - 90));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS - 150);
    await jamAssert;

    expect(
      adapter.sentPackets.some((p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x07),
    ).toBe(false);
    expect(
      adapter.sentPackets.some((p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x51 && p[7] === 0),
    ).toBe(true);
    expect(
      adapter.sentPackets.some((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x51 && p[7] === 0),
    ).toBe(true);
    expect(session.getState()).toBe('READY');
    expect(session.drive.isSteeringReady()).toBe(false);
  });

  it('defers IMU subscribe on connect/homing and enforces steer-center, coast-stop, and brake-release across rolling homing and speed cal', async () => {
    const adapter = new MockHubAdapter('42124-cal-trace-e2e', 'Technic Hub');
    const session = new VehicleSession(adapter);

    // Simulate 0x04 port-attach for 0x003B on 0x63 arriving mid-handshake
    const connectPromise = session.hub.connect();
    await flushMicrotasks();
    adapter.emitMessage(new Uint8Array([0x07, 0x00, 0x04, 0x63, 0x01, 0x3b, 0x00]));
    await flushMicrotasks();
    adapter.emitMessage(encodeBatteryPacket(90));
    await connectPromise;

    const imuSetups = () =>
      adapter.sentPackets.filter((p) => p[2] === 0x41 && p[3] === 0x63 && p[4] === 0x00);
    expect(imuSetups().length).toBe(0);

    adapter.clearSentPackets();

    const calPromise = session.calibration.runSteering();
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x00, -100));
    adapter.emitMessage(encodePosPacket(0x01, -26));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x00, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();

    // Pass 2 reaches +42, coasts -100 -> -145 and settles before Pass 2 return reverse, then commands centerPos +8 at STEER_MAX_POWER (75)
    adapter.emitMessage(encodePosPacket(0x00, -100));
    adapter.emitMessage(encodePosPacket(0x01, 42));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(120);
    adapter.emitMessage(encodePosPacket(0x00, -145));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flushMicrotasks();

    // Pass 2 return reverse reaches 0
    adapter.emitMessage(encodePosPacket(0x00, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();

    // Streaming steerPort +42 -> +8 delays final drive release until settled near centerPos = +8
    await vi.advanceTimersByTimeAsync(120);
    adapter.emitMessage(encodePosPacket(0x01, 30));
    await vi.advanceTimersByTimeAsync(120);
    adapter.emitMessage(encodePosPacket(0x01, 18));
    await vi.advanceTimersByTimeAsync(120);
    expect(
      adapter.sentPackets.some((p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x51 && p[7] === 0),
    ).toBe(false);
    adapter.emitMessage(encodePosPacket(0x00, 0));
    adapter.emitMessage(encodePosPacket(0x01, 8));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS + 25);

    const calRes = await calPromise;
    expect(calRes).toEqual({ leftLimit: -26, rightLimit: 42, centerPos: 8 });
    expect(imuSetups().length).toBe(0);

    // Final release on drivePort sends StartPower(0x00, 0)
    const drivePowerPkts = adapter.sentPackets.filter(
      (p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x51,
    );
    expect(drivePowerPkts[drivePowerPkts.length - 1][7]).toBe(0);
    const centerMovePkt = adapter.sentPackets.find(
      (p) =>
        p[2] === 0x81 &&
        p[3] === 0x01 &&
        p[5] === 0x0d &&
        new DataView(p.buffer).getInt32(6, true) === 8,
    );
    expect(centerMovePkt?.[11]).toBe(STEER_MAX_POWER);

    // 1m distance calibration subscribes IMU on start, centers steering with STEER_MAX_POWER, releases [127, 0], and disables IMU
    adapter.clearSentPackets();
    const speedPromise = session.calibration.startDistance();
    await flushMicrotasks();
    expect(imuSetups().filter((p) => p[9] === 0x01).length).toBe(1);
    await vi.advanceTimersByTimeAsync(DISTANCE_CAL_IMU_WAIT_MS);
    await flushMicrotasks();
    expect(session.calibration.getWarning()).toMatch(/unavailable/i);
    const speedTargetDeg = computeDistanceCalTargetDeg(75.1, 28 / 36);
    adapter.emitMessage(encodePosPacket(0x00, -speedTargetDeg));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await speedPromise;
    expect(imuSetups().filter((p) => p[9] === 0x00).length).toBe(1);
    expect(session.hub.getHeadingDeg()).toBeNull();

    const speedPowerPkts = adapter.sentPackets.filter(
      (p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x51,
    );
    expect(speedPowerPkts.map((p) => p[7])).toEqual([127, 0]);
  });

  it('deletes stored profile with obsolete steering fields on connect, keeps completed session steering across tire diameter changes, and aborts in-flight steering homing', async () => {
    globalThis.localStorage.setItem(
      'ctrlpp:hub:hub-e2e-scope',
      JSON.stringify({
        hubId: 'hub-e2e-scope',
        name: 'Scope Buggy',
        legoSetId: '42124',
        ledColor: 'green',
        tireDiameterMm: 75.1,
        steeringClampRatio: 0.75,
        defaultBrakeIntensity: 0.6,
        calibration: { leftLimit: 200, rightLimit: -50, centerPos: 999, kCal: 1.12 },
        lastConnectedAt: 5000,
      }),
    );

    const adapter = new MockHubAdapter('hub-e2e-scope', 'Technic Hub');
    const session = new VehicleSession(adapter);
    await connectWithBattery(session, adapter, 90);

    // Non-conforming profile with obsolete fields is deleted and freshly re-seeded; steering starts uncalibrated
    expect(session.hub.getProfile()?.name).toBe('Technic Hub');
    expect(session.hub.getProfile()?.calibration).toEqual({ kCal: 1.0 });
    expect(session.drive.isSteeringReady()).toBe(false);
    const persistedRaw = JSON.parse(
      globalThis.localStorage.getItem('ctrlpp:hub:hub-e2e-scope') ?? '{}',
    ) as Record<string, unknown>;
    expect(persistedRaw.calibration).toEqual({ kCal: 1.0 });
    expect('steeringClampRatio' in persistedRaw).toBe(false);
    expect('defaultBrakeIntensity' in persistedRaw).toBe(false);

    // Complete steering calibration (session-only) and save a non-default speed correction
    await completeRollingHoming(session, adapter, -90, 90);
    expect(session.drive.isSteeringReady()).toBe(true);

    const targetDeg = computeDistanceCalTargetDeg(75.1, 28 / 36);
    const speedRun1 = session.calibration.startDistance();
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(DISTANCE_CAL_IMU_WAIT_MS);
    await flushMicrotasks();
    const startAngle1 = session.drive.getDriveTelemetry()?.angleDeg ?? 0;
    adapter.emitMessage(encodePosPacket(0x00, startAngle1 - targetDeg));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await speedRun1;
    expect(session.getState()).toBe('READY');
    expect(session.hub.getProfile()?.calibration.kCal).toBe(1.0);
    await session.calibration.saveDistance(session.calibration.getDistanceTheoreticalMeters() * 1.12);
    expect(session.hub.getProfile()?.calibration.kCal).toBeCloseTo(1.12, 3);

    // Run a second distance calibration: resets kCal back to 1.0 and returns immediately to READY
    const speedRun2 = session.calibration.startDistance();
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(DISTANCE_CAL_IMU_WAIT_MS);
    await flushMicrotasks();
    const startAngle2 = session.drive.getDriveTelemetry()?.angleDeg ?? 0;
    adapter.emitMessage(encodePosPacket(0x00, startAngle2 - targetDeg));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await speedRun2;
    expect(session.getState()).toBe('READY');
    expect(session.hub.getProfile()?.calibration.kCal).toBe(1.0);

    // Changing tireDiameterMm resets kCal to 1.0 while keeping session steering ready
    await session.calibration.saveDistance(session.calibration.getDistanceTheoreticalMeters() * 1.08);
    expect(session.hub.getProfile()?.calibration.kCal).toBeCloseTo(1.08, 3);
    await session.hub.updateParameters('hub-e2e-scope', { tireDiameterMm: 81.6 });
    expect(session.hub.getProfile()?.calibration).toEqual({ kCal: 1.0 });
    expect(session.drive.isSteeringReady()).toBe(true);
    await expect(session.drive.setSteering(0.5)).resolves.toBeUndefined();

    // Changing tireDiameterMm during an in-flight steering calibration aborts the stale run
    const inFlightSteer = session.calibration.runSteering();
    const abortAssert = expect(inFlightSteer).rejects.toThrow(/invalidated|aborted/i);
    await flushMicrotasks();
    expect(session.getState()).toBe('CALIBRATING');
    await session.hub.updateParameters('hub-e2e-scope', { tireDiameterMm: 75.1 });
    await abortAssert;
    expect(session.getState()).toBe('READY');
    expect(session.drive.isSteeringReady()).toBe(false);

    // Re-calibrate, disconnect, and reconnect: session starts uncalibrated without persisted steering limits
    await completeRollingHoming(session, adapter, -90, 90);
    expect(session.drive.isSteeringReady()).toBe(true);

    await session.hub.disconnect();
    await connectWithBattery(session, adapter, 90);
    expect(session.drive.isSteeringReady()).toBe(false);
    expect(session.calibration.getLastSteeringCalibrationResult()).toBeNull();
    await expect(session.drive.setSteering(0.2)).rejects.toThrow(/not calibrated/i);
  });

  it('counter-steers 2026-12-08 floor yaw drift despite steady centerPos encoder, reverses sign, and returns to centerPos on brake', async () => {
    const adapter = new MockHubAdapter('hub-floor-drift-20261208', 'Technic Hub');
    const session = new VehicleSession(adapter);
    session.debugLog.setEnabled(true);
    await connectWithBattery(session, adapter, 95);

    const cal = await completeRollingHoming(session, adapter, -36, 44);
    expect(cal).toEqual({ leftLimit: -36, rightLimit: 44, centerPos: 4 });

    // Drive forward at 0.72 m/s immediately without manual setSteering(0) -> remembers straight intention & activates IMU
    adapter.clearSentPackets();
    await session.drive.setSpeed(0.72);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));

    let driveDeg = session.drive.getDriveTelemetry()?.angleDeg ?? 0;
    // Steer encoder holds steady at centerPos (4) across 300 ms settle while body travels forward
    for (let step = 0; step < 7; step += 1) {
      await vi.advanceTimersByTimeAsync(45);
      driveDeg -= 38;
      adapter.emitMessage(encodePosPacket(0x00, driveDeg));
      adapter.emitMessage(encodePosPacket(0x01, 4));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    }
    expect(session.drive.getHeadingHoldStatus()?.active).toBe(true);

    // Body yaw drifts counter-clockwise while steering encoder remains near 4 -> clockwise (> 4) hold commands sent at <= 10 Hz
    let rawYaw = 0;
    for (let step = 0; step < 8; step += 1) {
      await vi.advanceTimersByTimeAsync(45);
      driveDeg -= 38;
      rawYaw += 2;
      adapter.emitMessage(encodePosPacket(0x00, driveDeg));
      adapter.emitMessage(encodePosPacket(0x01, 4));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, rawYaw, 0, 0));
      await flushMicrotasks();
    }

    const fwdHoldPositions = adapter.sentPackets
      .filter((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x0d)
      .map((p) => new DataView(p.buffer).getInt32(6, true));
    expect(fwdHoldPositions.length).toBeGreaterThanOrEqual(1);
    expect(fwdHoldPositions.length).toBeLessThanOrEqual(Math.ceil((360 / 1000) * HEADING_HOLD_MAX_HZ) + 1);
    expect(fwdHoldPositions.every((pos) => pos > 4 && pos <= 44)).toBe(true);

    // Reverse without manual setSteering -> keeps straight intention, captures new reverse ref, and flips sign (< 4 on CCW drift)
    adapter.clearSentPackets();
    await session.drive.setSpeed(-0.5);
    await vi.advanceTimersByTimeAsync(HEADING_HOLD_SETTLE_MS);
    driveDeg += 100;
    adapter.emitMessage(encodePosPacket(0x00, driveDeg));
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, rawYaw, 0, 0));

    for (let step = 0; step < 5; step += 1) {
      await vi.advanceTimersByTimeAsync(110);
      driveDeg += 45;
      rawYaw += 3; // CCW drift
      adapter.emitMessage(encodePosPacket(0x00, driveDeg));
      adapter.emitMessage(encodePosPacket(0x01, 4));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, rawYaw, 0, 0));
      await flushMicrotasks();
    }

    const revHoldPositions = adapter.sentPackets
      .filter((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x0d)
      .map((p) => new DataView(p.buffer).getInt32(6, true));
    expect(revHoldPositions.length).toBeGreaterThanOrEqual(1);
    expect(revHoldPositions.every((pos) => pos < 4 && pos >= -36)).toBe(true);

    // Full brake returns steering once to centerPos (4), unsubscribes IMU, clears heading, and logs HeadingHold state transitions
    adapter.clearSentPackets();
    const brakeDone = session.drive.brake('full');
    await vi.advanceTimersByTimeAsync(500);
    adapter.emitMessage(encodePosPacket(0x00, driveDeg));
    await vi.advanceTimersByTimeAsync(500);
    expect(await brakeDone).toEqual({ completed: true });
    expect(session.drive.getHeadingHoldStatus()).toBeNull();
    expect(session.hub.getHeadingDeg()).toBeNull();
    expect(
      adapter.sentPackets.some(
        (p) => p[2] === 0x41 && p[3] === HUB_IMU_ORIENTATION_PORT && p[9] === 0x00,
      ),
    ).toBe(true);

    const recenterCmds = adapter.sentPackets
      .filter((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x0d)
      .map((p) => new DataView(p.buffer).getInt32(6, true));
    expect(recenterCmds).toEqual([4]);

    const entries = session.debugLog.getEntries();
    expect(entries.some((e) => e.dir === 'state' && e.tag === 'HeadingHold' && e.detail?.includes('dir=fwd'))).toBe(true);
    expect(entries.some((e) => e.dir === 'state' && e.tag === 'HeadingHold' && e.detail?.includes('dir=rev'))).toBe(true);
    expect(entries.some((e) => e.dir === 'state' && e.tag === 'HeadingHold' && e.detail === 'disengage reason=stopped')).toBe(true);
  });

  it('keeps heading hold alive via 120 ms quiet IMU keepalive polls while driving dead straight and clears IMU on setSpeed(0)', async () => {
    const adapter = new MockHubAdapter('hub-e2e-keepalive', 'Technic Hub');
    const session = new VehicleSession(adapter);
    await connectWithBattery(session, adapter, 95);
    await completeRollingHoming(session, adapter, -36, 44);

    let driveDeg = session.drive.getDriveTelemetry()?.angleDeg ?? 0;
    await session.drive.setSpeed(0.6);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));

    await vi.advanceTimersByTimeAsync(150);
    driveDeg -= 50;
    adapter.emitMessage(encodePosPacket(0x00, driveDeg));
    await vi.advanceTimersByTimeAsync(150);
    driveDeg -= 50;
    adapter.emitMessage(encodePosPacket(0x00, driveDeg));
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    expect(session.drive.getHeadingHoldStatus()?.active).toBe(true);

    // Steady dead-straight travel > 400 ms (4 x 120 ms) relies solely on 120 ms keepalive polls
    for (let cycle = 0; cycle < 4; cycle += 1) {
      adapter.clearSentPackets();
      await vi.advanceTimersByTimeAsync(100);
      await flushMicrotasks();
      expect(
        adapter.sentPackets.some((p) => p[2] === 0x21 && p[3] === HUB_IMU_ORIENTATION_PORT),
      ).toBe(false);

      await vi.advanceTimersByTimeAsync(20);
      await flushMicrotasks();
      expect(
        adapter.sentPackets.some((p) => p[2] === 0x21 && p[3] === HUB_IMU_ORIENTATION_PORT),
      ).toBe(true);

      driveDeg -= 40;
      adapter.emitMessage(encodePosPacket(0x00, driveDeg));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
      await flushMicrotasks();
      expect(session.drive.getHeadingHoldStatus()?.active).toBe(true);
    }

    adapter.clearSentPackets();
    await session.drive.setSpeed(0);
    await flushMicrotasks();
    expect(
      adapter.sentPackets.some(
        (p) => p[2] === 0x41 && p[3] === HUB_IMU_ORIENTATION_PORT && p[9] === 0x00,
      ),
    ).toBe(true);
    expect(session.drive.getHeadingHoldStatus()).toBeNull();
    expect(session.hub.getHeadingDeg()).toBeNull();
  });

  it('disconnects immediately at shortened watchdog deadline when an ordinary WebBLE write hangs mid-motion', async () => {
    let hangWrites = false;
    let writeCalls = 0;
    const gattDisconnectSpy = vi.fn();

    class FakeCharacteristic extends EventTarget {
      uuid = '00001624-1212-efde-1623-785feabcd123';
      value?: DataView;
      async startNotifications(): Promise<unknown> {
        return this;
      }
      async writeValueWithResponse(): Promise<void> {
        writeCalls += 1;
        if (hangWrites) {
          return new Promise<void>(() => undefined);
        }
      }
    }

    const characteristic = new FakeCharacteristic();
    const device = new EventTarget() as EventTarget & {
      id: string;
      name: string;
      gatt: {
        connected: boolean;
        connect: () => Promise<unknown>;
        disconnect: () => void;
        getPrimaryService: () => Promise<{ getCharacteristic: () => Promise<FakeCharacteristic> }>;
      };
    };
    const gatt = {
      connected: true,
      connect: async () => gatt,
      disconnect: () => {
        if (!gatt.connected) {
          return;
        }
        gatt.connected = false;
        gattDisconnectSpy();
        device.dispatchEvent(new Event('gattserverdisconnected'));
      },
      getPrimaryService: async () => ({
        getCharacteristic: async () => characteristic,
      }),
    };
    device.id = 'hub-track-a-wd';
    device.name = 'Technic Hub';
    device.gatt = gatt;
    vi.stubGlobal('navigator', {
      bluetooth: {
        requestDevice: async () => device,
      },
    });

    const session = new VehicleSession(new WebBleHubAdapter());
    const connectPromise = session.hub.connect();
    await flushMicrotasks();
    const batteryPkt = encodeBatteryPacket(88);
    characteristic.value = new DataView(batteryPkt.buffer, batteryPkt.byteOffset, batteryPkt.byteLength);
    characteristic.dispatchEvent(new Event('characteristicvaluechanged'));
    await connectPromise;

    await session.drive.setSpeed(0.6);
    expect(session.getState()).toBe('DRIVING');

    // Elapse 700 ms without motor feedback -> 300 ms (< 500 ms) remains on the 1000 ms watchdog
    await vi.advanceTimersByTimeAsync(700);
    hangWrites = true;

    const cmd1 = session.drive.setSpeed(0.4);
    const cmd2 = session.hub.setLed('red');
    const cmd1Assert = expect(cmd1).rejects.toThrow(/timed out after 300 ms/i);
    const cmd2Assert = expect(cmd2).rejects.toThrow(/timed out|disconnected/i);

    // Fails at 300 ms deadline instead of waiting GATT_WRITE_TIMEOUT_MS (500 ms)
    expect(GATT_WRITE_TIMEOUT_MS).toBe(500);
    await vi.advanceTimersByTimeAsync(300);
    await cmd1Assert;
    await cmd2Assert;

    expect(gattDisconnectSpy).toHaveBeenCalledTimes(1);
    expect(session.getState()).toBe('DISCONNECTED');

    const writesAtDisconnect = writeCalls;
    await expect(session.hub.setLed('blue')).rejects.toThrow(/DISCONNECTED|not connected/i);
    expect(writeCalls).toBe(writesAtDisconnect);
  });

  it('completes 42124 full brake and brake step over the same 800 ms cubic ease-out ramp', async () => {
    const adapter = new MockHubAdapter('42124-ease-out-brake', 'Technic Hub');
    const session = new VehicleSession(adapter);
    await connectWithBattery(session, adapter, 95);

    // Cruise forward at full speed (~1.27 m/s)
    await session.drive.setSpeed(session.drive.getMaxSpeedMps());
    let driveAngle = 0;
    for (let i = 0; i < 15; i += 1) {
      await vi.advanceTimersByTimeAsync(45);
      driveAngle -= 70;
      adapter.emitMessage(encodePosPacket(0x00, driveAngle));
    }
    const startSpeedMps = session.drive.getCurrentSpeedMps();
    expect(startSpeedMps).toBeGreaterThan(0.8);

    // Full brake finishes within 800 ms with larger initial speed drop than tail drop
    adapter.clearSentPackets();
    const fullBrake = session.drive.brake('full');
    let elapsedMs = 0;
    while (elapsedMs < BRAKE_FULL_STOP_DURATION_MS && session.getState() === 'DRIVING') {
      await vi.advanceTimersByTimeAsync(1000 / BRAKE_TICK_HZ);
      elapsedMs += 1000 / BRAKE_TICK_HZ;
    }
    expect(await fullBrake).toEqual({ completed: true });
    expect(elapsedMs).toBeLessThanOrEqual(BRAKE_FULL_STOP_DURATION_MS);
    expect(session.getState()).toBe('READY');

    const fullSpeeds = adapter.sentPackets
      .filter((p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x07)
      .map((p) => Math.abs(new DataView(p.buffer).getInt8(6)));
    expect(fullSpeeds.length).toBeGreaterThanOrEqual(4);
    expect(100 - fullSpeeds[0]).toBeGreaterThan(fullSpeeds[fullSpeeds.length - 2] - fullSpeeds[fullSpeeds.length - 1]);
    expect(
      adapter.sentPackets.some((p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x51 && p[7] === 127),
    ).toBe(true);

    // Brake step uses the same fixed 800 ms ramp (not a shorter proportional one) without engaging brake hold
    await session.drive.setSpeed(session.drive.getMaxSpeedMps());
    for (let i = 0; i < 15; i += 1) {
      await vi.advanceTimersByTimeAsync(45);
      driveAngle -= 70;
      adapter.emitMessage(encodePosPacket(0x00, driveAngle));
    }
    adapter.clearSentPackets();
    let stepSettled = false;
    const partialBrake = session.drive.brake('step').then((result) => {
      stepSettled = true;
      return result;
    });
    await vi.advanceTimersByTimeAsync(BRAKE_FULL_STOP_DURATION_MS - 1000 / BRAKE_TICK_HZ);
    expect(stepSettled).toBe(false);
    await vi.advanceTimersByTimeAsync(1000 / BRAKE_TICK_HZ);
    expect(await partialBrake).toEqual({ completed: true });
    expect(session.getState()).toBe('DRIVING');
    expect(
      adapter.sentPackets.some((p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x51 && p[7] === 127),
    ).toBe(false);
  });

  it('releases 42124 full-lock steering buzz to passive brake (127) in READY and DRIVING and cancels on override or E-STOP', async () => {
    const adapter = new MockHubAdapter('42124-steer-release-e2e', 'Technic Hub');
    const session = new VehicleSession(adapter);
    await connectWithBattery(session, adapter, 95);
    await completeRollingHoming(session, adapter, -33, 40);

    const getSteerPowers = () =>
      adapter.sentPackets
        .filter((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x51)
        .map((p) => new DataView(p.buffer).getInt8(7));

    // 1. Stationary full-left in READY stalls short at -26 deg with +-1 deg chatter -> releases with 127 at 250 ms
    adapter.clearSentPackets();
    await session.drive.setSteering(-1);
    await vi.advanceTimersByTimeAsync(40);
    adapter.emitMessage(encodePosPacket(0x01, -26));
    await vi.advanceTimersByTimeAsync(110);
    adapter.emitMessage(encodePosPacket(0x01, -25));
    await vi.advanceTimersByTimeAsync(100);
    adapter.emitMessage(encodePosPacket(0x01, -26));
    expect(getSteerPowers()).toEqual([]);
    await vi.advanceTimersByTimeAsync(50);
    await flushMicrotasks();
    expect(getSteerPowers()).toEqual([STEER_RELEASE_POWER]);

    // 2. Manual turn while DRIVING keeps active hold (no passive-brake release) until returning to READY
    await session.drive.setSpeed(0.6);
    let driveDeg = session.drive.getDriveTelemetry()?.angleDeg ?? 0;
    const feedDrive = () => {
      driveDeg -= 40;
      adapter.emitMessage(encodePosPacket(0x00, driveDeg));
    };

    adapter.clearSentPackets();
    await session.drive.setSteering(1);
    await vi.advanceTimersByTimeAsync(100);
    feedDrive();
    adapter.emitMessage(encodePosPacket(0x01, 32));
    await vi.advanceTimersByTimeAsync(STEER_STALL_SETTLE_MS - 25);
    feedDrive();
    expect(getSteerPowers()).toEqual([]);
    await vi.advanceTimersByTimeAsync(25);
    await flushMicrotasks();
    expect(session.getState()).toBe('DRIVING');
    expect(getSteerPowers()).toEqual([]);

    // Returning to READY arms the passive-brake settle release
    await session.drive.setSpeed(0);
    await vi.advanceTimersByTimeAsync(STEER_STALL_SETTLE_MS);
    await flushMicrotasks();
    expect(session.getState()).toBe('READY');
    expect(getSteerPowers()).toEqual([STEER_RELEASE_POWER]);

    // 3. Rapid steering override and E-STOP suppress stale passive-brake writes
    adapter.clearSentPackets();
    await session.drive.setSteering(-0.6);
    await vi.advanceTimersByTimeAsync(180);
    await session.drive.setSteering(0.6);
    await vi.advanceTimersByTimeAsync(120);
    expect(getSteerPowers()).toEqual([]);
    await session.drive.emergencyStop();
    await vi.advanceTimersByTimeAsync(STEER_STALL_SETTLE_MS + 50);
    expect(getSteerPowers()).toEqual([0]);
  });

  it('runs multi-pass straight-tracking trim convergence, exact post-coast return, confirmed center update, heading-hold 1m drive, and kCal save', async () => {
    const adapter = new MockHubAdapter('hub-e2e-trim-ok', 'Buggy');
    const session = new VehicleSession(adapter);
    session.debugLog.setEnabled(true);
    await connectWithBattery(session, adapter, 92);

    await completeRollingHoming(session, adapter, -90, 90);
    adapter.emitMessage(encodePosPacket(0x01, 0));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);

    const trimDeg = computeDistanceCalTargetDeg(75.1, 28 / 36, DISTANCE_CAL_TRIM_METERS);
    const targetDeg = computeDistanceCalTargetDeg(75.1, 28 / 36);
    adapter.clearSentPackets();

    adapter.echoSteerGoTos();
    const distPromise = session.calibration.startDistance();
    await flushMicrotasks();
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    await flushMicrotasks();
    expect(session.drive.getHeadingHoldStatus()).toBeNull();

    // Pass 1: rolls trimDeg + 25 deg coast -> drifts +12° clockwise (raw -12 for imuYawPolarity=-1) -> reverses exact trimDeg + 25 to 0
    adapter.emitMessage(encodePosPacket(0x00, -trimDeg));
    await flushMicrotasks();
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -12, 0, 0));
    await vi.advanceTimersByTimeAsync(125);
    adapter.emitMessage(encodePosPacket(0x00, -trimDeg - 25));
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -12, 0, 0));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flushMicrotasks();
    // Returns exact post-coast travel back to 0
    adapter.emitMessage(encodePosPacket(0x00, 0));
    await vi.advanceTimersByTimeAsync(120);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -12, 0, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flushMicrotasks();
    expect(session.drive.getHeadingHoldStatus()).toBeNull();

    // Pass 2: centered at -4 (round(-12 * 0.35)), rolls with +1° drift (raw -13) -> reverses to 0 -> commits center -4 and launches 1m drive with HH
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -12, 0, 0));
    adapter.emitMessage(encodePosPacket(0x01, -4));
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x00, -trimDeg));
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -13, 0, 0));
    await vi.advanceTimersByTimeAsync(120);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -13, 0, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x00, 0));
    await vi.advanceTimersByTimeAsync(120);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -13, 0, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flushMicrotasks();

    expect(session.calibration.getLastSteeringCalibrationResult()).toEqual({
      leftLimit: -90,
      rightLimit: 90,
      centerPos: -4,
    });
    // Initial centering, then each trim pass pre-loads 10° below its candidate (backlash) before moving onto it
    expect(
      adapter.sentPackets
        .filter((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x0d)
        .map((p) => new DataView(p.buffer).getInt32(6, true))
        .slice(0, 5),
    ).toEqual([0, -10, 0, -14, -4]);
    expect(session.calibration.getWarning()).toBeNull();
    expect(session.drive.getHeadingHoldStatus()).toEqual({
      active: true,
      referenceHeadingDeg: 13,
      errorDeg: 0,
      correctionNorm: 0,
    });

    // Complete 1.0 m run, save empirical distance, verify confirmed center used by manual steering
    adapter.emitMessage(encodePosPacket(0x00, -targetDeg));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await distPromise;

    expect(session.getState()).toBe('READY');
    expect(session.hub.getProfile()?.calibration.kCal).toBe(1.0);
    const saved = await session.calibration.saveDistance(1.05);
    expect(saved.calibration.kCal).toBeCloseTo(1.05, 2);
    expect(session.getState()).toBe('READY');

    adapter.clearSentPackets();
    await session.drive.setSteering(0);
    const centerCmd = adapter.sentPackets.find((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x0d);
    expect(centerCmd ? new DataView(centerCmd.buffer).getInt32(6, true) : null).toBe(-4);
  });

  it('handles 5-pass non-convergence, obstacle shrink/insufficient space, 15° early veer, fallback warning lifecycle, and mid-trim epoch/E-STOP aborts', async () => {
    const adapter = new MockHubAdapter('hub-e2e-trim-edge', 'Buggy');
    const session = new VehicleSession(adapter);
    await connectWithBattery(session, adapter, 92);
    await completeRollingHoming(session, adapter, -90, 90);
    adapter.emitMessage(encodePosPacket(0x01, 0));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);

    const trimDeg = computeDistanceCalTargetDeg(75.1, 28 / 36, DISTANCE_CAL_TRIM_METERS);
    const minTrimDeg = computeDistanceCalTargetDeg(75.1, 28 / 36, DISTANCE_CAL_TRIM_MIN_METERS);
    const targetDeg = computeDistanceCalTargetDeg(75.1, 28 / 36);
    let drivePos = 0;

    // 1. Obstacle shrink (0.75x) + 15 deg early veer cutoff -> returns exact travel and converges on pass 2
    adapter.echoSteerGoTos();
    const edgeRun = session.calibration.startDistance();
    await flushMicrotasks();
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    await flushMicrotasks();
    const obsDeg = Math.ceil(minTrimDeg / 0.75) + 20;
    adapter.emitMessage(encodePosPacket(0x00, drivePos - obsDeg));
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -10, 0, 0));
    await vi.advanceTimersByTimeAsync(125);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -10, 0, 0));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS - 125);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(120);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -10, 0, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x00, drivePos));
    await vi.advanceTimersByTimeAsync(120);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -10, 0, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flushMicrotasks();

    // Retry pass 1 stops early at 15 deg veer after 60 deg -> reverses exact 60 deg -> adjusts center to -5
    adapter.emitMessage(encodePosPacket(0x00, drivePos - 60));
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -25, 0, 0));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(120);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -25, 0, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x00, drivePos));
    await vi.advanceTimersByTimeAsync(120);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -25, 0, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flushMicrotasks();

    // Pass 2 at -5 completes shrunk roll straight
    const shrunkDeg = Math.floor(obsDeg * 0.75);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -25, 0, 0));
    adapter.emitMessage(encodePosPacket(0x01, -5));
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x00, drivePos - shrunkDeg));
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -25, 0, 0));
    await vi.advanceTimersByTimeAsync(120);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -25, 0, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x00, drivePos));
    await vi.advanceTimersByTimeAsync(120);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -25, 0, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flushMicrotasks();
    expect(session.calibration.getLastSteeringCalibrationResult()?.centerPos).toBe(-5);

    drivePos -= targetDeg;
    adapter.emitMessage(encodePosPacket(0x00, drivePos));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await edgeRun;
    await session.calibration.saveDistance(1.0);

    // 2. Insufficient clear space aborts cleanly without starting 1m drive
    adapter.clearSentPackets();
    const tightRun = session.calibration.startDistance();
    const tightAssert = expect(tightRun).rejects.toThrow(/clear space/i);
    await flushMicrotasks();
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -25, 0, 0));
    await flushMicrotasks();
    adapter.emitMessage(encodePosPacket(0x00, drivePos - 50));
    await vi.advanceTimersByTimeAsync(125);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -25, 0, 0));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS - 125);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(120);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -25, 0, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await tightAssert;
    expect(session.getState()).toBe('READY');
    expect(session.calibration.getLastSteeringCalibrationResult()?.centerPos).toBe(-5);
    expect(
      adapter.sentPackets.some(
        (p) =>
          p[2] === 0x81 &&
          p[3] === 0x00 &&
          p[5] === 0x07 &&
          Math.abs(new DataView(p.buffer).getInt8(6)) === DISTANCE_CAL_DRIVE_SPEED,
      ),
    ).toBe(false);

    // 3. 5-pass non-convergence aborts cleanly and keeps confirmed center (-5) unchanged
    drivePos = session.drive.getDriveTelemetry()?.angleDeg ?? drivePos;
    adapter.clearSentPackets();
    const failRun = session.calibration.startDistance();
    const failAssert = expect(failRun).rejects.toThrow(/5 passes/i);
    await flushMicrotasks();
    let candCenter = -5;
    let rawYaw = -25;
    for (let i = 0; i < 5; i += 1) {
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, rawYaw, 0, 0));
      adapter.emitMessage(encodePosPacket(0x01, candCenter));
      await flushMicrotasks();
      adapter.emitMessage(encodePosPacket(0x00, drivePos - trimDeg));
      rawYaw -= 5;
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, rawYaw, 0, 0));
      await vi.advanceTimersByTimeAsync(120);
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, rawYaw, 0, 0));
      await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
      await flushMicrotasks();
      adapter.emitMessage(encodePosPacket(0x00, drivePos));
      await vi.advanceTimersByTimeAsync(120);
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, rawYaw, 0, 0));
      await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
      await flushMicrotasks();
      candCenter -= 2;
    }
    await failAssert;
    expect(session.getState()).toBe('READY');
    expect(session.calibration.getLastSteeringCalibrationResult()?.centerPos).toBe(-5);
    adapter.emitMessage(encodePosPacket(0x01, -5));

    // 4. Mid-trim epoch change and mid-trim E-STOP abort without starting 1m drive
    const epochRun = session.calibration.startDistance();
    const epochAssert = expect(epochRun).rejects.toThrow(/invalidated|aborted/i);
    await flushMicrotasks();
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, rawYaw, 0, 0));
    await flushMicrotasks();
    await session.hub.updateParameters('hub-e2e-trim-edge', { tireDiameterMm: 80 });
    await epochAssert;
    expect(session.getState()).toBe('READY');

    const estopRun = session.calibration.startDistance();
    const estopAssert = expect(estopRun).rejects.toThrow(/aborted/i);
    await flushMicrotasks();
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, rawYaw, 0, 0));
    await flushMicrotasks();
    await session.drive.emergencyStop();
    await estopAssert;
    expect(session.getState()).toBe('EMERGENCY_STOP');
    await session.drive.resetEmergencyStop();

    // 5. Missing IMU 500 ms fallback warning lifecycle (dismiss, clear on disconnect)
    const disconnectFirst = session.hub.disconnect();
    await vi.advanceTimersByTimeAsync(WATCHDOG_TIMEOUT_MS);
    await disconnectFirst;
    const noImuAdapter = new MockHubAdapter('hub-e2e-noimu-warn', 'Buggy');
    const noImuSession = new VehicleSession(noImuAdapter);
    await connectWithBattery(noImuSession, noImuAdapter, 90);
    await completeRollingHoming(noImuSession, noImuAdapter, -90, 90);
    noImuAdapter.emitMessage(encodePosPacket(0x01, 0));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);

    const warnRun = noImuSession.calibration.startDistance();
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(DISTANCE_CAL_IMU_WAIT_MS);
    await flushMicrotasks();
    expect(noImuSession.calibration.getWarning()).toMatch(/unavailable/i);
    noImuAdapter.emitMessage(encodePosPacket(0x00, -targetDeg));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await warnRun;
    noImuSession.calibration.clearWarning();
    expect(noImuSession.calibration.getWarning()).toBeNull();
    await noImuSession.calibration.saveDistance(1.0);

    const warnRun2 = noImuSession.calibration.startDistance();
    const warn2Assert = expect(warnRun2).rejects.toThrow(/disconnected/i);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(DISTANCE_CAL_IMU_WAIT_MS);
    await flushMicrotasks();
    expect(noImuSession.calibration.getWarning()).not.toBeNull();
    const disconnectSecond = noImuSession.hub.disconnect();
    await vi.advanceTimersByTimeAsync(WATCHDOG_TIMEOUT_MS);
    await disconnectSecond;
    await warn2Assert;
    expect(noImuSession.calibration.getWarning()).toBeNull();
  });

  it('estimates battery from the chemistry curve end to end, ignores load sag, re-evaluates on chemistry switch, and gates E-STOP on connection', async () => {
    const adapter = new MockHubAdapter('42124-battery-curves', 'Technic Hub');
    const session = new VehicleSession(adapter);

    // Disconnected: E-STOP unavailable for UI, direct call is a safe local no-op without BLE writes
    expect(session.getCapabilities().canEmergencyStop).toBe(false);
    await session.drive.emergencyStop();
    expect(session.getState()).toBe('DISCONNECTED');
    expect(adapter.sentPackets).toHaveLength(0);

    // Before any voltage arrives, effective battery falls back to raw hub 0x06
    await connectWithBattery(session, adapter, 85);
    expect(session.getCapabilities().canEmergencyStop).toBe(true);
    expect(session.hub.getBatteryPct()).toBe(85);
    expect(session.hub.getHubBatteryPct()).toBe(85);
    expect(session.hub.getVoltageMv()).toBeNull();

    // Idle 7.63 V on alkaline -> 50%, raw hub stays independent
    adapter.emitMessage(encodeBatteryPacket(100));
    adapter.emitMessage(encodeVoltagePacket(7630));
    expect(session.hub.getHubBatteryPct()).toBe(100);
    expect(Math.abs((session.hub.getVoltageMv() ?? 0) - 7630)).toBeLessThanOrEqual(3);
    expect(session.hub.getBatteryPct()).toBe(50);

    // Motor-load sag while driving updates live voltage only; no false cutoff
    await session.drive.setSpeed(0.5);
    expect(session.getState()).toBe('DRIVING');
    adapter.emitMessage(encodeVoltagePacket(6000));
    await flushMicrotasks();
    expect(Math.abs((session.hub.getVoltageMv() ?? 0) - 6000)).toBeLessThanOrEqual(3);
    expect(session.hub.getBatteryPct()).toBe(50);
    expect(session.drive.isLowBatteryCutoff()).toBe(false);
    expect(session.getState()).toBe('DRIVING');
    await session.drive.setSpeed(0);
    expect(session.getState()).toBe('READY');

    // Pack drifts down to 6.80 V at rest (EMA converges): alkaline stays above cutoff
    for (let i = 0; i < 40; i += 1) {
      adapter.emitMessage(encodeVoltagePacket(6800));
    }
    await flushMicrotasks();
    expect(session.hub.getBatteryPct()).toBeGreaterThanOrEqual(18);
    expect(session.drive.isLowBatteryCutoff()).toBe(false);
    expect(session.getState()).toBe('READY');

    // Switching to NiMH live re-maps 6.80 V to ~4% and latches the cutoff immediately
    const profile = session.hub.getProfile();
    expect(profile?.batteryType).toBe('alkaline');
    await session.hub.updateParameters(profile?.hubId ?? '', { batteryType: 'nimh' });
    await flushMicrotasks();
    expect(session.hub.getProfile()?.batteryType).toBe('nimh');
    expect(session.hub.getBatteryPct()).toBe(4);
    expect(session.drive.isLowBatteryCutoff()).toBe(true);
    expect(session.getState()).toBe('EMERGENCY_STOP');
    expect(session.getCapabilities().canResume).toBe(false);
    await expect(session.drive.resetEmergencyStop()).rejects.toThrow(/battery/i);

    await session.hub.disconnect();
    expect(session.getCapabilities().canEmergencyStop).toBe(false);
  });

  it('runs closed-loop U-turns end to end: wall-stall K-turn, trapped corridor, and teleop/reset preemption without stale packets', async () => {
    const adapter = new MockHubAdapter('hub-int-uturn', 'Buggy');
    const session = new VehicleSession(adapter);
    await connectWithBattery(session, adapter, 90);
    await completeRollingHoming(session, adapter, -90, 90);
    await vi.advanceTimersByTimeAsync(2000);

    const sim = { angle: session.drive.getDriveTelemetry()?.angleDeg ?? 0, raw: 0 };
    const step = async (ms: number, fn?: (s: typeof sim) => void) => {
      for (let t = 0; t < ms; t += 25) {
        fn?.(sim);
        adapter.emitMessage(encodePosPacket(0x00, sim.angle));
        adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, sim.raw, 0, 0));
        await vi.advanceTimersByTimeAsync(25);
      }
    };
    const start = async (direction: 'left' | 'right') => {
      sim.raw = 0;
      adapter.clearSentPackets();
      const p = session.drive.runUTurn(direction);
      await flushMicrotasks();
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
      await flushMicrotasks();
      expect(session.getState()).toBe('DRIVING');
      await step(UTURN_STEER_SETTLE_MS + 25);
      return { p };
    };
    const steerTargets = () =>
      adapter.sentPackets
        .filter((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x0d)
        .map((p) => new DataView(p.buffer).getInt32(6, true));

    // 1) Narrow space: leg 1 hits a wall at 95°, reverses with opposite lock, finishes at >= 172°
    {
      const { p } = await start('left');
      await step(1000, (s) => {
        s.raw = Math.min(95, s.raw + 4);
        s.angle -= 4;
      });
      await step(UTURN_STALL_WINDOW_MS + 100); // wall contact: encoder frozen
      expect(session.drive.isBlocked()).toBe(false);
      await step(UTURN_STEER_SETTLE_MS + 25);
      await step(2000, (s) => {
        s.raw = Math.min(176, s.raw + 4);
        s.angle += 4;
      });
      const result = await p;
      expect(result).toMatchObject({ completed: true, reason: 'target_reached', legsUsed: 2 });
      expect(steerTargets()).toEqual([-90, 90, 0]);
      expect(session.getState()).toBe('READY');
      expect(session.hub.getHeadingDeg()).toBeNull();
    }

    // 2) Trapped corridor: two consecutive dead stalls abort as trapped in Ready, centered
    {
      const { p } = await start('right');
      await step(UTURN_STALL_GRACE_MS + UTURN_STALL_WINDOW_MS + 50);
      await step(UTURN_STEER_SETTLE_MS + 25);
      await step(UTURN_STALL_GRACE_MS + UTURN_STALL_WINDOW_MS + 50);
      const result = await p;
      expect(result).toMatchObject({ completed: false, reason: 'trapped', legsUsed: 2 });
      expect(steerTargets()).toEqual([90, -90, 0]);
      expect(session.getState()).toBe('READY');
    }

    // 3) Brake preempts mid-turn: aborted, ramps to a held stop, no maneuver packets afterwards
    {
      const { p } = await start('left');
      await step(300, (s) => {
        s.raw += 2;
        s.angle -= 6;
      });
      const brake = session.drive.brake('full');
      expect((await p).reason).toBe('aborted');
      await step(1500);
      expect(await brake).toEqual({ completed: true });
      expect(session.getState()).toBe('READY');
      expect(steerTargets()).toEqual([-90]);
      const after = adapter.sentPackets.length;
      await step(7000);
      // Only the passive steering release may follow; no drive or GoTo commands
      expect(
        adapter.sentPackets.slice(after).filter((p) => p[2] === 0x81 && !(p[3] === 0x01 && p[5] === 0x51)),
      ).toEqual([]);
    }

    // 4) Calibration reset mid-turn aborts, parks in Ready, and invalidates steering readiness
    {
      const { p } = await start('right');
      await step(200, (s) => {
        s.raw -= 2;
        s.angle -= 4;
      });
      await session.calibration.reset();
      expect((await p).reason).toBe('aborted');
      expect(session.getState()).toBe('READY');
      expect(session.drive.isSteeringReady()).toBe(false);
      expect(session.getCapabilities().canRunUTurn).toBe(false);
      const after = adapter.sentPackets.length;
      await step(7000);
      expect(adapter.sentPackets.slice(after).filter((p) => p[2] === 0x81)).toEqual([]);
    }
  });

  it('Issue #60: makes 1m distance calibration non-blocking (resets kCal=1.0, returns to Ready) and allows saving kCal anytime outside Calibrating', async () => {
    const adapter = new MockHubAdapter('hub-e2e-issue-60', 'Buggy');
    const session = new VehicleSession(adapter);
    await connectWithBattery(session, adapter, 88);

    // 1) Save distance correction in READY before any steering or 1m calibration (zero BLE writes)
    expect(session.getCapabilities().canSaveDistanceCalibration).toBe(true);
    adapter.clearSentPackets();
    const expectedM = session.calibration.getDistanceTheoreticalMeters();
    const savedReady = await session.calibration.saveDistance(expectedM * 1.12);
    expect(savedReady.calibration.kCal).toBeCloseTo(1.12, 3);
    expect(session.getState()).toBe('READY');
    expect(adapter.sentPackets.length).toBe(0);

    // 2) Save distance correction in DRIVING and EMERGENCY_STOP (zero BLE writes, state unchanged)
    await session.drive.setSpeed(0.4);
    expect(session.getState()).toBe('DRIVING');
    adapter.clearSentPackets();
    const savedDriving = await session.calibration.saveDistance(expectedM * 1.07);
    expect(savedDriving.calibration.kCal).toBeCloseTo(1.07, 3);
    expect(session.getState()).toBe('DRIVING');
    expect(adapter.sentPackets.length).toBe(0);

    await session.drive.emergencyStop();
    expect(session.getState()).toBe('EMERGENCY_STOP');
    adapter.clearSentPackets();
    const savedEstop = await session.calibration.saveDistance(expectedM * 1.12);
    expect(savedEstop.calibration.kCal).toBeCloseTo(1.12, 3);
    expect(session.getState()).toBe('EMERGENCY_STOP');
    expect(adapter.sentPackets.length).toBe(0);
    await session.drive.resetEmergencyStop();

    // 3) Reject saving while CALIBRATING (steering cal active)
    const steerCal = session.calibration.runSteering();
    await flushMicrotasks();
    expect(session.getState()).toBe('CALIBRATING');
    expect(session.getCapabilities().canSaveDistanceCalibration).toBe(false);
    await expect(session.calibration.saveDistance(expectedM * 1.02)).rejects.toThrow(/CALIBRATING/);
    expect(session.hub.getProfile()?.calibration.kCal).toBeCloseTo(1.12, 3);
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
    await steerCal;

    // 4) Stalled 1m drive preserves prior kCal (1.12) and returns to READY
    const stallRun = session.calibration.startDistance();
    const stallAssert = expect(stallRun).rejects.toThrow(/stall/i);
    await flushMicrotasks();
    expect(session.getCapabilities().canSaveDistanceCalibration).toBe(false);
    await expect(session.calibration.saveDistance(expectedM * 1.01)).rejects.toThrow(/CALIBRATING/);
    await vi.advanceTimersByTimeAsync(DISTANCE_CAL_IMU_WAIT_MS);
    await flushMicrotasks();
    const stallStartDeg = session.drive.getDriveTelemetry()?.angleDeg ?? 0;
    adapter.emitMessage(encodePosPacket(0x00, stallStartDeg));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS + 50);
    await stallAssert;
    expect(session.getState()).toBe('READY');
    expect(session.hub.getProfile()?.calibration.kCal).toBeCloseTo(1.12, 3);

    // 5) Completed 1m drive resets kCal to 1.0, returns straight to READY, arms parked steering release, and allows immediate driving
    const targetDeg = computeDistanceCalTargetDeg(75.1, 28 / 36);
    const completeRun = session.calibration.startDistance();
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(DISTANCE_CAL_IMU_WAIT_MS);
    await flushMicrotasks();
    const startDeg = session.drive.getDriveTelemetry()?.angleDeg ?? 0;
    adapter.clearSentPackets();
    adapter.emitMessage(encodePosPacket(0x00, startDeg - targetDeg));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await completeRun;
    expect(session.getState()).toBe('READY');
    expect(session.hub.getProfile()?.calibration.kCal).toBe(1.0);
    expect(session.getCapabilities().canSaveDistanceCalibration).toBe(true);
    // Parked steering release fires after settle window (silent passive brake power 127 on steer port 0x01)
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS + 50);
    expect(
      adapter.sentPackets.some(
        (p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x51 && p[7] === 127,
      ),
    ).toBe(true);
    await expect(session.drive.setSpeed(0.5)).resolves.toBeUndefined();
    expect(session.getState()).toBe('DRIVING');
  });
});
