import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  DRIVE_STALL_GRACE_MS,
  HEADING_HOLD_SETTLE_MS,
  HUB_IMU_ACCEL_LSB_PER_G,
  HUB_IMU_ACCEL_PORT,
  HUB_IMU_ORIENTATION_PORT,
  STALL_HOLD_MS,
  STANDARD_GRAVITY_MPS2,
  STEER_CAL_SETTLE_MS,
} from '../core/constants.ts';
import { VehicleSession } from '../session/vehicle-session.ts';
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

function gRaw(mps2: number): number {
  return Math.round((mps2 / STANDARD_GRAVITY_MPS2) * HUB_IMU_ACCEL_LSB_PER_G);
}

function gFwdRaw(pitchDeg: number): number {
  return gRaw(-Math.sin((pitchDeg * Math.PI) / 180) * STANDARD_GRAVITY_MPS2);
}

async function flushMicrotasks(ticks = 50): Promise<void> {
  for (let i = 0; i < ticks; i += 1) {
    await Promise.resolve();
  }
}

async function connectAndCalibrate(
  hubId: string,
  leftLimit = -40,
  rightLimit = 40,
): Promise<{ session: VehicleSession; adapter: MockHubAdapter }> {
  const adapter = new MockHubAdapter(hubId, '42124 Buggy');
  const session = new VehicleSession(adapter);
  session.debugLog.setEnabled(true);

  const connectPromise = session.hub.connect();
  await flushMicrotasks();
  adapter.emitMessage(encodeBatteryPacket(92));
  await connectPromise;

  const calPromise = session.calibration.runSteering();
  await flushMicrotasks();
  adapter.emitMessage(encodePosPacket(0x00, -100));
  adapter.emitMessage(encodePosPacket(0x01, leftLimit));
  await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
  await flushMicrotasks();
  await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
  await flushMicrotasks();
  adapter.emitMessage(encodePosPacket(0x00, 0));
  await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
  await flushMicrotasks();
  adapter.emitMessage(encodePosPacket(0x00, -100));
  adapter.emitMessage(encodePosPacket(0x01, rightLimit));
  await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
  await flushMicrotasks();
  await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
  await flushMicrotasks();
  adapter.emitMessage(encodePosPacket(0x00, 0));
  await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
  await flushMicrotasks();
  adapter.emitMessage(encodePosPacket(0x01, Math.round((leftLimit + rightLimit) / 2)));
  await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
  await calPromise;

  return { session, adapter };
}

const getLastStallDetail = (session: VehicleSession): string => {
  const entries = session.debugLog
    .getEntries()
    .filter((e) => e.dir === 'state' && e.tag === 'drive:stall');
  return entries[entries.length - 1]?.detail ?? '';
};

const hasOrdinaryDriveBrakeHold = (adapter: MockHubAdapter): boolean =>
  adapter.sentCalls.some(
    (c) =>
      c.options?.priority === 'ordinary' &&
      c.packet[2] === 0x81 &&
      c.packet[3] === 0x00 &&
      c.packet[5] === 0x51 &&
      c.packet[7] === 127,
  );

const hasPortDisable = (adapter: MockHubAdapter, port: number): boolean =>
  adapter.sentPackets.some((p) => p[2] === 0x41 && p[3] === port && p[9] === 0x00);

