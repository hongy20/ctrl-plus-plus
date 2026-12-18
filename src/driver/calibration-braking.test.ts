import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  BRAKE_FULL_STOP_DURATION_MS,
  BRAKE_TICK_HZ,
  CALIBRATION_STALL_TIMEOUT_MS,
  DISTANCE_CAL_TIMEOUT_MS,
  DISTANCE_CAL_TRIM_METERS,
  DISTANCE_CAL_TRIM_MIN_METERS,
  DISTANCE_CAL_TRIM_TIMEOUT_MS,
  HOLD_BRAKE_SPEED_MPS,
  STALL_HOLD_MS,
  STEER_CAL_MAX_POWER,
  STEER_CAL_MAX_ROLL_METERS,
  STEER_CAL_RETURN_TIMEOUT_MS,
  STEER_CAL_ROLL_SPEED,
  STEER_CAL_SETTLE_MS,
  STEER_MAX_POWER,
} from '../core/constants.ts';
import type {
  BrakeMode,
  ImuOrientationTelemetry,
  MotorTelemetry,
  SteeringCalibrationLimits,
} from '../core/contracts.ts';
import {
  forgetHub,
  getOrCreateHubProfile,
  listRememberedHubs,
  resetHubCalibration,
  updateHubParameters,
} from '../core/storage.ts';
import { BrakeController } from './braking.ts';
import {
  DistanceCalibrationSession,
  runSteeringCalibrationFlow,
  runStraightTrackingTrimFlow,
} from './calibration.ts';
import { computeDistanceCalTargetDeg, computeTheoreticalMeters } from './telemetry.ts';
import { AbortRegistry } from './watchdog.ts';
import { decodeLwpMessage } from '../lwp/codec.ts';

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

function readInt8(packet: Uint8Array, offset: number): number {
  return new DataView(packet.buffer, packet.byteOffset, packet.byteLength).getInt8(offset);
}

function readInt32(packet: Uint8Array, offset: number): number {
  return new DataView(packet.buffer, packet.byteOffset, packet.byteLength).getInt32(offset, true);
}

function isSteerGoTo(packet: Uint8Array, steerPort = 0x01): boolean {
  return packet[2] === 0x81 && packet[3] === steerPort && packet[5] === 0x0d;
}

/**
 * Simulated steering servo: answers a steering GotoAbsolutePosition with settled telemetry at
 * `report(target)` once `moveSteerAndWait` has subscribed (a few microtasks after the send).
 */
function echoSteerGoTo(
  packet: Uint8Array,
  emitSteer: (angleDeg: number) => void,
  report: (target: number) => number = (target) => target,
): void {
  if (!isSteerGoTo(packet)) {
    return;
  }
  const target = readInt32(packet, 6);
  void (async () => {
    for (let i = 0; i < 4; i += 1) {
      await Promise.resolve();
    }
    emitSteer(report(target));
  })();
}

