import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  STALL_HOLD_MS,
  STEER_CAL_SETTLE_MS,
  STEER_CORRECTION_MIN_INTERVAL_MS,
  STEER_RELEASE_POWER,
  STEER_STALL_SETTLE_MS,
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

async function flushMicrotasks(ticks = 50): Promise<void> {
  for (let i = 0; i < ticks; i += 1) {
    await Promise.resolve();
  }
}

async function connectAndCalibrate(
  session: VehicleSession,
  adapter: MockHubAdapter,
  leftLimit = -27,
  rightLimit = 45,
) {
  const connectPromise = session.hub.connect();
  await flushMicrotasks();
  adapter.emitMessage(encodeBatteryPacket(92));
  await connectPromise;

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

const getSteerGoToTargets = (adapter: MockHubAdapter) =>
  adapter.sentPackets
    .filter((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x0d)
    .map((p) => new DataView(p.buffer).getInt32(6, true));

const getSteerPowers = (adapter: MockHubAdapter) =>
  adapter.sentPackets
    .filter((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x51)
    .map((p) => new DataView(p.buffer).getInt8(7));

describe('Steering target hold integration regression (issue #57)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-20T12:00:00Z'));
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('recovers a parked -0.5 steering miss (2 deg off) once driving starts without overshoot-and-return', async () => {
    const adapter = new MockHubAdapter('hub-issue-57-miss', '42124 Buggy');
    const session = new VehicleSession(adapter);
    await connectAndCalibrate(session, adapter, -27, 45); // center = 9, -0.5 -> -9, +0.5 -> +27

    // Issue #57 parked sequence: command -0.5, wheels settle 2 deg off (-11 vs -9), motor releases in READY
    adapter.clearSentPackets();
    await session.drive.setSteering(-0.5);
    expect(getSteerGoToTargets(adapter)).toEqual([-9]);

    adapter.emitMessage(encodePosPacket(0x01, -11));
    await vi.advanceTimersByTimeAsync(STEER_STALL_SETTLE_MS);
    await flushMicrotasks();
    expect(session.getState()).toBe('READY');
    expect(getSteerPowers(adapter)).toEqual([STEER_RELEASE_POWER]);

    // Start driving: remembered target (-9) is re-sent verbatim (no overshoot) and active hold stays engaged
    adapter.clearSentPackets();
    await session.drive.setSpeed(0.6);
    await flushMicrotasks();
    expect(session.getState()).toBe('DRIVING');
    expect(getSteerGoToTargets(adapter)).toEqual([-9]);

    let driveDeg = session.drive.getDriveTelemetry()?.angleDeg ?? 0;
    await vi.advanceTimersByTimeAsync(STEER_STALL_SETTLE_MS + 100);
    driveDeg -= 80;
    adapter.emitMessage(encodePosPacket(0x00, driveDeg));
    adapter.emitMessage(encodePosPacket(0x01, -9)); // wheel arrives on target while rolling
    await vi.advanceTimersByTimeAsync(STEER_STALL_SETTLE_MS);
    await flushMicrotasks();
    expect(getSteerPowers(adapter)).toEqual([]);

    // Once reached within +-1 deg, no extra GoTo writes occur
    adapter.clearSentPackets();
    adapter.emitMessage(encodePosPacket(0x01, -10));
    await vi.advanceTimersByTimeAsync(STEER_CORRECTION_MIN_INTERVAL_MS);
    await flushMicrotasks();
    expect(getSteerGoToTargets(adapter)).toEqual([]);
  });

  it('recovers a parked +0.5 stall (+27 held at 8) once driving starts and releases again after clean stop', async () => {
    const adapter = new MockHubAdapter('hub-issue-57-stall', '42124 Buggy');
    const session = new VehicleSession(adapter);
    await connectAndCalibrate(session, adapter, -27, 45);

    // Issue #57 parked sequence: command +0.5 (+27), tire scrub holds wheel at 8, release fires in READY
    adapter.clearSentPackets();
    await session.drive.setSteering(0.5);
    expect(getSteerGoToTargets(adapter)).toEqual([27]);

    adapter.emitMessage(encodePosPacket(0x01, 8));
    await vi.advanceTimersByTimeAsync(STEER_STALL_SETTLE_MS);
    await flushMicrotasks();
    expect(getSteerPowers(adapter)).toEqual([STEER_RELEASE_POWER]);

    // Starting to drive re-sends +27 immediately and keeps repeating at >= 150 ms while still off target
    adapter.clearSentPackets();
    await session.drive.setSpeed(0.6);
    await flushMicrotasks();
    expect(getSteerGoToTargets(adapter)).toEqual([27]);

    // Active progress toward +27 (8 -> 12 -> 16) does NOT trigger mid-travel interruptions
    let driveDeg = session.drive.getDriveTelemetry()?.angleDeg ?? 0;
    await vi.advanceTimersByTimeAsync(STEER_CORRECTION_MIN_INTERVAL_MS);
    driveDeg -= 40;
    adapter.emitMessage(encodePosPacket(0x00, driveDeg));
    adapter.emitMessage(encodePosPacket(0x01, 12)); // moving closer -> no interrupt
    await vi.advanceTimersByTimeAsync(STEER_CORRECTION_MIN_INTERVAL_MS);
    driveDeg -= 40;
    adapter.emitMessage(encodePosPacket(0x00, driveDeg));
    adapter.emitMessage(encodePosPacket(0x01, 16)); // still moving closer -> no interrupt
    await flushMicrotasks();
    expect(getSteerGoToTargets(adapter)).toEqual([27]);

    // Once stalled off target at 16 for >= 150 ms, target +27 is re-sent again
    await vi.advanceTimersByTimeAsync(STEER_CORRECTION_MIN_INTERVAL_MS);
    driveDeg -= 60;
    adapter.emitMessage(encodePosPacket(0x00, driveDeg));
    adapter.emitMessage(encodePosPacket(0x01, 16)); // stalled off target >= 150 ms -> re-sent
    await flushMicrotasks();
    expect(getSteerGoToTargets(adapter)).toEqual([27, 27]);
    expect(getSteerPowers(adapter)).toEqual([]);

    // Clean stop back to READY resumes passive-brake release after 250 ms
    adapter.clearSentPackets();
    await session.drive.setSpeed(0);
    expect(session.getState()).toBe('READY');
    await vi.advanceTimersByTimeAsync(STEER_STALL_SETTLE_MS);
    await flushMicrotasks();
    expect(getSteerPowers(adapter)).toEqual([STEER_RELEASE_POWER]);
  });
});
