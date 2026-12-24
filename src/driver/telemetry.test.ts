import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { getVehicleProfile } from '../core/catalog.ts';
import {
  HUB_IMU_ACCEL_IO_TYPE_ID,
  HUB_IMU_ACCEL_LSB_PER_G,
  HUB_IMU_ACCEL_PORT,
  HUB_IMU_ORIENTATION_IO_TYPE_ID,
  HUB_IMU_ORIENTATION_PORT,
  HUB_TEMP_PORT,
  HUB_VOLTAGE_PORT,
  HUB_VOLTAGE_RAW_MAX,
  HUB_VOLTAGE_SCALE_MV,
  STANDARD_GRAVITY_MPS2,
} from '../core/constants.ts';
import {
  TelemetryStore,
  computeDistanceCalTargetDeg,
  computeMaxSpeedMps,
  computeSpeedMpsFromDegPerSec,
  computeTheoreticalMeters,
} from './telemetry.ts';
import { AbortRegistry, HeartbeatPoller, WatchdogTimer } from './watchdog.ts';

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

describe('Driver Telemetry & Watchdog (src/driver/telemetry.ts, src/driver/watchdog.ts)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(10000);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('computes calibrated physics values for 42124 Off-Road Buggy', () => {
    const buggy = getVehicleProfile('42124');
    const circumferenceM = Math.PI * (75.1 / 1000);
    const expectedMax = ((250 / 60) / (28 / 36)) * circumferenceM * 1.0;

    expect(computeMaxSpeedMps(buggy, 75.1, 1.0)).toBeCloseTo(expectedMax, 6);
    expect(computeMaxSpeedMps(buggy, 75.1, 1.1)).toBeCloseTo(expectedMax * 1.1, 6);

    // 42124 has drivePolarity: -1 so negative encoder deg/s corresponds to positive forward m/s
    const forwardMps = computeSpeedMpsFromDegPerSec(-360, buggy, 75.1, 1.0);
    expect(forwardMps).toBeCloseTo((1 / (28 / 36)) * circumferenceM, 6);

    const targetDeg = computeDistanceCalTargetDeg(75.1, 28 / 36, 1.0);
    expect(targetDeg).toBe(Math.round((1.0 / circumferenceM) * 360 * (28 / 36)));
    expect(computeTheoreticalMeters(targetDeg, 75.1, 28 / 36)).toBeCloseTo(1.0, 3);
  });

  it('tracks hub properties, attached I/O, temp, EMA velocity, zero-delta snap, and idle zeroing', () => {
    const store = new TelemetryStore();

    // Battery property 0x06 = 78%
    store.ingest(new Uint8Array([0x06, 0x00, 0x01, 0x06, 0x06, 78]), 1000);
    expect(store.getBatteryPct()).toBe(78);
    expect(store.getHubProperties()[0x06]).toBe(78);

    // Attached I/O
    store.ingest(new Uint8Array([0x07, 0x00, 0x04, 0x00, 0x01, 0x2e, 0x00]), 1000);
    expect(store.getAttachedIo()[0x00]).toEqual({ attached: true, ioTypeId: 0x002e });

    // Hub Temperature on port HUB_TEMP_PORT (0x60) = 245 (24.5°C)
    store.ingest(new Uint8Array([0x06, 0x00, 0x45, HUB_TEMP_PORT, 0xf5, 0x00]), 1000);
    expect(store.getTemperatureDeciC()).toBe(245);

    // Hub Voltage on port HUB_VOLTAGE_PORT (0x3c) raw = 3400 (int16 LE: 0x48, 0x0d)
    store.ingest(new Uint8Array([0x06, 0x00, 0x45, HUB_VOLTAGE_PORT, 0x48, 0x0d]), 1000);
    expect(store.getVoltageMv()).toBe(
      Math.round((3400 * HUB_VOLTAGE_SCALE_MV) / HUB_VOLTAGE_RAW_MAX),
    );

    // Motor port 0x00 EMA velocity & idle zeroing
    expect(store.getPortTelemetry(0x00)).toBeNull();
    store.ingest(encodePosPacket(0x00, 0), 1000);
    expect(store.getPortTelemetry(0x00, 1000)?.speedDegPerSec).toBe(0);

    // +36 deg over 0.1s = 360 deg/s -> EMA = 0.35 * 360 = 126
    store.ingest(encodePosPacket(0x00, 36), 1100);
    expect(store.getPortTelemetry(0x00, 1100)?.speedDegPerSec).toBeCloseTo(126, 6);

    // Short-interval duplicate angle (< 150 ms) preserves velocity without decaying/snapping
    store.ingest(encodePosPacket(0x00, 36), 1160);
    expect(store.getPortTelemetry(0x00, 1160)?.speedDegPerSec).toBeCloseTo(126, 6);

    // Next angle change uses lastChangedAt (1100ms -> 1200ms = 0.1s => 360 deg/s, no spike)
    store.ingest(encodePosPacket(0x00, 72), 1200);
    expect(store.getPortTelemetry(0x00, 1200)?.speedDegPerSec).toBeCloseTo(
      126 * 0.65 + 360 * 0.35,
      6,
    );

    // Sustained zero-delta dwell (>= 150 ms since lastChangedAt) snaps velocity to 0
    store.ingest(encodePosPacket(0x00, 72), 1360);
    expect(store.getPortTelemetry(0x00, 1360)?.speedDegPerSec).toBe(0);

    // Non-zero movement followed by >= 300 ms silence zeros reported velocity
    store.ingest(encodePosPacket(0x00, 108), 1460);
    expect(store.getPortTelemetry(0x00, 1460)?.speedDegPerSec).toBeGreaterThan(0);
    expect(store.getPortTelemetry(0x00, 1760)?.speedDegPerSec).toBe(0);

    store.reset();
    expect(store.getBatteryPct()).toBeNull();
    expect(store.getTemperatureDeciC()).toBeNull();
    expect(store.getVoltageMv()).toBeNull();
    expect(store.getPortTelemetry(0x00, 1760)).toBeNull();
  });

  it('manages WatchdogTimer deadlines, HeartbeatPoller intervals, and AbortRegistry cleanups', async () => {
    const watchdog = new WatchdogTimer();
    const onTimeout = vi.fn();

    expect(watchdog.isArmed()).toBe(false);
    expect(watchdog.getRemainingBudgetMs()).toBeNull();

    watchdog.arm(1000, onTimeout);
    expect(watchdog.isArmed()).toBe(true);
    expect(watchdog.getRemainingBudgetMs()).toBe(1000);

    await vi.advanceTimersByTimeAsync(600);
    expect(watchdog.getRemainingBudgetMs()).toBe(400);
    expect(onTimeout).not.toHaveBeenCalled();

    watchdog.feed();
    expect(watchdog.getRemainingBudgetMs()).toBe(1000);

    await vi.advanceTimersByTimeAsync(1000);
    expect(onTimeout).toHaveBeenCalledTimes(1);
    expect(watchdog.isArmed()).toBe(false);

    watchdog.arm(500, onTimeout);
    watchdog.disarm();
    await vi.advanceTimersByTimeAsync(600);
    expect(onTimeout).toHaveBeenCalledTimes(1);

    // HeartbeatPoller avoids overlapping polls and stops cleanly
    const poller = new HeartbeatPoller();
    let resolvePoll!: () => void;
    const pollFn = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolvePoll = resolve;
        }),
    );

    poller.start(200, pollFn);
    expect(poller.isRunning()).toBe(true);
    await vi.advanceTimersByTimeAsync(200);
    expect(pollFn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(200);
    expect(pollFn).toHaveBeenCalledTimes(1); // still in flight

    resolvePoll();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(200);
    expect(pollFn).toHaveBeenCalledTimes(2);
    poller.stop();
    expect(poller.isRunning()).toBe(false);

    // AbortRegistry runs cleanups even if one throws
    const registry = new AbortRegistry();
    const c1 = vi.fn();
    const c2 = vi.fn(() => {
      throw new Error('cleanup error');
    });
    const c3 = vi.fn();

    const off1 = registry.register(c1);
    registry.register(c2);
    registry.register(c3);
    off1();

    registry.abortAll();
    expect(c1).not.toHaveBeenCalled();
    expect(c2).toHaveBeenCalledTimes(1);
    expect(c3).toHaveBeenCalledTimes(1);
  });

  it('discovers 0x003B IMU port, unwraps +-180 wraparounds with axis/polarity, and clears on reset', () => {
    const store = new TelemetryStore();
    expect(store.getImuOrientationPort()).toBe(HUB_IMU_ORIENTATION_PORT);
    expect(store.getImuTelemetry()).toBeNull();
    expect(store.getHeadingDeg()).toBeNull();

    // Default port 0x63 unwraps across +180 and -180
    store.ingest(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 175, 5, -10), 1000);
    expect(store.getHeadingDeg()).toBe(175);
    expect(store.getImuTelemetry()).toEqual({
      portId: HUB_IMU_ORIENTATION_PORT,
      rawAxes: [175, 5, -10],
      rawYawDeg: 175,
      headingDeg: 175,
      updatedAt: 1000,
    });
    expect(store.getPortTelemetry(HUB_IMU_ORIENTATION_PORT)).toBeNull();

    store.ingest(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -175, 5, -10), 1050);
    expect(store.getHeadingDeg()).toBe(185);

    store.ingest(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 175, 5, -10), 1100);
    expect(store.getHeadingDeg()).toBe(175);

    // Custom 0x003B port discovery + axis/polarity switch
    store.reset();
    expect(store.getImuTelemetry()).toBeNull();
    expect(store.getHeadingDeg()).toBeNull();

    store.ingest(
      new Uint8Array([
        0x07,
        0x00,
        0x04,
        0x61,
        0x01,
        HUB_IMU_ORIENTATION_IO_TYPE_ID & 0xff,
        (HUB_IMU_ORIENTATION_IO_TYPE_ID >> 8) & 0xff,
      ]),
      2000,
    );
    expect(store.getImuOrientationPort()).toBe(0x61);

    store.setImuConfig(2, -1);
    store.ingest(encodeImuPacket(0x61, 0, 0, 0), 2050);
    expect(Object.is(store.getHeadingDeg(), 0)).toBe(true);
    store.ingest(encodeImuPacket(0x61, 1, 2, 15), 2100);
    expect(store.getHeadingDeg()).toBe(-15);

    // Detach resets discovered port back to default 0x63
    store.ingest(new Uint8Array([0x05, 0x00, 0x04, 0x61, 0x00]), 2200);
    expect(store.getImuOrientationPort()).toBe(HUB_IMU_ORIENTATION_PORT);

    store.reset();
    expect(store.getImuTelemetry()).toBeNull();
    expect(store.getHeadingDeg()).toBeNull();
  });

  it('ignores IMU orientation frames when ignoreImu is true and preserves discovered port on clearImu()', () => {
    const store = new TelemetryStore();

    // Passive 0x04 attach still discovers custom 0x003B port even with ignoreImu: true
    store.ingest(
      new Uint8Array([
        0x07,
        0x00,
        0x04,
        0x61,
        0x01,
        HUB_IMU_ORIENTATION_IO_TYPE_ID & 0xff,
        (HUB_IMU_ORIENTATION_IO_TYPE_ID >> 8) & 0xff,
      ]),
      1000,
      { ignoreImu: true },
    );
    expect(store.getImuOrientationPort()).toBe(0x61);

    // 0x45 orientation frame is ignored while unsubscribed
    store.ingest(encodeImuPacket(0x61, 45, 0, 0), 1050, { ignoreImu: true });
    expect(store.getImuTelemetry()).toBeNull();
    expect(store.getHeadingDeg()).toBeNull();

    // Subscribed ingestion unwraps heading normally, then clearImu() resets IMU without forgetting port 0x61
    store.ingest(encodeImuPacket(0x61, 170, 0, 0), 1100);
    expect(store.getHeadingDeg()).toBe(170);

    store.clearImu();
    expect(store.getImuTelemetry()).toBeNull();
    expect(store.getHeadingDeg()).toBeNull();
    expect(store.getImuOrientationPort()).toBe(0x61);

    // Next fresh subscribed sample after clearImu() starts unwrapping from its new angle (not prev 170)
    store.ingest(encodeImuPacket(0x61, -10, 0, 0), 1200);
    expect(store.getHeadingDeg()).toBe(-10);
  });

  it('discovers 0x0039 accelerometer port, decodes raw LSB to m/s², gates ignoreAccel, and clears cleanly', () => {
    const store = new TelemetryStore();
    expect(store.getImuAccelPort()).toBe(HUB_IMU_ACCEL_PORT);
    expect(store.getImuAccelTelemetry()).toBeNull();
    expect(store.isImuAccelPortAvailable()).toBe(true);

    // Default port 0x61 decodes +1g, -0.5g, 0g into m/s² without polluting motor telemetry
    store.ingest(
      encodeImuPacket(HUB_IMU_ACCEL_PORT, HUB_IMU_ACCEL_LSB_PER_G, -HUB_IMU_ACCEL_LSB_PER_G / 2, 0),
      1000,
    );
    const accel = store.getImuAccelTelemetry();
    expect(accel).not.toBeNull();
    expect(accel?.portId).toBe(HUB_IMU_ACCEL_PORT);
    expect(accel?.rawAxes).toEqual([4096, -2048, 0]);
    expect(accel?.accelMps2Tuple[0]).toBeCloseTo(STANDARD_GRAVITY_MPS2, 5);
    expect(accel?.accelMps2Tuple[1]).toBeCloseTo(-STANDARD_GRAVITY_MPS2 / 2, 5);
    expect(Object.is(accel?.accelMps2Tuple[2], 0)).toBe(true);
    expect(accel?.updatedAt).toBe(1000);
    expect(store.getPortTelemetry(HUB_IMU_ACCEL_PORT)).toBeNull();

    // ignoreAccel skips decoding while keeping motor ports untouched
    store.clearAccel();
    expect(store.getImuAccelTelemetry()).toBeNull();
    store.ingest(encodeImuPacket(HUB_IMU_ACCEL_PORT, 1000, 0, 4096), 1050, { ignoreAccel: true });
    expect(store.getImuAccelTelemetry()).toBeNull();
    expect(store.getPortTelemetry(HUB_IMU_ACCEL_PORT)).toBeNull();

    // Custom 0x0039 port discovery via 0x04 even while ignoreAccel is true
    store.ingest(
      new Uint8Array([
        0x07,
        0x00,
        0x04,
        0x65,
        0x01,
        HUB_IMU_ACCEL_IO_TYPE_ID & 0xff,
        (HUB_IMU_ACCEL_IO_TYPE_ID >> 8) & 0xff,
      ]),
      1100,
      { ignoreAccel: true },
    );
    expect(store.getImuAccelPort()).toBe(0x65);
    store.ingest(encodeImuPacket(0x65, 0, 4096, -4096), 1150);
    expect(store.getImuAccelTelemetry()?.portId).toBe(0x65);
    expect(store.getImuAccelTelemetry()?.accelMps2Tuple[1]).toBeCloseTo(STANDARD_GRAVITY_MPS2, 5);
    expect(store.getImuAccelTelemetry()?.accelMps2Tuple[2]).toBeCloseTo(-STANDARD_GRAVITY_MPS2, 5);

    // clearAccel preserves discovered custom port 0x65
    store.clearAccel();
    expect(store.getImuAccelTelemetry()).toBeNull();
    expect(store.getImuAccelPort()).toBe(0x65);

    // Detach restores default 0x61 port
    store.ingest(new Uint8Array([0x05, 0x00, 0x04, 0x65, 0x00]), 1200);
    expect(store.getImuAccelPort()).toBe(HUB_IMU_ACCEL_PORT);

    // Attaching 0x003B orientation on 0x61 makes fallback accel port unavailable (no collision)
    store.ingest(
      new Uint8Array([
        0x07,
        0x00,
        0x04,
        HUB_IMU_ACCEL_PORT,
        0x01,
        HUB_IMU_ORIENTATION_IO_TYPE_ID & 0xff,
        (HUB_IMU_ORIENTATION_IO_TYPE_ID >> 8) & 0xff,
      ]),
      1250,
    );
    expect(store.getImuOrientationPort()).toBe(HUB_IMU_ACCEL_PORT);
    expect(store.isImuAccelPortAvailable()).toBe(false);
    store.ingest(encodeImuPacket(HUB_IMU_ACCEL_PORT, 30, 0, 0), 1300);
    expect(store.getHeadingDeg()).toBe(30);
    expect(store.getImuAccelTelemetry()).toBeNull();

    // reset() clears accel port and telemetry completely
    store.reset();
    expect(store.getImuAccelTelemetry()).toBeNull();
    expect(store.getImuAccelPort()).toBe(HUB_IMU_ACCEL_PORT);
    expect(store.isImuAccelPortAvailable()).toBe(true);
  });
});