describe('Calibration & Progressive Braking (src/driver/calibration.ts, src/driver/braking.ts)', () => {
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

  it('runs 2-pass rolling steering homing with matched post-coast reverse returns and driving hold power', async () => {
    await getOrCreateHubProfile('hub-roll-1', 'Buggy');
    const sent: Uint8Array[] = [];
    const phases: Array<'homing-forward' | 'homing-return'> = [];
    let currentSteer: MotorTelemetry | null = null;
    let currentDrive: MotorTelemetry | null = {
      portId: 0x00,
      angleDeg: 0,
      speedDegPerSec: 0,
      updatedAt: Date.now(),
    };
    const listeners = new Set<(portId: number, tel: MotorTelemetry) => void>();
    const abortRegistry = new AbortRegistry();
    const committedLimits: SteeringCalibrationLimits[] = [];

    const emitSteer = (angleDeg: number, speedDegPerSec = 0) => {
      currentSteer = { portId: 0x01, angleDeg, speedDegPerSec, updatedAt: Date.now() };
      for (const listener of listeners) {
        listener(0x01, currentSteer);
      }
    };
    const emitDrive = (angleDeg: number, speedDegPerSec: number) => {
      currentDrive = { portId: 0x00, angleDeg, speedDegPerSec, updatedAt: Date.now() };
      for (const listener of listeners) {
        listener(0x00, currentDrive);
      }
    };
    const flush = async (ticks = 15) => {
      for (let i = 0; i < ticks; i += 1) {
        await Promise.resolve();
      }
    };

    const calPromise = runSteeringCalibrationFlow({
      hubId: 'hub-roll-1',
      drivePort: 0x00,
      drivePolarity: -1,
      steerPort: 0x01,
      steerPolarity: 1,
      tireDiameterMm: 75.1,
      driveGearRatio: 28 / 36,
      send: async (pkt) => {
        sent.push(pkt);
      },
      getPortTelemetry: (portId) =>
        portId === 0x01 ? currentSteer : portId === 0x00 ? currentDrive : null,
      subscribeTelemetry: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      registerAbort: (c) => abortRegistry.register(c),
      onPhaseChange: (phase) => phases.push(phase),
      onCommitted: (limits) => {
        committedLimits.push(limits);
      },
    });

    await flush();
    // Pass 1 starts slow forward drive (-25 with drivePolarity -1) and gentle steer seek (power 40)
    expect(readInt8(sent[0], 6)).toBe(-STEER_CAL_ROLL_SPEED);
    expect(sent[0][3]).toBe(0x00);
    expect(sent[1][3]).toBe(0x01);
    expect(sent[1][7]).toBe(STEER_CAL_MAX_POWER);

    emitDrive(-80, -180);
    emitSteer(-110, 0);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();

    // Brake drive (127), hold firstStop (-110) with STEER_MAX_POWER (75), coast to -125
    emitDrive(-125, 0);
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flush();

    // Reverse pass 1 must travel full post-coast 125 deg back toward 0 (at -100 is not enough)
    const rev1Cmd = sent.find(
      (p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x07 && readInt8(p, 6) === STEER_CAL_ROLL_SPEED,
    );
    expect(rev1Cmd).toBeDefined();
    emitDrive(-30, 180);
    await flush();
    // Not yet returned 125 deg -> still reversing
    emitDrive(0, 180);
    await flush();
    emitDrive(0, 0);
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flush();

    // Pass 2: roll forward while seeking second stop (+90)
    emitDrive(-95, -180);
    emitSteer(90, 0);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();

    // Coast to -110, command GoToAbsolutePosition(centerPos = -10, STEER_MAX_POWER), then reverse 110 deg back to 0
    emitDrive(-110, 0);
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flush();

    // Center command uses STEER_MAX_POWER (75) and targets -10
    const centerCmds = sent.filter(
      (p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x0d && readInt32(p, 6) === -10,
    );
    expect(centerCmds.length).toBeGreaterThanOrEqual(1);
    expect(centerCmds[0][11]).toBe(STEER_MAX_POWER);

    emitSteer(-10, 0);
    emitDrive(0, 180);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flush();

    const result = await calPromise;
    expect(result).toEqual({
      leftLimit: -110,
      rightLimit: 90,
      centerPos: -10,
    });
    expect(phases).toEqual(['homing-forward', 'homing-return', 'homing-forward', 'homing-return']);
    expect(committedLimits).toEqual([{ leftLimit: -110, rightLimit: 90, centerPos: -10 }]);
    expect(listRememberedHubs().find((h) => h.hubId === 'hub-roll-1')?.calibration).toEqual({
      kCal: 1.0,
    });

    // Hold stop 1 (-110) used STEER_MAX_POWER (75)
    const holdStop1 = sent.find(
      (p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x0d && readInt32(p, 6) === -110,
    );
    expect(holdStop1?.[11]).toBe(STEER_MAX_POWER);

    // Final drive motor command releases drive (StartPower 0)
    const lastDriveCmd = [...sent].reverse().find((p) => p[2] === 0x81 && p[3] === 0x00);
    expect(Array.from(lastDriveCmd ?? [])).toEqual([0x08, 0x00, 0x81, 0x00, 0x11, 0x51, 0x00, 0]);
  });

  it('orders bounds with negative steerPolarity and handles rolling homing failure paths', async () => {
    await getOrCreateHubProfile('hub-neg', 'Neg Steer');
    let currentSteer: MotorTelemetry | null = null;
    let currentDrive: MotorTelemetry | null = null;
    const listeners = new Set<(portId: number, tel: MotorTelemetry) => void>();
    const abortRegistry = new AbortRegistry();
    const flush = async (ticks = 15) => {
      for (let i = 0; i < ticks; i += 1) {
        await Promise.resolve();
      }
    };

    const emitSteer = (angleDeg: number, speedDegPerSec = 0) => {
      currentSteer = { portId: 0x01, angleDeg, speedDegPerSec, updatedAt: Date.now() };
      for (const listener of listeners) {
        listener(0x01, currentSteer);
      }
    };
    const emitDrive = (angleDeg: number, speedDegPerSec: number) => {
      currentDrive = { portId: 0x00, angleDeg, speedDegPerSec, updatedAt: Date.now() };
      for (const listener of listeners) {
        listener(0x00, currentDrive);
      }
    };

    // 1. Negative steerPolarity and positive drivePolarity without drive telemetry (0 reverse distance)
    const negSent: Uint8Array[] = [];
    const negPromise = runSteeringCalibrationFlow({
      hubId: 'hub-neg',
      drivePort: 0x00,
      drivePolarity: 1,
      steerPort: 0x01,
      steerPolarity: -1,
      tireDiameterMm: 75.1,
      driveGearRatio: 28 / 36,
      send: async (pkt) => {
        negSent.push(pkt);
      },
      getPortTelemetry: (portId) => (portId === 0x01 ? currentSteer : currentDrive),
      subscribeTelemetry: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      registerAbort: (c) => abortRegistry.register(c),
      onCommitted: () => undefined,
    });
    await flush();
    expect(readInt8(negSent[0], 6)).toBe(STEER_CAL_ROLL_SPEED);
    emitSteer(90, 0);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flush();
    emitSteer(-110, 0);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    expect(await negPromise).toEqual({
      leftLimit: -110,
      rightLimit: 90,
      centerPos: -10,
    });

    // 2. Timeout if no stall arrives
    const sentTimeout: Uint8Array[] = [];
    currentSteer = null;
    currentDrive = null;
    const timeoutPromise = runSteeringCalibrationFlow({
      hubId: 'hub-neg',
      drivePort: 0x00,
      drivePolarity: -1,
      steerPort: 0x01,
      steerPolarity: 1,
      tireDiameterMm: 75.1,
      driveGearRatio: 28 / 36,
      send: async (p) => {
        sentTimeout.push(p);
      },
      getPortTelemetry: () => null,
      subscribeTelemetry: () => () => undefined,
      registerAbort: (c) => abortRegistry.register(c),
      onCommitted: () => undefined,
    });
    const timeoutAssert = expect(timeoutPromise).rejects.toThrow(/timed out/i);
    await vi.advanceTimersByTimeAsync(CALIBRATION_STALL_TIMEOUT_MS);
    await timeoutAssert;
    expect(decodeLwpMessage(sentTimeout[sentTimeout.length - 1])).toBeDefined();
    expect(Array.from(sentTimeout[sentTimeout.length - 2])).toEqual([
      0x08, 0x00, 0x81, 0x00, 0x11, 0x51, 0x00, 0,
    ]);
    expect(Array.from(sentTimeout[sentTimeout.length - 1])).toEqual([
      0x08, 0x00, 0x81, 0x01, 0x11, 0x51, 0x00, 0,
    ]);

    // 3. Mechanical jam (span < MIN_STEER_SPAN_DEG): stops drive & cuts steer without reversing
    currentSteer = null;
    currentDrive = { portId: 0x00, angleDeg: 0, speedDegPerSec: 0, updatedAt: Date.now() };
    const jamSent: Uint8Array[] = [];
    const jamPromise = runSteeringCalibrationFlow({
      hubId: 'hub-neg',
      drivePort: 0x00,
      drivePolarity: -1,
      steerPort: 0x01,
      steerPolarity: 1,
      tireDiameterMm: 75.1,
      driveGearRatio: 28 / 36,
      send: async (p) => {
        jamSent.push(p);
      },
      getPortTelemetry: (portId) => (portId === 0x01 ? currentSteer : currentDrive),
      subscribeTelemetry: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      registerAbort: (c) => abortRegistry.register(c),
      onCommitted: () => undefined,
    });
    const jamAssert = expect(jamPromise).rejects.toThrow(/span too small/i);
    await flush();
    emitDrive(-60, -180);
    emitSteer(5, 0);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flush();
    emitDrive(0, 180);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flush();
    emitDrive(-50, -180);
    emitSteer(10, 0);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await jamAssert;
    // Last two packets release drive and cut steer; no centering GoToAbsolutePosition issued for midpoint
    expect(Array.from(jamSent[jamSent.length - 2])).toEqual([
      0x08, 0x00, 0x81, 0x00, 0x11, 0x51, 0x00, 0,
    ]);
    expect(Array.from(jamSent[jamSent.length - 1])).toEqual([
      0x08, 0x00, 0x81, 0x01, 0x11, 0x51, 0x00, 0,
    ]);

    // 4. Forward roll exceeding STEER_CAL_MAX_ROLL_METERS aborts and cuts motors
    currentSteer = null;
    currentDrive = { portId: 0x00, angleDeg: 0, speedDegPerSec: 0, updatedAt: Date.now() };
    const maxRollDeg = computeDistanceCalTargetDeg(75.1, 28 / 36, STEER_CAL_MAX_ROLL_METERS);
    const overRollSent: Uint8Array[] = [];
    const overRollPromise = runSteeringCalibrationFlow({
      hubId: 'hub-neg',
      drivePort: 0x00,
      drivePolarity: -1,
      steerPort: 0x01,
      steerPolarity: 1,
      tireDiameterMm: 75.1,
      driveGearRatio: 28 / 36,
      send: async (p) => {
        overRollSent.push(p);
      },
      getPortTelemetry: (portId) => (portId === 0x01 ? currentSteer : currentDrive),
      subscribeTelemetry: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      registerAbort: (c) => abortRegistry.register(c),
      onCommitted: () => undefined,
    });
    const overRollAssert = expect(overRollPromise).rejects.toThrow(/forward roll limit/i);
    await flush();
    emitDrive(-maxRollDeg, -180);
    await overRollAssert;
    expect(Array.from(overRollSent[overRollSent.length - 1])).toEqual([
      0x08, 0x00, 0x81, 0x01, 0x11, 0x51, 0x00, 0,
    ]);

    // 5. Drive stall during forward homing and during return-reverse both abort and release motors
    currentDrive = { portId: 0x00, angleDeg: 0, speedDegPerSec: 0, updatedAt: Date.now() };
    const fwdStallPromise = runSteeringCalibrationFlow({
      hubId: 'hub-neg',
      drivePort: 0x00,
      drivePolarity: -1,
      steerPort: 0x01,
      steerPolarity: 1,
      tireDiameterMm: 75.1,
      driveGearRatio: 28 / 36,
      send: async () => undefined,
      getPortTelemetry: (portId) => (portId === 0x01 ? currentSteer : currentDrive),
      subscribeTelemetry: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      registerAbort: (c) => abortRegistry.register(c),
      onCommitted: () => undefined,
    });
    const fwdStallAssert = expect(fwdStallPromise).rejects.toThrow(/drive motor stall/i);
    await flush();
    emitDrive(-15, -50);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await fwdStallAssert;

    currentDrive = { portId: 0x00, angleDeg: 0, speedDegPerSec: 0, updatedAt: Date.now() };
    const revTimeoutPromise = runSteeringCalibrationFlow({
      hubId: 'hub-neg',
      drivePort: 0x00,
      drivePolarity: -1,
      steerPort: 0x01,
      steerPolarity: 1,
      tireDiameterMm: 75.1,
      driveGearRatio: 28 / 36,
      send: async () => undefined,
      getPortTelemetry: (portId) => (portId === 0x01 ? currentSteer : currentDrive),
      subscribeTelemetry: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      registerAbort: (c) => abortRegistry.register(c),
      onCommitted: () => undefined,
    });
    const revTimeoutAssert = expect(revTimeoutPromise).rejects.toThrow(/return pass timed out/i);
    await flush();
    emitDrive(-80, -180);
    emitSteer(-60, 0);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_CAL_RETURN_TIMEOUT_MS);
    await revTimeoutAssert;

    // 6. Reset or tire diameter change during steering calibration aborts and rejects without committing
    const onAbortCommitted = vi.fn();
    const resetAbortPromise = runSteeringCalibrationFlow({
      hubId: 'hub-neg',
      drivePort: 0x00,
      drivePolarity: -1,
      steerPort: 0x01,
      steerPolarity: 1,
      tireDiameterMm: 75.1,
      driveGearRatio: 28 / 36,
      send: async () => undefined,
      getPortTelemetry: () => null,
      subscribeTelemetry: () => () => undefined,
      registerAbort: (c) => abortRegistry.register(c),
      onCommitted: onAbortCommitted,
    });
    const resetAbortAssert = expect(resetAbortPromise).rejects.toThrow(/invalidated/i);
    await resetHubCalibration('hub-neg');
    await resetAbortAssert;
    expect(onAbortCommitted).not.toHaveBeenCalled();

    const diameterAbortPromise = runSteeringCalibrationFlow({
      hubId: 'hub-neg',
      drivePort: 0x00,
      drivePolarity: -1,
      steerPort: 0x01,
      steerPolarity: 1,
      tireDiameterMm: 75.1,
      driveGearRatio: 28 / 36,
      send: async () => undefined,
      getPortTelemetry: () => null,
      subscribeTelemetry: () => () => undefined,
      registerAbort: (c) => abortRegistry.register(c),
      onCommitted: onAbortCommitted,
    });
    const diameterAbortAssert = expect(diameterAbortPromise).rejects.toThrow(/invalidated/i);
    await updateHubParameters('hub-neg', { tireDiameterMm: 82 });
    await diameterAbortAssert;
    expect(onAbortCommitted).not.toHaveBeenCalled();

    // 7. Invalid displacement rejects before moving
    await expect(
      runSteeringCalibrationFlow({
        hubId: 'hub-neg',
        drivePort: 0x00,
        drivePolarity: -1,
        steerPort: 0x01,
        steerPolarity: 1,
        tireDiameterMm: 500000,
        driveGearRatio: 1,
        send: async () => undefined,
        getPortTelemetry: () => null,
        subscribeTelemetry: () => () => undefined,
        registerAbort: (c) => abortRegistry.register(c),
        onCommitted: onAbortCommitted,
      }),
    ).rejects.toThrow(/invalid steering rolling-homing displacement/i);

    // 8. beforeCommit guard throwing aborts commit cleanly
    currentDrive = null;
    currentSteer = null;
    const pGuard = runSteeringCalibrationFlow({
      hubId: 'hub-neg',
      drivePort: 0x00,
      drivePolarity: -1,
      steerPort: 0x01,
      steerPolarity: 1,
      tireDiameterMm: 75.1,
      driveGearRatio: 28 / 36,
      send: async () => undefined,
      getPortTelemetry: (portId) => (portId === 0x01 ? currentSteer : null),
      subscribeTelemetry: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      registerAbort: (c) => abortRegistry.register(c),
      beforeCommit: () => {
        throw new Error('Blocked commit');
      },
      onCommitted: onAbortCommitted,
    });
    const guardAssert = expect(pGuard).rejects.toThrow(/blocked commit/i);
    await flush();
    emitSteer(-50, 0);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flush();
    emitSteer(50, 0);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await guardAssert;
    expect(onAbortCommitted).not.toHaveBeenCalled();
  });

  it('detects steering stall despite +-1 deg encoder chatter with noisy velocity during rolling homing', async () => {
    await getOrCreateHubProfile('hub-chatter-steer', 'Buggy');
    const sent: Uint8Array[] = [];
    let currentSteer: MotorTelemetry | null = null;
    let currentDrive: MotorTelemetry | null = {
      portId: 0x00,
      angleDeg: 0,
      speedDegPerSec: 0,
      updatedAt: Date.now(),
    };
    const listeners = new Set<(portId: number, tel: MotorTelemetry) => void>();
    const abortRegistry = new AbortRegistry();

    const emitSteer = (angleDeg: number, speedDegPerSec: number) => {
      currentSteer = { portId: 0x01, angleDeg, speedDegPerSec, updatedAt: Date.now() };
      for (const listener of listeners) {
        listener(0x01, currentSteer);
      }
    };
    const emitDrive = (angleDeg: number, speedDegPerSec: number) => {
      currentDrive = { portId: 0x00, angleDeg, speedDegPerSec, updatedAt: Date.now() };
      for (const listener of listeners) {
        listener(0x00, currentDrive);
      }
    };

    const calPromise = runSteeringCalibrationFlow({
      hubId: 'hub-chatter-steer',
      drivePort: 0x00,
      drivePolarity: -1,
      steerPort: 0x01,
      steerPolarity: 1,
      tireDiameterMm: 75.1,
      driveGearRatio: 28 / 36,
      send: async (pkt) => {
        sent.push(pkt);
      },
      getPortTelemetry: (portId) => (portId === 0x01 ? currentSteer : currentDrive),
      subscribeTelemetry: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      registerAbort: (c) => abortRegistry.register(c),
      onCommitted: () => undefined,
    });

    await Promise.resolve();
    await Promise.resolve();
    emitDrive(-10, -180);
    emitSteer(-1, -60);
    await vi.advanceTimersByTimeAsync(45);
    emitDrive(-22, -180);
    emitSteer(-18, -180);
    await vi.advanceTimersByTimeAsync(45);
    emitDrive(-34, -180);
    emitSteer(-33, -120);
    const stopHitAt = Date.now();

    const chatterAngles = [-32, -33, -32, -33];
    for (let i = 0; i < chatterAngles.length; i += 1) {
      await vi.advanceTimersByTimeAsync(45);
      emitDrive(-44 - i * 10, -180);
      emitSteer(chatterAngles[i], chatterAngles[i] === -32 ? 22 : -22);
    }
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS - 180 + 30);

    // Drive brake (127) and hold stop (-33) already issued
    expect(sent.length).toBeGreaterThanOrEqual(4);
    expect(Date.now() - stopHitAt).toBeLessThanOrEqual(STALL_HOLD_MS + 50);

    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await Promise.resolve();
    emitDrive(0, 180);
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await Promise.resolve();

    emitDrive(-50, -180);
    emitSteer(40, 0);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS + 25);
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await Promise.resolve();
    emitDrive(0, 180);
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);

    expect(await calPromise).toEqual({
      leftLimit: -33,
      rightLimit: 40,
      centerPos: 4,
    });
  });

  it('handles 2-step distance calibration, save validation, stall/timeout aborts, and abort cleanup', async () => {
    await getOrCreateHubProfile('hub-dst', 'Buggy');
    const session = new DistanceCalibrationSession();
    const abortRegistry = new AbortRegistry();
    const sent: Uint8Array[] = [];
    let currentDrive: MotorTelemetry | null = null;
    const listeners = new Set<(portId: number, tel: MotorTelemetry) => void>();

    await expect(
      session.start({
        hubId: 'hub-dst',
        drivePort: 0x00,
        drivePolarity: -1,
        tireDiameterMm: 500000,
        driveGearRatio: 1,
        send: async (p) => {
          sent.push(p);
        },
        getPortTelemetry: () => currentDrive,
        subscribeTelemetry: () => () => undefined,
        registerAbort: (c) => abortRegistry.register(c),
      }),
    ).rejects.toThrow(/target displacement/i);
    expect(sent.length).toBe(0);

    const targetDeg = computeDistanceCalTargetDeg(75.1, 28 / 36);
    const runPromise = session.start({
      hubId: 'hub-dst',
      drivePort: 0x00,
      drivePolarity: -1,
      tireDiameterMm: 75.1,
      driveGearRatio: 28 / 36,
      send: async (p) => {
        sent.push(p);
      },
      getPortTelemetry: () => currentDrive,
      subscribeTelemetry: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      registerAbort: (c) => abortRegistry.register(c),
    });

    await Promise.resolve();
    expect(session.getBoundTheoreticalMeters()).toBeCloseTo(
      computeTheoreticalMeters(targetDeg, 75.1, 28 / 36),
      6,
    );
    await expect(session.save(1.0, 75.1, () => undefined)).rejects.toThrow(/no completed/i);

    currentDrive = { portId: 0x00, angleDeg: -targetDeg, speedDegPerSec: -200, updatedAt: Date.now() };
    for (const l of listeners) {
      l(0x00, currentDrive);
    }
    await Promise.resolve();
    expect(session.isCompleted()).toBe(false);
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await runPromise;
    expect(Array.from(sent[sent.length - 2])).toEqual([0x08, 0x00, 0x81, 0x00, 0x11, 0x51, 0x00, 127]);
    expect(Array.from(sent[sent.length - 1])).toEqual([0x08, 0x00, 0x81, 0x00, 0x11, 0x51, 0x00, 0]);

    const theoretical = computeTheoreticalMeters(targetDeg, 75.1, 28 / 36);
    expect(session.getBoundTheoreticalMeters()).toBeCloseTo(theoretical, 6);
    const saved = await session.save(1.08, 75.1, () => undefined);
    expect(saved.calibration.kCal).toBeCloseTo(1.08 / theoretical, 6);
    expect(session.getBoundTheoreticalMeters()).toBeNull();

    const run2 = session.start({
      hubId: 'hub-dst',
      drivePort: 0x00,
      drivePolarity: -1,
      tireDiameterMm: 75.1,
      driveGearRatio: 28 / 36,
      send: async () => undefined,
      getPortTelemetry: () => ({ portId: 0x00, angleDeg: 0, speedDegPerSec: 0, updatedAt: Date.now() }),
      subscribeTelemetry: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      registerAbort: (c) => abortRegistry.register(c),
    });
    await Promise.resolve();
    const doneTel = { portId: 0x00, angleDeg: targetDeg, speedDegPerSec: 200, updatedAt: Date.now() };
    for (const l of listeners) {
      l(0x00, doneTel);
    }
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await run2;
    await updateHubParameters('hub-dst', { tireDiameterMm: 80 });
    await expect(session.save(1.0, 80, () => undefined)).rejects.toThrow(/diameter changed/i);

    const run3 = session.start({
      hubId: 'hub-dst',
      drivePort: 0x00,
      drivePolarity: -1,
      tireDiameterMm: 80,
      driveGearRatio: 28 / 36,
      send: async () => undefined,
      getPortTelemetry: () => ({ portId: 0x00, angleDeg: 0, speedDegPerSec: 0, updatedAt: Date.now() }),
      subscribeTelemetry: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      registerAbort: (c) => abortRegistry.register(c),
    });
    await Promise.resolve();
    const doneTel3 = { portId: 0x00, angleDeg: targetDeg, speedDegPerSec: 200, updatedAt: Date.now() };
    for (const l of listeners) {
      l(0x00, doneTel3);
    }
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await run3;
    await expect(
      session.save(
        1.25,
        80,
        () => undefined,
        () => {
          throw new Error('Guarded abort');
        },
      ),
    ).rejects.toThrow(/guarded abort/i);
    expect(listRememberedHubs().find((h) => h.hubId === 'hub-dst')?.calibration.kCal).toBe(1.0);

    const timeoutSent: Uint8Array[] = [];
    const timeoutRun = session.start({
      hubId: 'hub-dst',
      drivePort: 0x00,
      drivePolarity: -1,
      tireDiameterMm: 80,
      driveGearRatio: 28 / 36,
      send: async (p) => {
        timeoutSent.push(p);
      },
      getPortTelemetry: () => null,
      subscribeTelemetry: () => () => undefined,
      registerAbort: (c) => abortRegistry.register(c),
    });
    const timeoutAssert = expect(timeoutRun).rejects.toThrow(/timed out/i);
    await vi.advanceTimersByTimeAsync(DISTANCE_CAL_TIMEOUT_MS);
    await timeoutAssert;
    expect(Array.from(timeoutSent[timeoutSent.length - 2])).toEqual([0x08, 0x00, 0x81, 0x00, 0x11, 0x51, 0x00, 127]);
    expect(Array.from(timeoutSent[timeoutSent.length - 1])).toEqual([0x08, 0x00, 0x81, 0x00, 0x11, 0x51, 0x00, 0]);

    await forgetHub('hub-dst');
    session.abort();
    expect(session.hasPending()).toBe(false);
    expect(session.isCompleted()).toBe(false);
    expect(session.getBoundTheoreticalMeters()).toBeNull();
  });

  it('aborts distance calibration on drive stall despite +-1 deg encoder chatter', async () => {
    await getOrCreateHubProfile('hub-chatter-distance', 'Buggy');
    const session = new DistanceCalibrationSession();
    const abortRegistry = new AbortRegistry();
    const sent: Uint8Array[] = [];
    let currentDrive: MotorTelemetry | null = null;
    const listeners = new Set<(portId: number, tel: MotorTelemetry) => void>();

    const emitDrive = (angleDeg: number, speedDegPerSec: number) => {
      currentDrive = { portId: 0x00, angleDeg, speedDegPerSec, updatedAt: Date.now() };
      for (const listener of listeners) {
        listener(0x00, currentDrive);
      }
    };

    const runPromise = session.start({
      hubId: 'hub-chatter-distance',
      drivePort: 0x00,
      drivePolarity: -1,
      tireDiameterMm: 75.1,
      driveGearRatio: 28 / 36,
      send: async (p) => {
        sent.push(p);
      },
      getPortTelemetry: () => currentDrive,
      subscribeTelemetry: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      registerAbort: (c) => abortRegistry.register(c),
    });

    const stallAssert = expect(runPromise).rejects.toThrow(/stall/i);
    await Promise.resolve();
    emitDrive(-10, -100);
    const stallStartAt = Date.now();

    for (let step = 0; step < 8; step += 1) {
      await vi.advanceTimersByTimeAsync(45);
      if (sent.length >= 2) {
        break;
      }
      emitDrive(step % 2 === 0 ? -11 : -10, step % 2 === 0 ? -22 : 22);
    }

    await stallAssert;
    expect(Date.now() - stallStartAt).toBeLessThanOrEqual(STALL_HOLD_MS + 50);
    expect(Array.from(sent[sent.length - 2])).toEqual([0x08, 0x00, 0x81, 0x00, 0x11, 0x51, 0x00, 127]);
    expect(Array.from(sent[sent.length - 1])).toEqual([0x08, 0x00, 0x81, 0x00, 0x11, 0x51, 0x00, 0]);
  });

  const createBrakeCtx = (initialLive: number, initialCommanded: number, maxSpeedMps = 1.0) => {
    const state = {
      liveSpeed: initialLive,
      commandedSpeed: initialCommanded,
      speeds: [] as number[],
      holdCount: 0,
      stoppedCount: 0,
    };
    const ctx = {
      getLiveSpeedMps: () => state.liveSpeed,
      getCommandedSpeedMps: () => state.commandedSpeed,
      getMaxSpeedMps: () => maxSpeedMps,
      sendDriveSpeed: async (mps: number) => {
        state.speeds.push(mps);
        state.liveSpeed = mps;
        state.commandedSpeed = mps;
      },
      sendBrakeHold: async () => {
        state.holdCount += 1;
        state.liveSpeed = 0;
        state.commandedSpeed = 0;
      },
      onStopped: () => {
        state.stoppedCount += 1;
      },
    };
    return { state, ctx };
  };
  const tickMs = 1000 / BRAKE_TICK_HZ;
  const expectTaperingDrops = (speeds: number[], startMps: number) => {
    const drops = speeds.map((s, idx) => Math.abs((idx === 0 ? startMps : speeds[idx - 1]) - s));
    for (let i = 1; i < drops.length; i += 1) {
      expect(drops[i]).toBeLessThan(drops[i - 1]);
    }
  };

  it('full brake from 1.0 m/s tapers over an 800 ms ease-out ramp and engages standstill hold', async () => {
    const controller = new BrakeController();
    const { state, ctx } = createBrakeCtx(1.0, 1.0);

    const full = controller.brake('full', ctx);
    await vi.advanceTimersByTimeAsync(BRAKE_FULL_STOP_DURATION_MS);
    expect(await full).toEqual({ completed: true });
    // First tick follows the fixed 800 ms cubic ease-out curve.
    expect(state.speeds[0]).toBeCloseTo((1 - tickMs / BRAKE_FULL_STOP_DURATION_MS) ** 3, 6);
    expect(state.speeds.length).toBeGreaterThanOrEqual(4);
    expectTaperingDrops(state.speeds, 1.0);
    expect(state.speeds.every((s) => s >= HOLD_BRAKE_SPEED_MPS)).toBe(true);
    expect(state.holdCount).toBe(1);
    expect(state.stoppedCount).toBe(1);
  });

  it('brake step lowers forward cruise by 20% of max speed over 800 ms without holding', async () => {
    const controller = new BrakeController();
    const { state, ctx } = createBrakeCtx(1.0, 1.0, 1.0);

    let settled = false;
    const step = controller.brake('step', ctx).then((r) => {
      settled = true;
      return r;
    });
    await vi.advanceTimersByTimeAsync(BRAKE_FULL_STOP_DURATION_MS - tickMs);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(tickMs);
    expect(await step).toEqual({ completed: true });
    expect(state.speeds.length).toBe(BRAKE_FULL_STOP_DURATION_MS / tickMs);
    expect(state.speeds[0]).toBeCloseTo(0.8 + 0.2 * (1 - tickMs / BRAKE_FULL_STOP_DURATION_MS) ** 3, 6);
    expect(state.speeds[state.speeds.length - 1]).toBeCloseTo(0.8, 6);
    expectTaperingDrops(state.speeds, 1.0);
    expect(state.holdCount).toBe(0);
    expect(state.stoppedCount).toBe(0);
  });

  it('brake step in reverse keeps the direction of travel', async () => {
    const controller = new BrakeController();
    const { state, ctx } = createBrakeCtx(-0.6, -0.6, 1.0);

    const step = controller.brake('step', ctx);
    await vi.advanceTimersByTimeAsync(BRAKE_FULL_STOP_DURATION_MS);
    expect(await step).toEqual({ completed: true });
    expect(state.speeds.every((s) => s < 0)).toBe(true);
    expect(state.speeds[state.speeds.length - 1]).toBeCloseTo(-0.4, 6);
    expectTaperingDrops(state.speeds, -0.6);
    expect(state.holdCount).toBe(0);
  });

  it('brake step ending below HOLD_BRAKE_SPEED_MPS snaps to a held full stop over 800 ms', async () => {
    const controller = new BrakeController();
    const { state, ctx } = createBrakeCtx(0.22, 0.22, 1.0);

    const step = controller.brake('step', ctx);
    await vi.advanceTimersByTimeAsync(BRAKE_FULL_STOP_DURATION_MS);
    expect(await step).toEqual({ completed: true });
    expect(state.speeds[0]).toBeCloseTo(0.22 * (1 - tickMs / BRAKE_FULL_STOP_DURATION_MS) ** 3, 6);
    expect(state.holdCount).toBe(1);
    expect(state.stoppedCount).toBe(1);
  });

  it('brake step while accelerating clamps to live speed without speeding up', async () => {
    const controller = new BrakeController();
    const { state, ctx } = createBrakeCtx(0.2, 1.0, 1.0);

    expect(await controller.brake('step', ctx)).toEqual({ completed: true });
    expect(state.speeds).toHaveLength(1);
    expect(state.speeds[0]).toBeCloseTo(0.2, 6);
    expect(state.holdCount).toBe(0);
    expect(state.stoppedCount).toBe(0);
  });

  it('brake step counts down from the target speed while the car is still slowing toward it', async () => {
    const controller = new BrakeController();
    // Target lowered to 0.3 m/s; wheels still coasting at 0.6 m/s.
    const { state, ctx } = createBrakeCtx(0.6, 0.3, 1.0);

    const step = controller.brake('step', ctx);
    await vi.advanceTimersByTimeAsync(BRAKE_FULL_STOP_DURATION_MS);
    expect(await step).toEqual({ completed: true });
    expect(state.speeds.every((s) => s <= 0.6 + 1e-9)).toBe(true);
    expect(state.speeds[state.speeds.length - 1]).toBeCloseTo(0.1, 6);
    expectTaperingDrops(state.speeds, 0.6);
    expect(state.holdCount).toBe(0);
    expect(state.stoppedCount).toBe(0);
  });

  it('holds the wheels when either brake mode runs while stationary', async () => {
    const controller = new BrakeController();
    for (const mode of ['full', 'step'] as const) {
      for (const commanded of [0, 0.5]) {
        const { state, ctx } = createBrakeCtx(0.03, commanded, 1.0);
        expect(await controller.brake(mode, ctx)).toEqual({ completed: true });
        expect(state.speeds).toEqual([]);
        expect(state.holdCount).toBe(1);
        expect(state.stoppedCount).toBe(1);
      }
    }
  });

  it('reports a superseded brake step as incomplete and rejects unknown modes', async () => {
    const controller = new BrakeController();
    const { state, ctx } = createBrakeCtx(1.0, 1.0, 1.0);

    const first = controller.brake('step', ctx);
    await vi.advanceTimersByTimeAsync(100);
    const second = controller.brake('full', ctx);
    expect(await first).toEqual({ completed: false });
    await vi.advanceTimersByTimeAsync(BRAKE_FULL_STOP_DURATION_MS);
    expect(await second).toEqual({ completed: true });
    expect(state.holdCount).toBe(1);

    const third = controller.brake('step', { ...ctx, getLiveSpeedMps: () => 1.0, getCommandedSpeedMps: () => 1.0 });
    await vi.advanceTimersByTimeAsync(100);
    controller.cancel();
    expect(await third).toEqual({ completed: false });

    await expect(controller.brake('partial' as BrakeMode, ctx)).rejects.toThrow(/mode/i);
  });

  it('waits for streaming drive coast settle before reverse return and settles speed calibration coast cleanly', async () => {
    const flush = async (ticks = 20) => {
      for (let i = 0; i < ticks; i += 1) {
        await Promise.resolve();
      }
    };
    const listeners = new Set<(portId: number, tel: MotorTelemetry) => void>();
    const abortRegistry = new AbortRegistry();
    let steerTel: MotorTelemetry | null = null;
    let driveTel: MotorTelemetry | null = null;

    const emitSteer = (angleDeg: number, speedDegPerSec = 0) => {
      steerTel = { portId: 0x01, angleDeg, speedDegPerSec, updatedAt: Date.now() };
      for (const l of listeners) l(0x01, steerTel);
    };
    const emitDrive = (angleDeg: number, speedDegPerSec: number) => {
      driveTel = { portId: 0x00, angleDeg, speedDegPerSec, updatedAt: Date.now() };
      for (const l of listeners) l(0x00, driveTel);
    };

    await getOrCreateHubProfile('hub-stream-coast', 'Buggy');
    const sent: Uint8Array[] = [];
    const calPromise = runSteeringCalibrationFlow({
      hubId: 'hub-stream-coast',
      drivePort: 0x00,
      drivePolarity: -1,
      steerPort: 0x01,
      steerPolarity: 1,
      tireDiameterMm: 75.1,
      driveGearRatio: 28 / 36,
      send: async (pkt) => {
        sent.push(pkt);
      },
      getPortTelemetry: (portId) => (portId === 0x01 ? steerTel : portId === 0x00 ? driveTel : null),
      subscribeTelemetry: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      registerAbort: (c) => abortRegistry.register(c),
      onCommitted: () => undefined,
    });

    await flush();
    emitDrive(-100, -180);
    emitSteer(-26, 0);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();

    // Brake issued, coasting to -160 over 360 ms before settling; reverse StartSpeed must wait for coast settle
    await vi.advanceTimersByTimeAsync(160);
    emitDrive(-135, -100);
    await vi.advanceTimersByTimeAsync(200);
    emitDrive(-160, 0);
    await flush();
    const revCmdsBeforeSettle = sent.filter(
      (p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x07 && readInt8(p, 6) > 0,
    );
    expect(revCmdsBeforeSettle.length).toBe(0);

    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS + 35);
    await flush();
    expect(
      sent.filter((p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x07 && readInt8(p, 6) > 0).length,
    ).toBe(1);

    // Must travel full 160 deg back to 0 (hitting -60 is not enough)
    emitDrive(-60, 180);
    await flush();
    emitDrive(0, 180);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flush();

    // Pass 2 reaches +42 after rolling 110 deg, centers to +8 while reversing back to 0
    emitDrive(-110, -180);
    emitSteer(42, 0);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flush();
    emitDrive(0, 180);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flush();
    emitSteer(8, 0);
    await flush();

    expect(await calPromise).toEqual({
      leftLimit: -26,
      rightLimit: 42,
      centerPos: 8,
    });

    // DistanceCalibrationSession waits for drive coast frames past 250ms and releases brake hold (0)
    const distSession = new DistanceCalibrationSession();
    const distSent: Uint8Array[] = [];
    const distTargetDeg = computeDistanceCalTargetDeg(75.1, 28 / 36);
    driveTel = { portId: 0x00, angleDeg: 0, speedDegPerSec: 0, updatedAt: Date.now() };
    const distPromise = distSession.start({
      hubId: 'hub-stream-coast',
      drivePort: 0x00,
      drivePolarity: -1,
      tireDiameterMm: 75.1,
      driveGearRatio: 28 / 36,
      send: async (p) => {
        distSent.push(p);
      },
      getPortTelemetry: () => driveTel,
      subscribeTelemetry: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      registerAbort: (c) => abortRegistry.register(c),
    });

    await flush();
    emitDrive(-distTargetDeg, -200);
    await flush();
    await vi.advanceTimersByTimeAsync(200);
    emitDrive(-distTargetDeg - 40, -90);
    await vi.advanceTimersByTimeAsync(120);
    expect(distSession.isCompleted()).toBe(false);
    emitDrive(-distTargetDeg - 70, 0);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS + 25);
    await distPromise;
    expect(distSession.isCompleted()).toBe(true);
    expect(Array.from(distSent[distSent.length - 2])).toEqual([
      0x08, 0x00, 0x81, 0x00, 0x11, 0x51, 0x00, 127,
    ]);
    expect(Array.from(distSent[distSent.length - 1])).toEqual([
      0x08, 0x00, 0x81, 0x00, 0x11, 0x51, 0x00, 0,
    ]);
  });

  it('confirms straight tracking on pass 1 or across back-and-forth passes and reverses exact post-coast travel', async () => {
    const flush = async (ticks = 20) => {
      for (let i = 0; i < ticks; i += 1) {
        await Promise.resolve();
      }
    };
    const trimDeg = computeDistanceCalTargetDeg(75.1, 28 / 36, DISTANCE_CAL_TRIM_METERS);
    const makeHarness = (hubId: string, steerPolarity: 1 | -1) => {
      const sent: Uint8Array[] = [];
      const motorListeners = new Set<(portId: number, tel: MotorTelemetry) => void>();
      const imuListeners = new Set<(imu: ImuOrientationTelemetry) => void>();
      const abortRegistry = new AbortRegistry();
      let steerTel: MotorTelemetry | null = null;
      let driveTel: MotorTelemetry | null = { portId: 0x00, angleDeg: 0, speedDegPerSec: 0, updatedAt: Date.now() };
      let imuTel: ImuOrientationTelemetry | null = {
        portId: 0x63,
        rawAxes: [0, 0, 0],
        rawYawDeg: 0,
        headingDeg: 0,
        updatedAt: Date.now(),
      };

      const emitSteer = (angleDeg: number, speedDegPerSec = 0) => {
        steerTel = { portId: 0x01, angleDeg, speedDegPerSec, updatedAt: Date.now() };
        for (const l of motorListeners) l(0x01, steerTel);
      };
      const emitDrive = (angleDeg: number, speedDegPerSec: number) => {
        driveTel = { portId: 0x00, angleDeg, speedDegPerSec, updatedAt: Date.now() };
        for (const l of motorListeners) l(0x00, driveTel);
      };
      const emitImu = (headingDeg: number) => {
        imuTel = {
          portId: 0x63,
          rawAxes: [headingDeg, 0, 0],
          rawYawDeg: headingDeg,
          headingDeg,
          updatedAt: Date.now(),
        };
        for (const l of imuListeners) l(imuTel);
      };

      const start = (limits: SteeringCalibrationLimits) =>
        runStraightTrackingTrimFlow({
          hubId,
          drivePort: 0x00,
          drivePolarity: -1,
          steerPort: 0x01,
          steerPolarity,
          tireDiameterMm: 75.1,
          driveGearRatio: 28 / 36,
          limits,
          send: async (pkt) => {
            sent.push(pkt);
            echoSteerGoTo(pkt, emitSteer);
          },
          getPortTelemetry: (portId) =>
            portId === 0x01 ? steerTel : portId === 0x00 ? driveTel : null,
          subscribeTelemetry: (l) => {
            motorListeners.add(l);
            return () => motorListeners.delete(l);
          },
          getImuTelemetry: () => imuTel,
          subscribeImu: (l) => {
            imuListeners.add(l);
            return () => imuListeners.delete(l);
          },
          registerAbort: (c) => abortRegistry.register(c),
        });

      return { sent, abortRegistry, emitSteer, emitDrive, emitImu, start };
    };

    // 1. Pass 1 within ±2° still reverses exact post-coast travel back to start before 1m drive
    await getOrCreateHubProfile('hub-trim-p1', 'Buggy');
    const h1 = makeHarness('hub-trim-p1', 1);
    h1.emitSteer(0, 0);
    const p1 = h1.start({ leftLimit: -90, rightLimit: 90, centerPos: 0 });
    await flush();
    expect(h1.sent[0][5]).toBe(0x0d);
    expect(h1.sent[0][11]).toBe(STEER_MAX_POWER);

    // Roll forward trimDeg, coast 30 deg extra -> total -trimDeg - 30
    h1.emitDrive(-trimDeg, -180);
    await flush();
    h1.emitImu(1.0);
    await vi.advanceTimersByTimeAsync(125);
    h1.emitDrive(-trimDeg - 30, 0);
    h1.emitImu(1.0);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();

    // Reverse exact post-coast displacement (trimDeg + 30) -> returns to 0
    const driveCmds1 = h1.sent.filter((p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x07);
    expect(driveCmds1.length).toBe(2); // 1 forward + 1 reverse
    expect(readInt8(driveCmds1[1], 6)).toBeGreaterThan(0);
    h1.emitDrive(-trimDeg, 180);
    await flush();
    h1.emitDrive(0, 180);
    await vi.advanceTimersByTimeAsync(120);
    h1.emitImu(1.0);
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
    await flush();
    expect(await p1).toEqual({ centerPos: 0, attempts: 1, measuredYawDeltaDeg: 1 });

    // 2. Pass 1 drifts +12° clockwise (adjusts -4° for steerPolarity: 1), pass 2 confirms +1.0°
    await getOrCreateHubProfile('hub-trim-p2', 'Buggy');
    const h2 = makeHarness('hub-trim-p2', 1);
    h2.emitSteer(-10, 0);
    const p2 = h2.start({ leftLimit: -110, rightLimit: 90, centerPos: -10 });
    await flush();
    h2.emitDrive(-trimDeg, -180);
    await flush();
    h2.emitImu(12);
    await vi.advanceTimersByTimeAsync(120);
    h2.emitImu(12);
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flush();
    h2.emitDrive(0, 180);
    await vi.advanceTimersByTimeAsync(120);
    h2.emitImu(12);
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flush();

    // Pass 2 centers to -14 (-10 + round(-12 * 0.35)) with STEER_MAX_POWER; each pass pre-loads 10° below its center
    const steerGoTos = h2.sent
      .filter((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x0d)
      .map((p) => ({
        pos: new DataView(p.buffer).getInt32(6, true),
        maxPower: p[11],
      }));
    expect(steerGoTos).toEqual([
      { pos: -20, maxPower: STEER_MAX_POWER },
      { pos: -10, maxPower: STEER_MAX_POWER },
      { pos: -24, maxPower: STEER_MAX_POWER },
      { pos: -14, maxPower: STEER_MAX_POWER },
    ]);
    h2.emitImu(12);
    h2.emitSteer(-14, 0);
    await flush();
    h2.emitDrive(-trimDeg, -180);
    await flush();
    h2.emitImu(13); // +1° drift
    await vi.advanceTimersByTimeAsync(120);
    h2.emitImu(13);
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flush();
    h2.emitDrive(0, 180);
    await vi.advanceTimersByTimeAsync(120);
    h2.emitImu(13);
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flush();
    expect(await p2).toEqual({ centerPos: -14, attempts: 2, measuredYawDeltaDeg: 1 });

    // 3. Reversed steerPolarity (-1) nudges small +2.2° drift by +1° (minimum non-zero step)
    await getOrCreateHubProfile('hub-trim-neg-pol', 'Buggy');
    const h3 = makeHarness('hub-trim-neg-pol', -1);
    h3.emitSteer(0, 0);
    const p3 = h3.start({ leftLimit: -90, rightLimit: 90, centerPos: 0 });
    await flush();
    h3.emitDrive(-trimDeg, -180);
    await flush();
    h3.emitImu(2.2);
    await vi.advanceTimersByTimeAsync(120);
    h3.emitImu(2.2);
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flush();
    h3.emitDrive(0, 180);
    await vi.advanceTimersByTimeAsync(120);
    h3.emitImu(2.2);
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flush();
    const lastSteerTarget = new DataView(
      h3.sent.filter((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x0d).slice(-1)[0].buffer,
    ).getInt32(6, true);
    expect(lastSteerTarget).toBe(1); // rawStep=-1 * steerPolarity(-1) = +1
    h3.emitImu(2.2);
    h3.emitSteer(1, 0);
    await flush();
    h3.emitDrive(-trimDeg, -180);
    await flush();
    h3.emitImu(2.2);
    await vi.advanceTimersByTimeAsync(120);
    h3.emitImu(2.2);
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flush();
    h3.emitDrive(0, 180);
    await vi.advanceTimersByTimeAsync(120);
    h3.emitImu(2.2);
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flush();
    expect(await p3).toEqual({ centerPos: 1, attempts: 2, measuredYawDeltaDeg: 0 });
  });

  it('handles obstacle shrink, early-veer cutoff, non-convergence, bound saturation, and mid-trim aborts', async () => {
    const flush = async (ticks = 20) => {
      for (let i = 0; i < ticks; i += 1) {
        await Promise.resolve();
      }
    };
    const trimDeg = computeDistanceCalTargetDeg(75.1, 28 / 36, DISTANCE_CAL_TRIM_METERS);
    const minTrimDeg = computeDistanceCalTargetDeg(75.1, 28 / 36, DISTANCE_CAL_TRIM_MIN_METERS);

    const setup = async (hubId: string) => {
      await getOrCreateHubProfile(hubId, 'Buggy');
      const sent: Uint8Array[] = [];
      const motorListeners = new Set<(portId: number, tel: MotorTelemetry) => void>();
      const imuListeners = new Set<(imu: ImuOrientationTelemetry) => void>();
      const abortRegistry = new AbortRegistry();
      let steerTel: MotorTelemetry | null = { portId: 0x01, angleDeg: 0, speedDegPerSec: 0, updatedAt: Date.now() };
      let driveTel: MotorTelemetry | null = { portId: 0x00, angleDeg: 0, speedDegPerSec: 0, updatedAt: Date.now() - 1 };
      let imuTel: ImuOrientationTelemetry | null = {
        portId: 0x63,
        rawAxes: [0, 0, 0],
        rawYawDeg: 0,
        headingDeg: 0,
        updatedAt: Date.now(),
      };
      const emitSteer = (angleDeg: number) => {
        steerTel = { portId: 0x01, angleDeg, speedDegPerSec: 0, updatedAt: Date.now() };
        for (const l of motorListeners) l(0x01, steerTel);
      };
      const emitDrive = (angleDeg: number, speedDegPerSec: number) => {
        driveTel = { portId: 0x00, angleDeg, speedDegPerSec, updatedAt: Date.now() };
        for (const l of motorListeners) l(0x00, driveTel);
      };
      const emitImu = (headingDeg: number) => {
        imuTel = {
          portId: 0x63,
          rawAxes: [headingDeg, 0, 0],
          rawYawDeg: headingDeg,
          headingDeg,
          updatedAt: Date.now(),
        };
        for (const l of imuListeners) l(imuTel);
      };
      const start = (limits: SteeringCalibrationLimits) =>
        runStraightTrackingTrimFlow({
          hubId,
          drivePort: 0x00,
          drivePolarity: -1,
          steerPort: 0x01,
          steerPolarity: 1,
          tireDiameterMm: 75.1,
          driveGearRatio: 28 / 36,
          limits,
          send: async (p) => {
            sent.push(p);
            echoSteerGoTo(p, emitSteer);
          },
          getPortTelemetry: (p) => (p === 0x01 ? steerTel : p === 0x00 ? driveTel : null),
          subscribeTelemetry: (l) => {
            motorListeners.add(l);
            return () => motorListeners.delete(l);
          },
          getImuTelemetry: () => imuTel,
          subscribeImu: (l) => {
            imuListeners.add(l);
            return () => imuListeners.delete(l);
          },
          registerAbort: (c) => abortRegistry.register(c),
        });
      return { sent, emitSteer, emitDrive, emitImu, start };
    };

    // 1. Forward obstacle shrink (0.75x >= min) discards skewed yaw, reverses, and succeeds; early-veer 15° cuts pass short
    const obs = await setup('hub-trim-obs');
    const obsPromise = obs.start({ leftLimit: -90, rightLimit: 90, centerPos: 0 });
    await flush();
    const hitDeg = Math.ceil(minTrimDeg / 0.75) + 20;
    obs.emitDrive(-hitDeg, 0);
    obs.emitImu(10); // obstacle bump skewed yaw (< 15 deg early veer) -> must be discarded!
    await vi.advanceTimersByTimeAsync(120);
    obs.emitImu(10);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS - 120);
    await flush();
    // Brake + settle + reverse hitDeg
    await vi.advanceTimersByTimeAsync(120);
    obs.emitImu(10);
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flush();
    obs.emitDrive(0, 180);
    await vi.advanceTimersByTimeAsync(120);
    obs.emitImu(10);
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flush();

    // Retry pass 1 (still candidateCenter 0 because obstacle yaw was discarded!) hits 15° early-veer mid-roll
    expect(obs.sent.filter((p) => p[2] === 0x81 && p[3] === 0x01 && p[5] === 0x0d).map((p) => new DataView(p.buffer).getInt32(6, true))).toEqual([-10, 0, -10, 0]);
    obs.emitDrive(-60, -180);
    obs.emitImu(25); // +15° from 10
    await flush();
    await vi.advanceTimersByTimeAsync(120);
    obs.emitImu(25);
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flush();
    obs.emitDrive(0, 180); // reverses exact 60°
    await vi.advanceTimersByTimeAsync(120);
    obs.emitImu(25);
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flush();

    // Adjusted to -5° (round(-15 * 0.35)), completes shrunk roll straight
    const shrunkTarget = Math.floor(hitDeg * 0.75);
    obs.emitSteer(-5);
    obs.emitImu(25);
    await flush();
    obs.emitDrive(-shrunkTarget, -180);
    obs.emitImu(26);
    await vi.advanceTimersByTimeAsync(120);
    obs.emitImu(26);
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flush();
    obs.emitDrive(0, 180);
    await vi.advanceTimersByTimeAsync(120);
    obs.emitImu(26);
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flush();
    expect(await obsPromise).toEqual({ centerPos: -5, attempts: 2, measuredYawDeltaDeg: 1 });

    // 2. Insufficient clear space aborts cleanly and releases drive motor (0)
    const tight = await setup('hub-trim-tight');
    const tightPromise = tight.start({ leftLimit: -90, rightLimit: 90, centerPos: 0 });
    const tightAssert = expect(tightPromise).rejects.toThrow(/clear space/i);
    await flush();
    tight.emitDrive(-50, 0);
    await vi.advanceTimersByTimeAsync(120);
    tight.emitImu(0);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS - 120);
    await flush();
    await vi.advanceTimersByTimeAsync(120);
    tight.emitImu(0);
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await tightAssert;
    expect(tight.sent[tight.sent.length - 1][7]).toBe(0);

    // 3. Non-convergence across 5 passes aborts and releases drive motor
    const noConv = await setup('hub-trim-5fail');
    const noConvPromise = noConv.start({ leftLimit: -100, rightLimit: 100, centerPos: 0 });
    const noConvAssert = expect(noConvPromise).rejects.toThrow(/5 passes/i);
    await flush();
    let expectedCenter = 0;
    let totalYaw = 0;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      noConv.emitSteer(expectedCenter);
      noConv.emitImu(totalYaw);
      await flush();
      noConv.emitDrive(-trimDeg, -180);
      totalYaw += 5;
      noConv.emitImu(totalYaw);
      await vi.advanceTimersByTimeAsync(120);
      noConv.emitImu(totalYaw);
      await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
      await flush();
      noConv.emitDrive(0, 180);
      await vi.advanceTimersByTimeAsync(120);
      noConv.emitImu(totalYaw);
      await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
      await flush();
      expectedCenter -= 2; // round(-5 * 0.35) = -2
    }
    await noConvAssert;
    expect(noConv.sent[noConv.sent.length - 1][7]).toBe(0);

    // 4. Bound saturation aborts early without running remaining attempts
    const bound = await setup('hub-trim-bound');
    const boundPromise = bound.start({ leftLimit: -20, rightLimit: 20, centerPos: 0 });
    const boundAssert = expect(boundPromise).rejects.toThrow(/adjustment limit/i);
    await flush();
    bound.emitDrive(-trimDeg, -180);
    bound.emitImu(25); // step = -8
    await vi.advanceTimersByTimeAsync(120);
    bound.emitImu(25);
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flush();
    bound.emitDrive(0, 180);
    await vi.advanceTimersByTimeAsync(120);
    bound.emitImu(25);
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flush();
    // Pass 2 at -8 hits clamp (-10) on next step if drift keeps pushing left; first move to -8 then drift +25 -> -10, then drift +25 -> saturated!
    bound.emitSteer(-8);
    bound.emitImu(25);
    await flush();
    bound.emitDrive(-trimDeg, -180);
    bound.emitImu(50);
    await vi.advanceTimersByTimeAsync(120);
    bound.emitImu(50);
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flush();
    bound.emitDrive(0, 180);
    await vi.advanceTimersByTimeAsync(120);
    bound.emitImu(50);
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flush();
    bound.emitSteer(-10);
    bound.emitImu(50);
    await flush();
    bound.emitDrive(-trimDeg, -180);
    bound.emitImu(75);
    await vi.advanceTimersByTimeAsync(120);
    bound.emitImu(75);
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flush();
    bound.emitDrive(0, 180);
    await vi.advanceTimersByTimeAsync(120);
    bound.emitImu(75);
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await boundAssert;

    // 5. Mid-trim stale IMU, return-reverse stall, and timeout abort cleanly
    const stale = await setup('hub-trim-stale');
    const stalePromise = stale.start({ leftLimit: -90, rightLimit: 90, centerPos: 0 });
    const staleAssert = expect(stalePromise).rejects.toThrow(/orientation updates stalled/i);
    await flush();
    stale.emitDrive(-20, -120);
    await vi.advanceTimersByTimeAsync(160);
    stale.emitDrive(-60, -120);
    await vi.advanceTimersByTimeAsync(170);
    await staleAssert;
    expect(stale.sent[stale.sent.length - 1][7]).toBe(0);

    const revStall = await setup('hub-trim-revstall');
    const revStallPromise = revStall.start({ leftLimit: -90, rightLimit: 90, centerPos: 0 });
    const revStallAssert = expect(revStallPromise).rejects.toThrow(/stall on return/i);
    await flush();
    revStall.emitDrive(-trimDeg, -180);
    revStall.emitImu(10);
    await vi.advanceTimersByTimeAsync(120);
    revStall.emitImu(10);
    await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
    await flush();
    revStall.emitDrive(-trimDeg, 0);
    await vi.advanceTimersByTimeAsync(125);
    revStall.emitImu(10);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS - 125);
    await revStallAssert;

    const fwdTimeout = await setup('hub-trim-timeout');
    const fwdTimeoutPromise = fwdTimeout.start({ leftLimit: -90, rightLimit: 90, centerPos: 0 });
    const fwdTimeoutAssert = expect(fwdTimeoutPromise).rejects.toThrow(/timed out/i);
    await flush();
    let crawlDeg = 0;
    for (let ms = 0; ms < DISTANCE_CAL_TRIM_TIMEOUT_MS; ms += 200) {
      await vi.advanceTimersByTimeAsync(200);
      crawlDeg -= 3;
      fwdTimeout.emitDrive(crawlDeg, -15);
      fwdTimeout.emitImu(0);
    }
    await fwdTimeoutAssert;
  });

  it('approaches every trim candidate center from the lower-position side and re-approaches once when backlash leaves steering off target', async () => {
    const flush = async (ticks = 50) => {
      for (let i = 0; i < ticks; i += 1) {
        await Promise.resolve();
      }
    };
    const trimDeg = computeDistanceCalTargetDeg(75.1, 28 / 36, DISTANCE_CAL_TRIM_METERS);

    const setup = async (
      hubId: string,
      steerPolarity: 1 | -1,
      report?: (target: number, centerMoveIndex: number) => number,
    ) => {
      await getOrCreateHubProfile(hubId, 'Buggy');
      const sent: Uint8Array[] = [];
      const motorListeners = new Set<(portId: number, tel: MotorTelemetry) => void>();
      const imuListeners = new Set<(imu: ImuOrientationTelemetry) => void>();
      const abortRegistry = new AbortRegistry();
      let steerTel: MotorTelemetry | null = { portId: 0x01, angleDeg: 0, speedDegPerSec: 0, updatedAt: Date.now() };
      let driveTel: MotorTelemetry | null = { portId: 0x00, angleDeg: 0, speedDegPerSec: 0, updatedAt: Date.now() - 1 };
      let imuTel: ImuOrientationTelemetry | null = {
        portId: 0x63,
        rawAxes: [0, 0, 0],
        rawYawDeg: 0,
        headingDeg: 0,
        updatedAt: Date.now(),
      };
      const emitSteer = (angleDeg: number) => {
        steerTel = { portId: 0x01, angleDeg, speedDegPerSec: 0, updatedAt: Date.now() };
        for (const l of motorListeners) l(0x01, steerTel);
      };
      const emitDrive = (angleDeg: number, speedDegPerSec: number) => {
        driveTel = { portId: 0x00, angleDeg, speedDegPerSec, updatedAt: Date.now() };
        for (const l of motorListeners) l(0x00, driveTel);
      };
      const emitImu = (headingDeg: number) => {
        imuTel = {
          portId: 0x63,
          rawAxes: [headingDeg, 0, 0],
          rawYawDeg: headingDeg,
          headingDeg,
          updatedAt: Date.now(),
        };
        for (const l of imuListeners) l(imuTel);
      };
      // Every second steering GoTo of a pass is the move onto the candidate center itself.
      let steerGoToCount = 0;
      const start = (limits: SteeringCalibrationLimits) =>
        runStraightTrackingTrimFlow({
          hubId,
          drivePort: 0x00,
          drivePolarity: -1,
          steerPort: 0x01,
          steerPolarity,
          tireDiameterMm: 75.1,
          driveGearRatio: 28 / 36,
          limits,
          send: async (p) => {
            sent.push(p);
            if (isSteerGoTo(p)) {
              steerGoToCount += 1;
              const isCenterMove = steerGoToCount % 2 === 0;
              const centerMoveIndex = steerGoToCount / 2 - 1;
              echoSteerGoTo(p, emitSteer, (target) =>
                isCenterMove && report ? report(target, centerMoveIndex) : target,
              );
            }
          },
          getPortTelemetry: (p) => (p === 0x01 ? steerTel : p === 0x00 ? driveTel : null),
          subscribeTelemetry: (l) => {
            motorListeners.add(l);
            return () => motorListeners.delete(l);
          },
          getImuTelemetry: () => imuTel,
          subscribeImu: (l) => {
            imuListeners.add(l);
            return () => imuListeners.delete(l);
          },
          registerAbort: (c) => abortRegistry.register(c),
        });
      const steerGoTos = () => sent.filter((p) => isSteerGoTo(p)).map((p) => readInt32(p, 6));
      const driveStarts = () => sent.filter((p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x07);
      /** Forward roll with `yaw` drift, then the exact reverse back to 0. */
      const runPass = async (yaw: number) => {
        emitDrive(-trimDeg, -180);
        await flush();
        emitImu(yaw);
        await vi.advanceTimersByTimeAsync(120);
        emitImu(yaw);
        await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
        await flush();
        emitDrive(0, 180);
        await vi.advanceTimersByTimeAsync(120);
        emitImu(yaw);
        await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS - 120);
        await flush();
      };
      /** Keep IMU fresh while an off-target steering move waits out its stall settle. */
      const waitSteerStall = async (heading: number) => {
        for (let i = 0; i < 8; i += 1) {
          emitImu(heading);
          await vi.advanceTimersByTimeAsync(50);
        }
        emitImu(heading);
        await flush();
      };
      return { sent, start, steerGoTos, driveStarts, runPass, waitSteerStall };
    };

    // 1. Each pass pre-loads 10° below the candidate before moving onto it: centers 0 then -4
    const seq = await setup('hub-trim-approach', 1);
    const seqPromise = seq.start({ leftLimit: -100, rightLimit: 100, centerPos: 0 });
    await flush();
    expect(seq.steerGoTos()).toEqual([-10, 0]);
    expect(seq.driveStarts()).toHaveLength(1);
    await seq.runPass(12); // round(-12 * 0.35) = -4
    expect(seq.steerGoTos()).toEqual([-10, 0, -14, -4]);
    await seq.runPass(13); // +1° drift confirms -4
    expect(await seqPromise).toEqual({ centerPos: -4, attempts: 2, measuredYawDeltaDeg: 1 });

    // 2. Reversed steerPolarity still approaches from the lower-position side (candidate +1 -> -9)
    const neg = await setup('hub-trim-approach-neg', -1);
    const negPromise = neg.start({ leftLimit: -90, rightLimit: 90, centerPos: 0 });
    await flush();
    await neg.runPass(2.2); // rawStep -1 * steerPolarity -1 = +1
    expect(neg.steerGoTos()).toEqual([-10, 0, -9, 1]);
    await neg.runPass(2.2);
    expect(await negPromise).toEqual({ centerPos: 1, attempts: 2, measuredYawDeltaDeg: 0 });

    // 3. Pre-load clamps to leftLimit + 1; backlash leaves steering 3° off once -> one re-approach, then drive
    const retry = await setup('hub-trim-approach-retry', 1, (target, index) =>
      index === 0 ? target + 3 : target,
    );
    const retryPromise = retry.start({ leftLimit: -8, rightLimit: 90, centerPos: 0 });
    await flush();
    expect(retry.steerGoTos()).toEqual([-7, 0]);
    expect(retry.driveStarts()).toHaveLength(0);
    await retry.waitSteerStall(0);
    expect(retry.steerGoTos()).toEqual([-7, 0, -7, 0]);
    expect(retry.driveStarts()).toHaveLength(1);
    await retry.runPass(1);
    expect(await retryPromise).toEqual({ centerPos: 0, attempts: 1, measuredYawDeltaDeg: 1 });
    expect(retry.steerGoTos()).toEqual([-7, 0, -7, 0]);

    // 4. Still off after the re-approach -> proceeds with the pass anyway (no third approach, no failure)
    const stuck = await setup('hub-trim-approach-stuck', 1, (target) => target + 3);
    const stuckPromise = stuck.start({ leftLimit: -8, rightLimit: 90, centerPos: 0 });
    await flush();
    await stuck.waitSteerStall(0);
    expect(stuck.driveStarts()).toHaveLength(0);
    await stuck.waitSteerStall(0);
    expect(stuck.steerGoTos()).toEqual([-7, 0, -7, 0]);
    expect(stuck.driveStarts()).toHaveLength(1);
    await stuck.runPass(1);
    expect(await stuckPromise).toEqual({ centerPos: 0, attempts: 1, measuredYawDeltaDeg: 1 });
    expect(stuck.steerGoTos()).toEqual([-7, 0, -7, 0]);
  });
});