describe('Kinematic drive stall detection regressions', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-23T17:00:00Z'));
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('flags forward and reverse manual turning stalls, brakes ordinally, leaves steering untouched, and unsubscribes 0x61/0x63', async () => {
    const { session, adapter } = await connectAndCalibrate('hub-turn-slip');
    let driveDeg = session.drive.getDriveTelemetry()?.angleDeg ?? 0;

    // 1. Forward right turn blocked by obstacle while wheels keep spinning
    await session.drive.setSteering(0.6); // +24°
    await flushMicrotasks();
    adapter.clearSentPackets();
    adapter.sentCalls.length = 0;
    await session.drive.setSpeed(0.45);
    await flushMicrotasks();

    for (let i = 0; i < 16; i += 1) {
      await vi.advanceTimersByTimeAsync(75);
      driveDeg -= 40;
      adapter.emitMessage(encodePosPacket(0x01, 24));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 7, 0));
      adapter.emitMessage(encodePosPacket(0x00, driveDeg));
      if (session.drive.isBlocked()) break;
    }

    expect(session.getState()).toBe('READY');
    expect(session.drive.isBlocked()).toBe(true);
    expect(getLastStallDetail(session)).toContain('reason=turn_slip');
    expect(hasOrdinaryDriveBrakeHold(adapter)).toBe(true);
    expect(adapter.sentPackets.some((p) => p[2] === 0x81 && p[3] === 0x01)).toBe(false);
    expect(hasPortDisable(adapter, HUB_IMU_ORIENTATION_PORT)).toBe(true);
    expect(hasPortDisable(adapter, HUB_IMU_ACCEL_PORT)).toBe(true);

    // 2. Reverse right turn blocked by obstacle while wheels keep spinning
    adapter.clearSentPackets();
    adapter.sentCalls.length = 0;
    await session.drive.setSpeed(-0.45);
    await flushMicrotasks();

    for (let i = 0; i < 16; i += 1) {
      await vi.advanceTimersByTimeAsync(75);
      driveDeg += 40;
      adapter.emitMessage(encodePosPacket(0x01, 24));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 11, 0));
      adapter.emitMessage(encodePosPacket(0x00, driveDeg));
      if (session.drive.isBlocked()) break;
    }

    expect(session.getState()).toBe('READY');
    expect(session.drive.isBlocked()).toBe(true);
    expect(getLastStallDetail(session)).toContain('reason=turn_slip');
    expect(hasOrdinaryDriveBrakeHold(adapter)).toBe(true);
    expect(hasPortDisable(adapter, HUB_IMU_ORIENTATION_PORT)).toBe(true);
    expect(hasPortDisable(adapter, HUB_IMU_ACCEL_PORT)).toBe(true);
  });

  it('flags angled-wall blockage under HeadingHold counter-steer in forward and reverse without recentering steering', async () => {
    const { session, adapter } = await connectAndCalibrate('hub-angled-wall');
    adapter.echoSteerGoTos();
    let driveDeg = session.drive.getDriveTelemetry()?.angleDeg ?? 0;

    // 1. Forward straight drive deflects off an angled wall; HeadingHold counter-steers, wall prevents rotation back
    await session.drive.setSpeed(0.55);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 7, 0));
    await vi.advanceTimersByTimeAsync(HEADING_HOLD_SETTLE_MS);
    driveDeg -= 40;
    adapter.emitMessage(encodePosPacket(0x00, driveDeg));
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 7, 0));
    await flushMicrotasks();
    expect(session.drive.getHeadingHoldStatus()?.active).toBe(true);

    adapter.clearSentPackets();
    for (let i = 0; i < 20; i += 1) {
      await vi.advanceTimersByTimeAsync(75);
      driveDeg -= 45;
      // Wall deflects heading to -18° (rawYaw = +18 with imuYawPolarity = -1) and pins it there
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 18, 7, 0));
      adapter.emitMessage(encodePosPacket(0x00, driveDeg));
      await flushMicrotasks();
      if (session.drive.isBlocked()) break;
    }

    expect(session.getState()).toBe('READY');
    expect(session.drive.isBlocked()).toBe(true);
    expect(session.drive.getHeadingHoldStatus()).toBeNull();
    expect(getLastStallDetail(session)).toContain('reason=turn_slip');
    expect(
      session.debugLog
        .getEntries()
        .some((e) => e.tag === 'HeadingHold' && e.detail === 'disengage reason=drive_stall'),
    ).toBe(true);
    const fwdSteerTargets = adapter.sentPackets
      .filter((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x0d)
      .map((p) => new DataView(p.buffer).getInt32(6, true));
    expect(fwdSteerTargets.length).toBeGreaterThanOrEqual(1);
    expect(fwdSteerTargets[fwdSteerTargets.length - 1]).not.toBe(0);

    // 2. Reverse straight drive deflected by angled wall under HeadingHold counter-steer
    await session.drive.setSteering(0);
    await session.drive.setSpeed(-0.55);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 18, 11, 0));
    await vi.advanceTimersByTimeAsync(HEADING_HOLD_SETTLE_MS);
    driveDeg += 40;
    adapter.emitMessage(encodePosPacket(0x00, driveDeg));
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 18, 11, 0));
    await flushMicrotasks();
    expect(session.drive.getHeadingHoldStatus()?.active).toBe(true);

    for (let i = 0; i < 20; i += 1) {
      await vi.advanceTimersByTimeAsync(75);
      driveDeg += 45;
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 36, 11, 0));
      adapter.emitMessage(encodePosPacket(0x00, driveDeg));
      await flushMicrotasks();
      if (session.drive.isBlocked()) break;
    }

    expect(session.getState()).toBe('READY');
    expect(session.drive.isBlocked()).toBe(true);
    expect(getLastStallDetail(session)).toContain('reason=turn_slip');
  });

  it('flags straight-on pinned launch and cruise collision burnout in forward and reverse', async () => {
    const { session, adapter } = await connectAndCalibrate('hub-straight-slip');
    let driveDeg = session.drive.getDriveTelemetry()?.angleDeg ?? 0;

    // 1. Forward pinned launch with 42124 resting pitch (+7°)
    await session.drive.setSpeed(0.5);
    await flushMicrotasks();
    for (let i = 0; i < 20; i += 1) {
      await vi.advanceTimersByTimeAsync(75);
      driveDeg -= 45;
      adapter.emitMessage(encodePosPacket(0x01, 0));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 7, 0));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ACCEL_PORT, gFwdRaw(7), 0, HUB_IMU_ACCEL_LSB_PER_G));
      adapter.emitMessage(encodePosPacket(0x00, driveDeg));
      if (session.drive.isBlocked()) break;
    }
    expect(session.getState()).toBe('READY');
    expect(session.drive.isBlocked()).toBe(true);
    expect(getLastStallDetail(session)).toContain('reason=launch_slip');

    // 2. Reverse pinned launch with 42124 launch squat (+11°)
    await session.drive.setSpeed(-0.5);
    await flushMicrotasks();
    for (let i = 0; i < 20; i += 1) {
      await vi.advanceTimersByTimeAsync(75);
      driveDeg += 45;
      const pitch = i < 2 ? 7 : 11;
      adapter.emitMessage(encodePosPacket(0x01, 0));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, pitch, 0));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ACCEL_PORT, gFwdRaw(pitch), 0, HUB_IMU_ACCEL_LSB_PER_G));
      adapter.emitMessage(encodePosPacket(0x00, driveDeg));
      if (session.drive.isBlocked()) break;
    }
    expect(session.getState()).toBe('READY');
    expect(session.drive.isBlocked()).toBe(true);
    expect(getLastStallDetail(session)).toContain('reason=launch_slip');

    // 3. Forward cruise impact burnout
    await session.drive.setSpeed(0.5);
    await flushMicrotasks();
    for (let i = 0; i < 8; i += 1) {
      await vi.advanceTimersByTimeAsync(80);
      driveDeg -= 45;
      const aLin = i < 4 ? 0.9 : 0;
      adapter.emitMessage(encodePosPacket(0x01, 0));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 7, 0));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ACCEL_PORT, gFwdRaw(7) + gRaw(aLin), 0, HUB_IMU_ACCEL_LSB_PER_G));
      adapter.emitMessage(encodePosPacket(0x00, driveDeg));
    }
    for (let i = 0; i < 10; i += 1) {
      await vi.advanceTimersByTimeAsync(80);
      driveDeg -= 45;
      const aLin = i === 0 ? -3.0 : 0;
      adapter.emitMessage(encodePosPacket(0x01, 0));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 7, 0));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ACCEL_PORT, gFwdRaw(7) + gRaw(aLin), 0, HUB_IMU_ACCEL_LSB_PER_G));
      adapter.emitMessage(encodePosPacket(0x00, driveDeg));
      if (session.drive.isBlocked()) break;
    }
    expect(session.getState()).toBe('READY');
    expect(session.drive.isBlocked()).toBe(true);
    expect(getLastStallDetail(session)).toContain('reason=impact_slip');

    // 4. Reverse cruise impact burnout
    await session.drive.setSpeed(-0.5);
    await flushMicrotasks();
    for (let i = 0; i < 8; i += 1) {
      await vi.advanceTimersByTimeAsync(80);
      driveDeg += 45;
      const aLin = i < 4 ? -0.9 : 0;
      adapter.emitMessage(encodePosPacket(0x01, 0));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 11, 0));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ACCEL_PORT, gFwdRaw(11) + gRaw(aLin), 0, HUB_IMU_ACCEL_LSB_PER_G));
      adapter.emitMessage(encodePosPacket(0x00, driveDeg));
    }
    for (let i = 0; i < 10; i += 1) {
      await vi.advanceTimersByTimeAsync(80);
      driveDeg += 45;
      const aLin = i === 0 ? 3.0 : 0;
      adapter.emitMessage(encodePosPacket(0x01, 0));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 11, 0));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ACCEL_PORT, gFwdRaw(11) + gRaw(aLin), 0, HUB_IMU_ACCEL_LSB_PER_G));
      adapter.emitMessage(encodePosPacket(0x00, driveDeg));
      if (session.drive.isBlocked()) break;
    }
    expect(session.getState()).toBe('READY');
    expect(session.drive.isBlocked()).toBe(true);
    expect(getLastStallDetail(session)).toContain('reason=impact_slip');
  });

  it('does not trigger false stalls when crossing a door frame (straight biphasic bump or brief turn slip)', async () => {
    const { session, adapter } = await connectAndCalibrate('hub-door-frame');
    let driveDeg = session.drive.getDriveTelemetry()?.angleDeg ?? 0;

    // 1. Straight cruise over door frame: -2.8 m/s² decel followed by +2.0 m/s² climb-over re-acceleration
    await session.drive.setSpeed(0.5);
    await flushMicrotasks();
    for (let i = 0; i < 8; i += 1) {
      await vi.advanceTimersByTimeAsync(80);
      driveDeg -= 45;
      const aLin = i < 4 ? 0.9 : 0;
      adapter.emitMessage(encodePosPacket(0x01, 0));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 7, 0));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ACCEL_PORT, gFwdRaw(7) + gRaw(aLin), 0, HUB_IMU_ACCEL_LSB_PER_G));
      adapter.emitMessage(encodePosPacket(0x00, driveDeg));
    }
    const bumpAccel = [-2.8, 2.0, 0, 0, 0, 0, 0, 0];
    for (const aLin of bumpAccel) {
      await vi.advanceTimersByTimeAsync(80);
      driveDeg -= 45;
      adapter.emitMessage(encodePosPacket(0x01, 0));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 7, 0));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ACCEL_PORT, gFwdRaw(7) + gRaw(aLin), 0, HUB_IMU_ACCEL_LSB_PER_G));
      adapter.emitMessage(encodePosPacket(0x00, driveDeg));
    }
    expect(session.getState()).toBe('DRIVING');
    expect(session.drive.isBlocked()).toBe(false);

    // 2. Turning across a door frame: 200 ms flat heading followed by resumed CW rotation
    await session.drive.setSteering(0.6); // +24°
    let rawYaw = 0;
    const yawDeltas = [0, 0, -4, -4, -4, -4, -4, -4]; // imuYawPolarity=-1 => +4° CW per step
    for (const dYaw of yawDeltas) {
      await vi.advanceTimersByTimeAsync(100);
      driveDeg -= 45;
      rawYaw += dYaw;
      adapter.emitMessage(encodePosPacket(0x01, 24));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, rawYaw, 7, 0));
      adapter.emitMessage(encodePosPacket(0x00, driveDeg));
    }
    expect(session.getState()).toBe('DRIVING');
    expect(session.drive.isBlocked()).toBe(false);
  });

  it('falls back to wheel-speed stall detection when IMU streams are absent and ends startup grace early once active speed is reached', async () => {
    const { session, adapter } = await connectAndCalibrate('hub-imu-fallback');
    let driveDeg = session.drive.getDriveTelemetry()?.angleDeg ?? 0;

    // 1. Turning with spinning wheels and NO 0x61/0x63 packets never false-triggers slip detection
    await session.drive.setSteering(0.8);
    const launchAtMs = Date.now();
    await session.drive.setSpeed(0.45);
    await flushMicrotasks();
    for (let i = 0; i < 20; i += 1) {
      await vi.advanceTimersByTimeAsync(75);
      driveDeg -= 45;
      adapter.emitMessage(encodePosPacket(0x01, 32));
      adapter.emitMessage(encodePosPacket(0x00, driveDeg));
    }
    expect(session.getState()).toBe('DRIVING');
    expect(session.drive.isBlocked()).toBe(false);

    // 2. Restart from standstill, reach >= 0.08 m/s, then lock up -> flags encoder_lock BEFORE full 2000 ms grace
    await session.drive.setSpeed(0);
    const startAt = Date.now();
    await session.drive.setSpeed(0.45);
    await flushMicrotasks();
    for (let i = 0; i < 4; i += 1) {
      await vi.advanceTimersByTimeAsync(50);
      driveDeg -= 30;
      adapter.emitMessage(encodePosPacket(0x00, driveDeg));
    }
    expect(session.drive.getCurrentSpeedMps()).toBeGreaterThan(0.08);

    await vi.advanceTimersByTimeAsync(160);
    adapter.emitMessage(encodePosPacket(0x00, driveDeg));
    await vi.advanceTimersByTimeAsync(200);
    adapter.emitMessage(encodePosPacket(0x00, driveDeg));
    await vi.advanceTimersByTimeAsync(210);
    adapter.emitMessage(encodePosPacket(0x00, driveDeg));

    const elapsedMs = Date.now() - startAt;
    expect(elapsedMs).toBeLessThan(DRIVE_STALL_GRACE_MS);
    expect(launchAtMs).toBeLessThan(startAt);
    expect(session.getState()).toBe('READY');
    expect(session.drive.isBlocked()).toBe(true);
    expect(getLastStallDetail(session)).toContain('reason=encoder_lock');
  });
});
