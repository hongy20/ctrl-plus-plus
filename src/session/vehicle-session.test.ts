import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  DISTANCE_CAL_IMU_WAIT_MS,
  DISTANCE_CAL_TRIM_METERS,
  HEADING_HOLD_SETTLE_MS,
  HUB_IMU_ORIENTATION_PORT,
  STALL_HOLD_MS,
  STEER_CAL_SETTLE_MS,
  UTURN_STEER_SETTLE_MS,
} from '../core/constants.ts';
import type { HubLedColor } from '../core/contracts.ts';
import { DebugLogger } from '../core/debug-logger.ts';
import { computeDistanceCalTargetDeg } from '../driver/telemetry.ts';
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

  it('exposes accurate state capabilities, IMU readouts, calibration controls, and keeps debugLog off by default', async () => {
    const adapter = new MockHubAdapter('hub-sess-1', 'Buggy');
    const session = new VehicleSession(adapter);

    expect(session.debugLog.isEnabled()).toBe(false);
    expect(session.getState()).toBe('DISCONNECTED');
    expect('cancelSpeed' in session.calibration).toBe(false);
    expect('cancelDistance' in session.calibration).toBe(false);
    expect('canCancelSpeedCalibration' in session.getCapabilities()).toBe(false);
    expect(session.getCapabilities()).toMatchObject({
      canConnect: true,
      canDisconnect: false,
      canSetLed: false,
      canCalibrate: false,
      canStartDistanceCalibration: false,
      canSaveDistanceCalibration: false,
      canDrive: false,
      canSteer: false,
      canResume: false,
    });

    await expect(session.hub.setLed('cyan')).rejects.toThrow(/DISCONNECTED/);

    await connectSession(session, adapter, 85);
    expect(session.debugLog.getEntries()).toEqual([]); // still off
    expect(session.hub.getImuTelemetry()).toBeNull();
    expect(session.hub.getHeadingDeg()).toBeNull();
    expect(session.calibration.getLastSteeringCalibrationResult()).toBeNull();
    expect(session.calibration.getDistanceTheoreticalMeters()).toBeCloseTo(1.0, 2);
    expect(session.calibration.getWarning()).toBeNull();
    expect(session.getCapabilities()).toMatchObject({
      canConnect: false,
      canDisconnect: true,
      canSetLed: true,
      canCalibrate: true,
      canStartDistanceCalibration: false,
      canSaveDistanceCalibration: true,
      canDrive: true,
      canSteer: false,
    });

    // IMU frames stay ignored while parked in READY; DRIVING enables on-demand unwrapping and stopping clears heading
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -178, 0, 0));
    expect(session.hub.getHeadingDeg()).toBeNull();
    expect(session.hub.getImuTelemetry()).toBeNull();

    await session.drive.setSpeed(0.5);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -178, 0, 0));
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 177, 0, 0));
    expect(session.hub.getHeadingDeg()).toBe(183);
    expect(session.hub.getImuTelemetry()?.rawAxes).toEqual([177, 0, 0]);

    await session.drive.setSpeed(0);
    expect(session.hub.getHeadingDeg()).toBeNull();
    expect(session.hub.getImuTelemetry()).toBeNull();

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

    // Steering calibration via rolling homing + reverse return without IMU
    await session.hub.disconnect();
    const adapterNoImu = new MockHubAdapter('hub-sess-1', 'Buggy');
    const sessionNoImu = new VehicleSession(adapterNoImu);
    await connectSession(sessionNoImu, adapterNoImu, 85);

    sessionNoImu.debugLog.setEnabled(true);
    adapterNoImu.clearSentPackets();
    const calPromise = sessionNoImu.calibration.runSteering();
    await flushMicrotasks();
    expect(sessionNoImu.getCapabilities().canDrive).toBe(false);
    expect(sessionNoImu.getCapabilities().canStartDistanceCalibration).toBe(false);
    adapterNoImu.emitMessage(encodePosPacket(0x00, -100));
    adapterNoImu.emitMessage(encodePosPacket(0x01, -90));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();
    adapterNoImu.emitMessage(encodePosPacket(0x00, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();
    adapterNoImu.emitMessage(encodePosPacket(0x00, -100));
    adapterNoImu.emitMessage(encodePosPacket(0x01, 90));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();
    adapterNoImu.emitMessage(encodePosPacket(0x00, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();
    adapterNoImu.emitMessage(encodePosPacket(0x01, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    const calResult = await calPromise;

    expect(calResult).toEqual({ leftLimit: -90, rightLimit: 90, centerPos: 0 });
    expect(sessionNoImu.calibration.getLastSteeringCalibrationResult()).toEqual(calResult);
    expect(sessionNoImu.getCapabilities().canSteer).toBe(true);
    expect(sessionNoImu.getCapabilities().canStartDistanceCalibration).toBe(true);

    // Guided distance calibration -> saveDistance with DebugLogger entries (falls back with warning when no IMU)
    const targetDeg = computeDistanceCalTargetDeg(75.1, 28 / 36);
    const distancePromise = sessionNoImu.calibration.startDistance();
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(DISTANCE_CAL_IMU_WAIT_MS);
    await flushMicrotasks();
    expect(sessionNoImu.getState()).toBe('CALIBRATING');
    expect(sessionNoImu.calibration.getWarning()).toMatch(/unavailable/i);
    adapterNoImu.emitMessage(encodePosPacket(0x00, -targetDeg));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await distancePromise;
    expect(sessionNoImu.getState()).toBe('READY');
    expect(sessionNoImu.hub.getProfile()?.calibration.kCal).toBe(1.0);
    expect(sessionNoImu.getCapabilities().canSaveDistanceCalibration).toBe(true);
    expect('isDistanceRunCompleted' in sessionNoImu.calibration).toBe(false);
    const saved = await sessionNoImu.calibration.saveDistance(1.04);
    expect(saved.calibration.kCal).toBeGreaterThan(1.03);
    expect(sessionNoImu.calibration.getWarning()).toBeNull();

    const logEntries = sessionNoImu.debugLog.getEntries();
    expect(logEntries.some((e) => e.dir === 'cmd' && e.tag === 'calibration.runSteering')).toBe(true);
    expect(logEntries.some((e) => e.dir === 'cmd' && e.tag === 'calibration.startDistance')).toBe(true);
    expect(logEntries.some((e) => e.dir === 'cmd' && e.tag === 'calibration.saveDistance')).toBe(true);
    expect(logEntries.some((e) => e.dir === 'state' && e.tag === 'DistanceCal')).toBe(true);

    await sessionNoImu.calibration.reset();
    expect(sessionNoImu.getCapabilities().canSteer).toBe(false);
    expect(sessionNoImu.getCapabilities().canStartDistanceCalibration).toBe(false);
    expect(sessionNoImu.calibration.getLastSteeringCalibrationResult()).toBeNull();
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
    expect(traceJson).not.toContain('\n');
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
    await session.drive.brake('full');
    expect(session.drive.isBlocked()).toBe(false);
    expect(
      session.debugLog
        .getEntries()
        .some((e) => e.dir === 'cmd' && e.tag === 'drive.brake' && e.detail === 'full'),
    ).toBe(true);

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

  it('exposes session-scoped Heading Hold toggle and live status with subscriber notifications', async () => {
    const adapter = new MockHubAdapter('hub-sess-hh', 'Buggy');
    const session = new VehicleSession(adapter);
    session.debugLog.setEnabled(true);
    await connectSession(session, adapter, 90);

    expect(session.drive.isHeadingHoldEnabled()).toBe(true);
    expect(session.drive.getHeadingHoldStatus()).toBeNull();

    // Rolling homing completes and establishes straight intention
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
    await calPromise;

    const listener = vi.fn();
    const unsub = session.subscribe(listener);

    // Forward drive subscribes IMU and captures reference after settle and reports active status
    await session.drive.setSpeed(0.6);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    adapter.emitMessage(encodePosPacket(0x00, -40));
    await vi.advanceTimersByTimeAsync(HEADING_HOLD_SETTLE_MS);
    adapter.emitMessage(encodePosPacket(0x00, -80));
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    expect(session.drive.getHeadingHoldStatus()).toEqual({
      active: true,
      referenceHeadingDeg: 0,
      errorDeg: 0,
      correctionNorm: 0,
    });

    await vi.advanceTimersByTimeAsync(120);
    adapter.emitMessage(encodePosPacket(0x00, -110));
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 10, 0, 0));
    const status = session.drive.getHeadingHoldStatus();
    expect(status?.active).toBe(true);
    expect(status?.referenceHeadingDeg).toBe(0);
    expect(status?.errorDeg).toBe(10);
    expect(status?.correctionNorm).toBeGreaterThan(0);

    // Disabling notifies subscribers, logs command/state, clears status, and re-centers to 0
    listener.mockClear();
    adapter.clearSentPackets();
    session.drive.setHeadingHoldEnabled(false);
    await flushMicrotasks();
    expect(session.drive.isHeadingHoldEnabled()).toBe(false);
    expect(session.drive.getHeadingHoldStatus()).toBeNull();
    expect(listener).toHaveBeenCalled();
    expect(
      adapter.sentPackets.some(
        (p) =>
          p[2] === 0x81 &&
          p[3] === 0x01 &&
          p[5] === 0x0d &&
          new DataView(p.buffer).getInt32(6, true) === 0,
      ),
    ).toBe(true);
    expect(
      session.debugLog
        .getEntries()
        .some((e) => e.dir === 'cmd' && e.tag === 'drive.setHeadingHoldEnabled' && e.detail === 'false'),
    ).toBe(true);

    // Toggle is session-scoped and never persisted in localStorage
    const rawStored = globalThis.localStorage.getItem('ctrlpp:hub:hub-sess-hh') ?? '';
    expect(rawStored).not.toContain('headingHold');
    const freshSession = new VehicleSession(new MockHubAdapter('hub-sess-hh', 'Buggy'));
    expect(freshSession.drive.isHeadingHoldEnabled()).toBe(true);

    unsub();
  });

  it('notifies subscribers on pre-drive trim center update and manages distance calibration fallback warning lifecycle', async () => {
    const adapter = new MockHubAdapter('hub-sess-trim', 'Buggy');
    const session = new VehicleSession(adapter);
    await connectSession(session, adapter, 90);

    // Steering homing -> center 0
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
    await calPromise;

    const listener = vi.fn();
    const unsub = session.subscribe(listener);

    // 1. Pre-drive trim updates last steering center and notifies subscribers
    const trimDeg = computeDistanceCalTargetDeg(75.1, 28 / 36, DISTANCE_CAL_TRIM_METERS);
    const targetDeg = computeDistanceCalTargetDeg(75.1, 28 / 36);
    adapter.echoSteerGoTos();
    const runTrim = session.calibration.startDistance();
    await flushMicrotasks();
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    await flushMicrotasks();

    // Pass 1: +10° clockwise heading drift (raw -10 for imuYawPolarity=-1) -> trims center to -3 (Math.round(-3.5))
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

    // Pass 2: centered at -3, drifts 0° -> confirms & updates session center + notifies subscribers
    listener.mockClear();
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -10, 0, 0));
    adapter.emitMessage(encodePosPacket(0x01, -3));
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

    expect(session.calibration.getLastSteeringCalibrationResult()).toEqual({
      leftLimit: -90,
      rightLimit: 90,
      centerPos: -3,
    });
    expect(listener).toHaveBeenCalled();
    expect(session.calibration.getWarning()).toBeNull();

    adapter.emitMessage(encodePosPacket(0x00, -targetDeg));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await runTrim;
    await session.calibration.saveDistance(1.0);

    // 2. Missing IMU fallback sets warning immediately, notifies on dismiss, and clears on reset/disconnect
    const adapterFallback = new MockHubAdapter('hub-sess-warn', 'Buggy');
    const sessionFallback = new VehicleSession(adapterFallback);
    await connectSession(sessionFallback, adapterFallback, 90);
    const cal2 = sessionFallback.calibration.runSteering();
    await flushMicrotasks();
    adapterFallback.emitMessage(encodePosPacket(0x00, -100));
    adapterFallback.emitMessage(encodePosPacket(0x01, -90));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();
    adapterFallback.emitMessage(encodePosPacket(0x00, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();
    adapterFallback.emitMessage(encodePosPacket(0x00, -100));
    adapterFallback.emitMessage(encodePosPacket(0x01, 90));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();
    adapterFallback.emitMessage(encodePosPacket(0x00, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();
    adapterFallback.emitMessage(encodePosPacket(0x01, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await cal2;

    const warnListener = vi.fn();
    const unsubWarn = sessionFallback.subscribe(warnListener);
    const runFallback = sessionFallback.calibration.startDistance();
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(DISTANCE_CAL_IMU_WAIT_MS);
    await flushMicrotasks();
    expect(sessionFallback.calibration.getWarning()).toMatch(/unavailable/i);
    expect(warnListener).toHaveBeenCalled();

    warnListener.mockClear();
    sessionFallback.calibration.clearWarning();
    expect(sessionFallback.calibration.getWarning()).toBeNull();
    expect(warnListener).toHaveBeenCalled();

    adapterFallback.emitMessage(encodePosPacket(0x00, -targetDeg));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await runFallback;
    await sessionFallback.calibration.saveDistance(1.0);

    // Cleared on reset and on disconnect
    const runFallback2 = sessionFallback.calibration.startDistance();
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(DISTANCE_CAL_IMU_WAIT_MS);
    await flushMicrotasks();
    expect(sessionFallback.calibration.getWarning()).not.toBeNull();
    await sessionFallback.calibration.reset();
    await expect(runFallback2).rejects.toThrow(/invalidated/i);
    expect(sessionFallback.calibration.getWarning()).toBeNull();

    unsubWarn();
    unsub();
    await session.hub.disconnect();
    await sessionFallback.hub.disconnect();
  });

  it('disables E-STOP availability while disconnected but keeps direct emergency stop a safe local no-op', async () => {
    const adapter = new MockHubAdapter('hub-sess-estop', 'Buggy');
    const session = new VehicleSession(adapter);

    expect(session.getState()).toBe('DISCONNECTED');
    expect(session.getCapabilities().canEmergencyStop).toBe(false);

    await expect(session.drive.emergencyStop()).resolves.toBeUndefined();
    expect(session.getState()).toBe('DISCONNECTED');
    expect(adapter.sentPackets).toHaveLength(0);

    await connectSession(session, adapter, 85);
    expect(session.getCapabilities().canEmergencyStop).toBe(true);
  });

  it('exposes curved battery percentage, raw hub reading, and pack voltage separately', async () => {
    const adapter = new MockHubAdapter('hub-sess-bat', 'Buggy');
    const session = new VehicleSession(adapter);
    await connectSession(session, adapter, 100);

    expect(session.hub.getBatteryPct()).toBe(100);
    expect(session.hub.getHubBatteryPct()).toBe(100);
    expect(session.hub.getVoltageMv()).toBeNull();

    // raw 3094 -> 7630 mV pack (alkaline ~50%)
    adapter.emitMessage(new Uint8Array([0x06, 0x00, 0x45, 0x3c, 3094 & 0xff, 3094 >> 8]));
    expect(session.hub.getHubBatteryPct()).toBe(100);
    expect(session.hub.getVoltageMv()).toBe(7630);
    expect(session.hub.getBatteryPct()).toBe(50);
  });

  it('exposes U-turn availability, runs a logged U-turn, and reports active-maneuver status', async () => {
    const adapter = new MockHubAdapter('hub-sess-uturn', 'Buggy');
    const logger = new DebugLogger({ enabled: true });
    const session = new VehicleSession(adapter, logger);
    expect(session.getCapabilities().canRunUTurn).toBe(false);
    await connectSession(session, adapter, 85);
    // Uncalibrated steering -> unavailable
    expect(session.getCapabilities().canRunUTurn).toBe(false);

    const calPromise = session.calibration.runSteering();
    await flushMicrotasks();
    expect(session.getCapabilities().canRunUTurn).toBe(false);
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
    await calPromise;

    expect(session.getCapabilities().canRunUTurn).toBe(true);
    expect(session.drive.isManeuverActive()).toBe(false);

    const notified = vi.fn();
    session.subscribe(notified);
    const uturn = session.drive.runUTurn('right');
    await flushMicrotasks();
    expect(session.drive.isManeuverActive()).toBe(true);
    expect(session.getCapabilities().canRunUTurn).toBe(false);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    await flushMicrotasks();
    expect(session.getState()).toBe('DRIVING');
    expect(session.getCapabilities().canRunUTurn).toBe(false);
    expect(notified).toHaveBeenCalled();

    // Clockwise turn: heading = -raw, so raw falls
    let raw = 0;
    let angle = 0;
    await vi.advanceTimersByTimeAsync(UTURN_STEER_SETTLE_MS);
    for (let i = 0; i < 120; i += 1) {
      raw = Math.max(-175, raw - 3);
      angle -= 4;
      adapter.emitMessage(encodePosPacket(0x00, angle));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, raw, 0, 0));
      await vi.advanceTimersByTimeAsync(25);
    }
    const result = await uturn;
    expect(result).toMatchObject({ completed: true, reason: 'target_reached', direction: 'right', legsUsed: 1 });
    expect(session.drive.isManeuverActive()).toBe(false);
    expect(session.getState()).toBe('READY');
    expect(session.getCapabilities().canRunUTurn).toBe(true);
    expect(
      logger.getEntries().some((e) => e.dir === 'cmd' && e.tag === 'drive.runUTurn' && e.detail === 'right'),
    ).toBe(true);

    // Low battery cutoff -> unavailable
    adapter.emitMessage(encodeBatteryPacket(5));
    await flushMicrotasks();
    expect(session.getCapabilities().canRunUTurn).toBe(false);
    expect(session.getCapabilities().canRunRecoveryManeuver).toBe(false);
  });

  it('exposes getBlockedDirection, canRunRecoveryManeuver, and runRecoveryManeuver with diagnostic logging', async () => {
    const adapter = new MockHubAdapter('hub-recovery-sess', 'Buggy');
    const logger = new DebugLogger({ enabled: true });
    const session = new VehicleSession(adapter, logger);
    expect(session.drive.getBlockedDirection()).toBeNull();
    expect(session.getCapabilities().canRunRecoveryManeuver).toBe(false);

    await connectSession(session, adapter, 85);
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
    await calPromise;

    expect(session.getCapabilities().canRunRecoveryManeuver).toBe(true);
    const recPromise = session.drive.runRecoveryManeuver('forward_right_90');
    await flushMicrotasks();
    expect(session.drive.isManeuverActive()).toBe(true);
    expect(session.getCapabilities().canRunRecoveryManeuver).toBe(false);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(UTURN_STEER_SETTLE_MS);

    let raw = 0;
    let angle = 0;
    for (let i = 0; i < 60; i += 1) {
      raw = Math.max(-90, raw - 3);
      angle -= 4;
      adapter.emitMessage(encodePosPacket(0x00, angle));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, raw, 0, 0));
      await vi.advanceTimersByTimeAsync(25);
    }
    const result = await recPromise;
    expect(result).toMatchObject({
      completed: true,
      reason: 'target_reached',
      kind: 'forward_right_90',
      legsUsed: 1,
    });
    expect(session.drive.isManeuverActive()).toBe(false);
    expect(session.getCapabilities().canRunRecoveryManeuver).toBe(true);
    expect(
      logger
        .getEntries()
        .some(
          (e) =>
            e.dir === 'cmd' &&
            e.tag === 'drive.runRecoveryManeuver' &&
            e.detail === 'forward_right_90',
        ),
    ).toBe(true);

    expect(session.drive.getTargetSpeedMps()).toBe(0);
    await session.drive.setSpeed(0.35);
    expect(session.drive.getTargetSpeedMps()).toBeCloseTo(0.35, 5);
    expect(session.drive.getCurrentSteerNorm()).toBe(0);
    expect(session.drive.getTargetSteerNorm()).toBe(0);
    await session.drive.setSteering(-0.5);
    expect(session.drive.getTargetSteerNorm()).toBeCloseTo(-0.5, 4);
    expect(session.drive.getCurrentSteerNorm()).toBe(0);
    adapter.emitMessage(encodePosPacket(0x01, 45));
    expect(session.drive.getCurrentSteerNorm()).toBeCloseTo(0.5, 4);
    expect(session.drive.getTargetSteerNorm()).toBeCloseTo(-0.5, 4);
  });
});
