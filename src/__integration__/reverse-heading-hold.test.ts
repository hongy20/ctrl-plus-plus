import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  HEADING_HOLD_SETTLE_MS,
  HUB_IMU_ORIENTATION_PORT,
  STALL_HOLD_MS,
  STEER_CAL_SETTLE_MS,
  STEER_MAX_POWER,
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

async function flushMicrotasks(ticks = 50): Promise<void> {
  for (let i = 0; i < ticks; i += 1) {
    await Promise.resolve();
  }
}

const getSteerGoToPackets = (adapter: MockHubAdapter) =>
  adapter.sentPackets.filter((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x0d);

const getSteerGoToTargets = (adapter: MockHubAdapter) =>
  getSteerGoToPackets(adapter).map((p) => new DataView(p.buffer).getInt32(6, true));

describe('Reverse heading-hold and Pass-2 calibration return regression', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-20T17:31:30Z'));
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('holds the right stop on Pass-2 return, then tracks reverse drift smoothly without sawtooth pull-backs or D dropout', async () => {
    const adapter = new MockHubAdapter('hub-rev-hh', '42124 Buggy');
    const session = new VehicleSession(adapter);

    const connectPromise = session.hub.connect();
    await flushMicrotasks();
    adapter.emitMessage(encodeBatteryPacket(92));
    await connectPromise;

    // 1. Symmetric rolling steering calibration (leftLimit = -42, rightLimit = 38 -> centerPos = -2)
    adapter.clearSentPackets();
    const calPromise = session.calibration.runSteering();
    await flushMicrotasks();

    adapter.emitMessage(encodePosPacket(0x00, -100));
    adapter.emitMessage(encodePosPacket(0x01, -42));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();

    adapter.emitMessage(encodePosPacket(0x00, 0));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();

    adapter.emitMessage(encodePosPacket(0x00, -100));
    adapter.emitMessage(encodePosPacket(0x01, 38));
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();

    // During Pass-2 reverse return, rightLimit (38) is held with STEER_MAX_POWER=100 and centerPos (-2) is NOT sent yet
    expect(getSteerGoToTargets(adapter)).toEqual([-42, 38]);
    expect(getSteerGoToPackets(adapter).every((p) => p[11] === STEER_MAX_POWER)).toBe(true);

    adapter.emitMessage(encodePosPacket(0x00, 0));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flushMicrotasks();

    // After Pass-2 return stops, centerPos (-2) is sent with STEER_MAX_POWER=100
    expect(getSteerGoToTargets(adapter)).toEqual([-42, 38, -2]);
    adapter.emitMessage(encodePosPacket(0x01, -2));
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    const calResult = await calPromise;
    expect(calResult).toEqual({ leftLimit: -42, rightLimit: 38, centerPos: -2 });

    // 2. Start reverse drive (-0.63 m/s) and lock ref = 5° (rawYaw = -5 with imuYawPolarity = -1)
    let driveDeg = session.drive.getDriveTelemetry()?.angleDeg ?? 0;
    const emitFrame = async (deltaMs: number, rawYaw: number, pitch = 6, steerDeg = -8) => {
      await vi.advanceTimersByTimeAsync(deltaMs);
      driveDeg += Math.round(deltaMs * 0.7);
      adapter.emitMessage(encodePosPacket(0x00, driveDeg));
      adapter.emitMessage(encodePosPacket(0x01, steerDeg));
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, rawYaw, pitch, 0));
      await flushMicrotasks();
    };

    await session.drive.setSpeed(-0.63);
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -5, 11, 0));
    await vi.advanceTimersByTimeAsync(HEADING_HOLD_SETTLE_MS);
    adapter.emitMessage(encodePosPacket(0x01, -2));
    adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, -5, 11, 0));
    await flushMicrotasks();
    expect(session.drive.getHeadingHoldStatus()?.referenceHeadingDeg).toBe(5);

    // 3. Replay reverse drift with ~50 ms unchanged-heading pitch/roll vibration frames while steering stalls at -8°
    adapter.clearSentPackets();
    const driftTrace: Array<[number, number, number]> = [
      [50, -5, 7],
      [50, -4, 6],
      [50, -3, 7],
      [50, -2, 6],
      [50, -2, 7],
      [50, -1, 6],
      [50, 0, 7],
      [50, 0, 6],
      [50, 1, 7],
      [50, 2, 6],
      [50, 2, 7],
      [50, 3, 6],
      [50, 4, 7],
      [50, 4, 6],
      [50, 5, 7],
      [50, 5, 6],
      [50, 6, 7],
    ];
    for (const [dt, rawYaw, pitch] of driftTrace) {
      await emitFrame(dt, rawYaw, pitch, -8);
    }

    const driftPackets = getSteerGoToPackets(adapter);
    const driftTargets = getSteerGoToTargets(adapter);
    expect(driftPackets.length).toBeGreaterThanOrEqual(2);
    expect(driftPackets.every((p) => p[11] === STEER_MAX_POWER)).toBe(true);
    // Monotonic left push while stalled at -8°: no sawtooth pull-back preemptions
    for (let i = 1; i < driftTargets.length; i += 1) {
      expect(driftTargets[i]).toBeLessThanOrEqual(driftTargets[i - 1]);
    }

    // 4. Rapid recovery swing crossing ref = 5° (heading: +1 -> +2 -> +3 -> +4 -> +5 -> +6, rawYaw: -1 -> -6)
    // Hold briefly at heading=+1° (rawYaw=-1) while wheels are at -12°, then swing rapidly back across ref=5°
    adapter.clearSentPackets();
    for (let i = 0; i < 6; i += 1) {
      await emitFrame(100, -1, 6, -12);
    }
    adapter.clearSentPackets();
    const swingTrace: Array<[number, number]> = [
      [50, -2],
      [50, -3],
      [50, -4], // err = +1 (entering ±1° band)
      [50, -5], // err = 0 (at ref=5°)
      [50, -6], // err = -1 (past ref=5°)
    ];
    let targetAtCrossing: number | null = null;
    for (const [dt, rawYaw] of swingTrace) {
      await emitFrame(dt, rawYaw, 6, -12);
      if (rawYaw === -5) {
        const targets = getSteerGoToTargets(adapter);
        targetAtCrossing = targets[targets.length - 1] ?? null;
      }
    }
    const swingTargets = getSteerGoToTargets(adapter);
    expect(swingTargets.length).toBeGreaterThanOrEqual(1);
    // Counter-steering across ref=5° pushes right (above centerPos=-2), NEVER dropping D to kick back left
    const lastSwingTarget = swingTargets[swingTargets.length - 1];
    expect(lastSwingTarget).toBeGreaterThan(-2);
    if (targetAtCrossing !== null) {
      expect(targetAtCrossing).toBeGreaterThan(-2);
    }
  });
});
