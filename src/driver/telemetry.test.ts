import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { getVehicleProfile } from '../core/catalog.ts';
import {
  HUB_TEMP_PORT,
  HUB_VOLTAGE_PORT,
  HUB_VOLTAGE_RAW_MAX,
  HUB_VOLTAGE_SCALE_MV,
} from '../core/constants.ts';
import {
  TelemetryStore,
  computeMaxSpeedMps,
  computeSpeedCalTargetDeg,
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
    const circumferenceM = Math.PI * (71.6 / 1000);
    const expectedMax = ((250 / 60) / (28 / 12)) * circumferenceM * 1.0;

    expect(computeMaxSpeedMps(buggy, 71.6, 1.0)).toBeCloseTo(expectedMax, 6);
    expect(computeMaxSpeedMps(buggy, 71.6, 1.1)).toBeCloseTo(expectedMax * 1.1, 6);

    // 42124 has drivePolarity: -1 so negative encoder deg/s corresponds to positive forward m/s
    const forwardMps = computeSpeedMpsFromDegPerSec(-360, buggy, 71.6, 1.0);
    expect(forwardMps).toBeCloseTo((1 / (28 / 12)) * circumferenceM, 6);

    const targetDeg = computeSpeedCalTargetDeg(71.6, 28 / 12, 1.0);
    expect(targetDeg).toBe(Math.round((1.0 / circumferenceM) * 360 * (28 / 12)));
    expect(computeTheoreticalMeters(targetDeg, 71.6, 28 / 12)).toBeCloseTo(1.0, 3);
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
});
