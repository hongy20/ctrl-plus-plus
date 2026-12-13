import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  BRAKE_TICK_HZ,
  CALIBRATION_STALL_TIMEOUT_MS,
  SPEED_CAL_TIMEOUT_MS,
  STALL_HOLD_MS,
  STEER_ROLL_TRIM_EARLY_YAW_DEG,
  STEER_ROLL_TRIM_METERS,
  STEER_ROLL_TRIM_MIN_METERS,
  STEER_ROLL_TRIM_SETTLE_MS,
  STEER_ROLL_TRIM_SHRINK_RATIO,
  STEER_ROLL_TRIM_TIMEOUT_MS,
} from '../core/constants.ts';
import type { MotorTelemetry, SteeringCalibrationLimits } from '../core/contracts.ts';
import {
  forgetHub,
  getOrCreateHubProfile,
  listRememberedHubs,
  resetHubCalibration,
  updateHubParameters,
} from '../core/storage.ts';
import { BrakeController } from './braking.ts';
import {
  SpeedCalibrationSession,
  runSteeringCalibrationFlow,
} from './calibration.ts';
import { computeSpeedCalTargetDeg, computeTheoreticalMeters } from './telemetry.ts';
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

  it('runs 2-pass steering homing fallback when IMU absent, computes center, and applies session ordered limits', async () => {
    await getOrCreateHubProfile('hub-1', 'Buggy');
    const sent: Uint8Array[] = [];
    let currentSteer: MotorTelemetry | null = null;
    const listeners = new Set<(portId: number, tel: MotorTelemetry) => void>();
    const abortRegistry = new AbortRegistry();
    const committedLimits: SteeringCalibrationLimits[] = [];

    const emitSteer = (angleDeg: number, speedDegPerSec: number) => {
      currentSteer = { portId: 0x01, angleDeg, speedDegPerSec, updatedAt: Date.now() };
      for (const listener of listeners) {
        listener(0x01, currentSteer);
      }
    };

    const calPromise = runSteeringCalibrationFlow({
      hubId: 'hub-1',
      drivePort: 0x00,
      drivePolarity: -1,
      steerPort: 0x01,
      steerPolarity: 1,
      tireDiameterMm: 75.1,
      driveGearRatio: 28 / 36,
      send: async (pkt) => {
        sent.push(pkt);
      },
      getPortTelemetry: (portId) => (portId === 0x01 ? currentSteer : null),
      getHeadingDeg: () => null,
      subscribeTelemetry: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      registerAbort: (c) => abortRegistry.register(c),
      onCommitted: (limits) => {
        committedLimits.push(limits);
      },
    });

    await Promise.resolve();
    emitSteer(-110, 0);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);

    await Promise.resolve();
    emitSteer(90, 0);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);

    const result = await calPromise;
    expect(result.mode).toBe('homing-fallback');
    expect(result.rawCenterPos).toBe(-10);
    expect(result.finalCenterPos).toBe(-10);
    expect(result.measuredYawDeltaDeg).toBeNull();
    expect(result.attempts).toBe(0);
    expect(result.leftLimit).toBe(-110);
    expect(result.rightLimit).toBe(90);
    expect(committedLimits).toEqual([{ leftLimit: -110, rightLimit: 90, centerPos: -10 }]);
    expect(listRememberedHubs().find((h) => h.hubId === 'hub-1')?.calibration).toEqual({ kCal: 1.0 });

    // Last outbound packet centers steering to -10
    expect(Array.from(sent[sent.length - 1])).toEqual([
      0x0e, 0x00, 0x81, 0x01, 0x11, 0x0d, 0xf6, 0xff, 0xff, 0xff, 30, 40, 127, 0x00,
    ]);
  });

  it('orders bounds with negative steerPolarity, rejects timeout, zero-span jam, and stale epoch', async () => {
    await getOrCreateHubProfile('hub-neg', 'Neg Steer');
    let currentSteer: MotorTelemetry | null = null;
    const listeners = new Set<(portId: number, tel: MotorTelemetry) => void>();
    const abortRegistry = new AbortRegistry();

    const emitSteer = (angleDeg: number, speedDegPerSec: number) => {
      currentSteer = { portId: 0x01, angleDeg, speedDegPerSec, updatedAt: Date.now() };
      for (const listener of listeners) {
        listener(0x01, currentSteer);
      }
    };

    const negPromise = runSteeringCalibrationFlow({
      hubId: 'hub-neg',
      drivePort: 0x00,
      drivePolarity: -1,
      steerPort: 0x01,
      steerPolarity: -1,
      tireDiameterMm: 75.1,
      driveGearRatio: 28 / 36,
      send: async () => undefined,
      getPortTelemetry: (portId) => (portId === 0x01 ? currentSteer : null),
      getHeadingDeg: () => null,
      subscribeTelemetry: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      registerAbort: (c) => abortRegistry.register(c),
      onCommitted: () => undefined,
    });
    await Promise.resolve();
    emitSteer(90, 0);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await Promise.resolve();
    emitSteer(-110, 0);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    const negResult = await negPromise;
    expect(negResult).toEqual({
      leftLimit: -110,
      rightLimit: 90,
      mode: 'homing-fallback',
      rawCenterPos: -10,
      finalCenterPos: -10,
      measuredYawDeltaDeg: null,
      attempts: 0,
    });

    // Timeout if no stall arrives
    const sentTimeout: Uint8Array[] = [];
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
      getHeadingDeg: () => null,
      subscribeTelemetry: () => () => undefined,
      registerAbort: (c) => abortRegistry.register(c),
      onCommitted: () => undefined,
    });
    const timeoutAssert = expect(timeoutPromise).rejects.toThrow(/timed out/i);
    await vi.advanceTimersByTimeAsync(CALIBRATION_STALL_TIMEOUT_MS);
    await timeoutAssert;
    expect(decodeLwpMessage(sentTimeout[sentTimeout.length - 1])).toBeDefined();

    // Mechanical jam (span < MIN_STEER_SPAN_DEG)
    currentSteer = null;
    const jamPromise = runSteeringCalibrationFlow({
      hubId: 'hub-neg',
      drivePort: 0x00,
      drivePolarity: -1,
      steerPort: 0x01,
      steerPolarity: 1,
      tireDiameterMm: 75.1,
      driveGearRatio: 28 / 36,
      send: async () => undefined,
      getPortTelemetry: (portId) => (portId === 0x01 ? currentSteer : null),
      getHeadingDeg: () => null,
      subscribeTelemetry: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      registerAbort: (c) => abortRegistry.register(c),
      onCommitted: () => undefined,
    });
    const jamAssert = expect(jamPromise).rejects.toThrow(/span too small/i);
    await Promise.resolve();
    emitSteer(5, 0);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await Promise.resolve();
    emitSteer(10, 0);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await jamAssert;

    // Reset during steering calibration aborts and rejects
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
      getHeadingDeg: () => null,
      subscribeTelemetry: () => () => undefined,
      registerAbort: (c) => abortRegistry.register(c),
      onCommitted: onAbortCommitted,
    });
    const resetAbortAssert = expect(resetAbortPromise).rejects.toThrow(/invalidated/i);
    await resetHubCalibration('hub-neg');
    await resetAbortAssert;
    expect(onAbortCommitted).not.toHaveBeenCalled();

    // Tire diameter change during steering calibration also aborts stale trim run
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
      getHeadingDeg: () => null,
      subscribeTelemetry: () => () => undefined,
      registerAbort: (c) => abortRegistry.register(c),
      onCommitted: onAbortCommitted,
    });
    const diameterAbortAssert = expect(diameterAbortPromise).rejects.toThrow(/invalidated/i);
    await updateHubParameters('hub-neg', { tireDiameterMm: 82 });
    await diameterAbortAssert;
    expect(onAbortCommitted).not.toHaveBeenCalled();
  });

  it('handles 2-step speed calibration, save validation, stall/timeout aborts, and abort cleanup', async () => {
    await getOrCreateHubProfile('hub-spd', 'Buggy');
    const session = new SpeedCalibrationSession();
    const abortRegistry = new AbortRegistry();
    const sent: Uint8Array[] = [];
    let currentDrive: MotorTelemetry | null = null;
    const listeners = new Set<(portId: number, tel: MotorTelemetry) => void>();

    // Target < 1 rejects before sending motor command
    await expect(
      session.start({
        hubId: 'hub-spd',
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

    const targetDeg = computeSpeedCalTargetDeg(75.1, 28 / 36);
    const runPromise = session.start({
      hubId: 'hub-spd',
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
    // Early save rejected before completion
    await expect(session.save(1.0, 75.1, () => undefined)).rejects.toThrow(/no completed/i);

    // Negative displacement (-targetDeg) brakes, waits for stop, and releases (StartPower 0)
    currentDrive = { portId: 0x00, angleDeg: -targetDeg, speedDegPerSec: -200, updatedAt: Date.now() };
    for (const l of listeners) {
      l(0x00, currentDrive);
    }
    await Promise.resolve();
    expect(session.isCompleted()).toBe(false);
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
    await runPromise;
    expect(Array.from(sent[sent.length - 2])).toEqual([0x08, 0x00, 0x81, 0x00, 0x11, 0x51, 0x00, 127]);
    expect(Array.from(sent[sent.length - 1])).toEqual([0x08, 0x00, 0x81, 0x00, 0x11, 0x51, 0x00, 0]);

    const theoretical = computeTheoreticalMeters(targetDeg, 75.1, 28 / 36);
    expect(session.getBoundTheoreticalMeters()).toBeCloseTo(theoretical, 6);
    const saved = await session.save(1.08, 75.1, () => undefined);
    expect(saved.calibration.kCal).toBeCloseTo(1.08 / theoretical, 6);
    expect(session.getBoundTheoreticalMeters()).toBeNull();

    // Complete second run cleanly, then change diameter -> save rejected
    const run2 = session.start({
      hubId: 'hub-spd',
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
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
    await run2;
    await updateHubParameters('hub-spd', { tireDiameterMm: 80 });
    await expect(session.save(1.0, 80, () => undefined)).rejects.toThrow(/diameter changed/i);

    // Throwing beforeCommit aborts save without overwriting kCal
    const run3 = session.start({
      hubId: 'hub-spd',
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
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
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
    expect(listRememberedHubs().find((h) => h.hubId === 'hub-spd')?.calibration.kCal).toBe(1.0);

    // Timeout abort & forget rejection
    const timeoutSent: Uint8Array[] = [];
    const timeoutRun = session.start({
      hubId: 'hub-spd',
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
    await vi.advanceTimersByTimeAsync(SPEED_CAL_TIMEOUT_MS);
    await timeoutAssert;
    expect(Array.from(timeoutSent[timeoutSent.length - 2])).toEqual([0x08, 0x00, 0x81, 0x00, 0x11, 0x51, 0x00, 127]);
    expect(Array.from(timeoutSent[timeoutSent.length - 1])).toEqual([0x08, 0x00, 0x81, 0x00, 0x11, 0x51, 0x00, 0]);

    await forgetHub('hub-spd');
    session.abort();
    expect(session.hasPending()).toBe(false);
    expect(session.isCompleted()).toBe(false);
    expect(session.getBoundTheoreticalMeters()).toBeNull();
  });

  it('ramps progressive braking to stop, supports partial slowdown, clamping, and superseding', async () => {
    const controller = new BrakeController();
    let liveSpeed = 1.0;
    let commandedSpeed = 1.0;
    const speeds: number[] = [];
    let holdCount = 0;
    let stoppedCount = 0;

    const ctx = {
      getLiveSpeedMps: () => liveSpeed,
      getCommandedSpeedMps: () => commandedSpeed,
      sendDriveSpeed: async (mps: number) => {
        speeds.push(mps);
        liveSpeed = mps;
        commandedSpeed = mps;
      },
      sendBrakeHold: async () => {
        holdCount += 1;
        liveSpeed = 0;
        commandedSpeed = 0;
      },
      onStopped: () => {
        stoppedCount += 1;
      },
    };

    // Reject accelerating or opposing targets without canceling
    await expect(controller.brake(0.6, 2.0, ctx)).rejects.toThrow(/exceed/i);
    await expect(controller.brake(0.6, -0.5, ctx)).rejects.toThrow(/oppose/i);

    // Partial slowdown: 1.0 -> 0.4 at 1.0 * 0.8 m/s^2 = 0.75s (15 ticks @ 20Hz)
    const partialPromise = controller.brake(1.0, 0.4, ctx);
    await vi.advanceTimersByTimeAsync((1000 / BRAKE_TICK_HZ) * 16);
    expect(await partialPromise).toEqual({ completed: true });
    expect(holdCount).toBe(0);
    expect(speeds[speeds.length - 1]).toBeCloseTo(0.4, 6);

    // Omitted intensity falls back to DEFAULT_BRAKE_INTENSITY (60% -> 0.024 m/s per tick)
    liveSpeed = 1.0;
    commandedSpeed = 1.0;
    const defaultStartIdx = speeds.length;
    const defaultIntensityPromise = controller.brake(undefined, 0.4, ctx);
    await vi.advanceTimersByTimeAsync((1000 / BRAKE_TICK_HZ) * 26);
    expect(await defaultIntensityPromise).toEqual({ completed: true });
    expect(speeds[defaultStartIdx]).toBeCloseTo(0.976, 6);
    expect(speeds[speeds.length - 1]).toBeCloseTo(0.4, 6);

    // Clamp without accelerating when live = 0.2, commanded = 1.0, target = 0.8
    liveSpeed = 0.2;
    commandedSpeed = 1.0;
    const clampResult = await controller.brake(0.6, 0.8, ctx);
    expect(clampResult).toEqual({ completed: true });
    expect(speeds[speeds.length - 1]).toBeCloseTo(0.2, 6);

    // Full progressive brake to StartPower(127)
    liveSpeed = 0.5;
    commandedSpeed = 0.5;
    const fullPromise = controller.brake(1.0, 0, ctx);
    await vi.advanceTimersByTimeAsync(700);
    expect(await fullPromise).toEqual({ completed: true });
    expect(holdCount).toBe(1);
    expect(stoppedCount).toBe(1);

    // Superseding an active brake resolves old promise as { completed: false }
    liveSpeed = 1.0;
    commandedSpeed = 1.0;
    const first = controller.brake(0.5, 0.2, ctx);
    await vi.advanceTimersByTimeAsync(100);
    const second = controller.brake(1.0, 0, ctx);
    expect(await first).toEqual({ completed: false });
    await vi.advanceTimersByTimeAsync(1500);
    expect(await second).toEqual({ completed: true });
  });

  it('detects steering stall despite +-1 deg encoder chatter with noisy velocity', async () => {
    await getOrCreateHubProfile('hub-chatter-steer', 'Buggy');
    const sent: Uint8Array[] = [];
    let currentSteer: MotorTelemetry | null = null;
    const listeners = new Set<(portId: number, tel: MotorTelemetry) => void>();
    const abortRegistry = new AbortRegistry();

    const emitSteer = (angleDeg: number, speedDegPerSec: number) => {
      currentSteer = { portId: 0x01, angleDeg, speedDegPerSec, updatedAt: Date.now() };
      for (const listener of listeners) {
        listener(0x01, currentSteer);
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
      getPortTelemetry: (portId) => (portId === 0x01 ? currentSteer : null),
      getHeadingDeg: () => null,
      subscribeTelemetry: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      registerAbort: (c) => abortRegistry.register(c),
      onCommitted: () => undefined,
    });

    await Promise.resolve();
    // Approach left hard stop at -33
    emitSteer(-1, -60);
    await vi.advanceTimersByTimeAsync(45);
    emitSteer(-18, -180);
    await vi.advanceTimersByTimeAsync(45);
    emitSteer(-33, -120);
    const stopHitAt = Date.now();

    // Chatter -32 <-> -33 every 45ms with +-22 deg/s noisy velocity; must settle within STALL_HOLD_MS + 50ms
    const chatterAngles = [-32, -33, -32, -33];
    for (const angle of chatterAngles) {
      await vi.advanceTimersByTimeAsync(45);
      emitSteer(angle, angle === -32 ? 22 : -22);
    }
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS - 180 + 30);

    expect(sent.length).toBe(2);
    expect(Date.now() - stopHitAt).toBeLessThanOrEqual(STALL_HOLD_MS + 50);

    // Pass 2 reaches +40 cleanly
    await Promise.resolve();
    emitSteer(40, 0);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS + 25);

    const saved = await calPromise;
    expect(saved).toEqual({
      leftLimit: -33,
      rightLimit: 40,
      mode: 'homing-fallback',
      rawCenterPos: 4,
      finalCenterPos: 4,
      measuredYawDeltaDeg: null,
      attempts: 0,
    });
  });

  it('aborts speed calibration on drive stall despite +-1 deg encoder chatter', async () => {
    await getOrCreateHubProfile('hub-chatter-speed', 'Buggy');
    const session = new SpeedCalibrationSession();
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
      hubId: 'hub-chatter-speed',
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

  it('snaps partial brake targets below HOLD_BRAKE_SPEED_MPS cleanly to full stop', async () => {
    const controller = new BrakeController();
    let liveSpeed = 0.065;
    let commandedSpeed = 0.065;
    const speeds: number[] = [];
    let holdCount = 0;
    let stoppedCount = 0;

    const ctx = {
      getLiveSpeedMps: () => liveSpeed,
      getCommandedSpeedMps: () => commandedSpeed,
      sendDriveSpeed: async (mps: number) => {
        speeds.push(mps);
        liveSpeed = mps;
        commandedSpeed = mps;
      },
      sendBrakeHold: async () => {
        holdCount += 1;
        liveSpeed = 0;
        commandedSpeed = 0;
      },
      onStopped: () => {
        stoppedCount += 1;
      },
    };

    // Forward target below HOLD_BRAKE_SPEED_MPS (0.05 m/s) triggers full stop without sub-threshold crawl
    const fwdStop = controller.brake(0.6, 0.032, ctx);
    await vi.advanceTimersByTimeAsync(150);
    expect(await fwdStop).toEqual({ completed: true });
    expect(holdCount).toBe(1);
    expect(stoppedCount).toBe(1);
    expect(speeds).toEqual([]);

    // Reverse target below HOLD_BRAKE_SPEED_MPS ramps cleanly then engages full stop
    liveSpeed = -0.09;
    commandedSpeed = -0.09;
    const revStop = controller.brake(0.6, -0.032, ctx);
    await vi.advanceTimersByTimeAsync(200);
    expect(await revStop).toEqual({ completed: true });
    expect(holdCount).toBe(2);
    expect(stoppedCount).toBe(2);
    expect(speeds).toEqual([-0.066]);

    // Already below HOLD_BRAKE_SPEED_MPS engages hold immediately without waiting for interval ticks
    liveSpeed = 0.04;
    commandedSpeed = 0.065;
    const immediateStop = await controller.brake(0.6, 0.02, ctx);
    expect(immediateStop).toEqual({ completed: true });
    expect(holdCount).toBe(3);
    expect(stoppedCount).toBe(3);
  });

  it('converges IMU straight-roll steering trim across forward/return rolls, handles 1-roll deadband, best-candidate retention, clamping, and aborts', async () => {
    const flush = async (ticks = 20) => {
      for (let i = 0; i < ticks; i += 1) {
        await Promise.resolve();
      }
    };
    const rollTargetDeg = computeSpeedCalTargetDeg(75.1, 28 / 36, STEER_ROLL_TRIM_METERS);

    // 1. Two-attempt convergence: [-110, 90] (raw=-10), roll 1 drifts +12°, return reverse, roll 2 at -14 drifts +1.0°
    await getOrCreateHubProfile('hub-imu-2', 'Buggy');
    let steerTel: MotorTelemetry | null = null;
    let driveTel: MotorTelemetry | null = null;
    let headingDeg = 0;
    let driveAngle = 0;
    const listeners = new Set<(portId: number, tel: MotorTelemetry) => void>();
    const abortRegistry = new AbortRegistry();
    const phases: string[] = [];
    const sent2: Uint8Array[] = [];

    const emitSteer = (angleDeg: number, speedDegPerSec = 0) => {
      steerTel = { portId: 0x01, angleDeg, speedDegPerSec, updatedAt: Date.now() };
      for (const l of listeners) l(0x01, steerTel);
    };
    const emitDrive = (angleDeg: number, speedDegPerSec: number) => {
      driveAngle = angleDeg;
      driveTel = { portId: 0x00, angleDeg, speedDegPerSec, updatedAt: Date.now() };
      for (const l of listeners) l(0x00, driveTel);
    };

    const p1 = runSteeringCalibrationFlow({
      hubId: 'hub-imu-2',
      drivePort: 0x00,
      drivePolarity: -1,
      steerPort: 0x01,
      steerPolarity: 1,
      tireDiameterMm: 75.1,
      driveGearRatio: 28 / 36,
      send: async (pkt) => {
        sent2.push(pkt);
      },
      getPortTelemetry: (portId) => (portId === 0x01 ? steerTel : portId === 0x00 ? driveTel : null),
      getHeadingDeg: () => headingDeg,
      subscribeTelemetry: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      registerAbort: (c) => abortRegistry.register(c),
      onPhaseChange: (phase) => phases.push(phase),
      onCommitted: () => undefined,
    });

    await flush();
    emitSteer(-110);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();
    emitSteer(90);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();

    // Attempt 1 steer center settle -> forward roll (+12° clockwise) -> stop settle
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
    await flush();
    headingDeg = 12;
    emitDrive(driveAngle - rollTargetDeg, -200);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
    await flush();

    // Attempt 2: steer center settle -> return reverse -> stop settle -> forward roll (+1.0° inside deadband) -> stop settle
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
    await flush();
    emitDrive(driveAngle + rollTargetDeg, 200);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
    await flush();
    headingDeg = 13;
    emitDrive(driveAngle - rollTargetDeg, -200);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);

    const res1 = await p1;
    expect(phases).toEqual(['homing', 'roll-trim']);
    expect(res1.mode).toBe('imu-roll');
    expect(res1.rawCenterPos).toBe(-10);
    expect(res1.finalCenterPos).toBe(-14);
    expect(res1.measuredYawDeltaDeg).toBe(1);
    expect(res1.attempts).toBe(2);
    expect(res1.leftLimit).toBe(-110);
    expect(res1.rightLimit).toBe(90);
    expect(Array.from(sent2[sent2.length - 2])).toEqual([0x08, 0x00, 0x81, 0x00, 0x11, 0x51, 0x00, 0]);

    // 2. Single-roll early exit inside deadband without return reverse
    await getOrCreateHubProfile('hub-imu-1', 'Buggy');
    headingDeg = 5;
    driveAngle = 0;
    driveTel = null;
    const sentSingle: Uint8Array[] = [];
    const p2 = runSteeringCalibrationFlow({
      hubId: 'hub-imu-1',
      drivePort: 0x00,
      drivePolarity: -1,
      steerPort: 0x01,
      steerPolarity: 1,
      tireDiameterMm: 75.1,
      driveGearRatio: 28 / 36,
      send: async (pkt) => {
        sentSingle.push(pkt);
      },
      getPortTelemetry: (portId) => (portId === 0x01 ? steerTel : portId === 0x00 ? driveTel : null),
      getHeadingDeg: () => headingDeg,
      subscribeTelemetry: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      registerAbort: (c) => abortRegistry.register(c),
      onCommitted: () => undefined,
    });
    await flush();
    emitSteer(-80);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();
    emitSteer(80);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
    await flush();
    headingDeg = 6.5;
    emitDrive(driveAngle - rollTargetDeg, -200);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);

    const res2 = await p2;
    expect(res2.mode).toBe('imu-roll');
    expect(res2.rawCenterPos).toBe(0);
    expect(res2.finalCenterPos).toBe(0);
    expect(res2.measuredYawDeltaDeg).toBe(1.5);
    expect(res2.attempts).toBe(1);
    const reverseCmds = sentSingle.filter(
      (pkt) => pkt[2] === 0x81 && pkt[3] === 0x00 && pkt[5] === 0x07 && new DataView(pkt.buffer).getInt8(6) > 0,
    );
    expect(reverseCmds.length).toBe(0);

    // 3. Best-candidate retention & step/half-span clamp: +6°, +14°, +10° -> commits rawCenterPos
    await getOrCreateHubProfile('hub-imu-best', 'Buggy');
    headingDeg = 0;
    driveAngle = 0;
    driveTel = null;
    const p3 = runSteeringCalibrationFlow({
      hubId: 'hub-imu-best',
      drivePort: 0x00,
      drivePolarity: -1,
      steerPort: 0x01,
      steerPolarity: 1,
      tireDiameterMm: 75.1,
      driveGearRatio: 28 / 36,
      send: async () => undefined,
      getPortTelemetry: (portId) => (portId === 0x01 ? steerTel : portId === 0x00 ? driveTel : null),
      getHeadingDeg: () => headingDeg,
      subscribeTelemetry: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      registerAbort: (c) => abortRegistry.register(c),
      onCommitted: () => undefined,
    });
    await flush();
    emitSteer(-20);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();
    emitSteer(20);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();

    // Attempt 1 (+6°)
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
    await flush();
    headingDeg += 6;
    emitDrive(driveAngle - rollTargetDeg, -200);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
    await flush();

    // Attempt 2 (steer center settle + return + forward +14°)
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
    await flush();
    emitDrive(driveAngle + rollTargetDeg, 200);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
    await flush();
    headingDeg += 14;
    emitDrive(driveAngle - rollTargetDeg, -200);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
    await flush();

    // Attempt 3 (steer center settle + return + forward +10°)
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
    await flush();
    emitDrive(driveAngle + rollTargetDeg, 200);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
    await flush();
    headingDeg += 10;
    emitDrive(driveAngle - rollTargetDeg, -200);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);

    const res3 = await p3;
    expect(res3.mode).toBe('imu-roll');
    expect(res3.attempts).toBe(3);
    expect(res3.finalCenterPos).toBe(0);
    expect(res3.measuredYawDeltaDeg).toBe(6);

    // 4. Roll stall chatter & roll timeout abort unsaved; throwing beforeCommit aborts commit
    await getOrCreateHubProfile('hub-imu-abort', 'Buggy');
    headingDeg = 0;
    driveTel = null;
    const sentStall: Uint8Array[] = [];
    const onStallCommit = vi.fn();
    const pStall = runSteeringCalibrationFlow({
      hubId: 'hub-imu-abort',
      drivePort: 0x00,
      drivePolarity: -1,
      steerPort: 0x01,
      steerPolarity: 1,
      tireDiameterMm: 75.1,
      driveGearRatio: 28 / 36,
      send: async (pkt) => {
        sentStall.push(pkt);
      },
      getPortTelemetry: (portId) => (portId === 0x01 ? steerTel : portId === 0x00 ? driveTel : null),
      getHeadingDeg: () => headingDeg,
      subscribeTelemetry: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      registerAbort: (c) => abortRegistry.register(c),
      onCommitted: onStallCommit,
    });
    const stallAssert = expect(pStall).rejects.toThrow(/stall/i);
    await flush();
    emitSteer(-50);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();
    emitSteer(50);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
    await flush();
    emitDrive(-10, -100);
    for (let i = 0; i < 6; i += 1) {
      await vi.advanceTimersByTimeAsync(50);
      emitDrive(i % 2 === 0 ? -11 : -10, i % 2 === 0 ? -25 : 25);
    }
    await stallAssert;
    expect(Array.from(sentStall[sentStall.length - 2])).toEqual([
      0x08, 0x00, 0x81, 0x00, 0x11, 0x51, 0x00, 127,
    ]);
    expect(Array.from(sentStall[sentStall.length - 1])).toEqual([
      0x08, 0x00, 0x81, 0x00, 0x11, 0x51, 0x00, 0,
    ]);
    expect(onStallCommit).not.toHaveBeenCalled();

    // Roll timeout releases drive brake hold (127 -> 0)
    driveTel = null;
    const sentTimeoutRoll: Uint8Array[] = [];
    const pTimeout = runSteeringCalibrationFlow({
      hubId: 'hub-imu-abort',
      drivePort: 0x00,
      drivePolarity: -1,
      steerPort: 0x01,
      steerPolarity: 1,
      tireDiameterMm: 75.1,
      driveGearRatio: 28 / 36,
      send: async (pkt) => {
        sentTimeoutRoll.push(pkt);
      },
      getPortTelemetry: (portId) => (portId === 0x01 ? steerTel : null),
      getHeadingDeg: () => headingDeg,
      subscribeTelemetry: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      registerAbort: (c) => abortRegistry.register(c),
      onCommitted: () => undefined,
    });
    const timeoutAssert = expect(pTimeout).rejects.toThrow(/timed out/i);
    await flush();
    emitSteer(-50);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();
    emitSteer(50);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS + STEER_ROLL_TRIM_TIMEOUT_MS);
    await timeoutAssert;
    expect(Array.from(sentTimeoutRoll[sentTimeoutRoll.length - 2])).toEqual([
      0x08, 0x00, 0x81, 0x00, 0x11, 0x51, 0x00, 127,
    ]);
    expect(Array.from(sentTimeoutRoll[sentTimeoutRoll.length - 1])).toEqual([
      0x08, 0x00, 0x81, 0x00, 0x11, 0x51, 0x00, 0,
    ]);

    // beforeCommit guard throwing aborts commit cleanly
    const onCommitBlocked = vi.fn();
    const pGuard = runSteeringCalibrationFlow({
      hubId: 'hub-imu-abort',
      drivePort: 0x00,
      drivePolarity: -1,
      steerPort: 0x01,
      steerPolarity: 1,
      tireDiameterMm: 75.1,
      driveGearRatio: 28 / 36,
      send: async () => undefined,
      getPortTelemetry: (portId) => (portId === 0x01 ? steerTel : null),
      getHeadingDeg: () => null,
      subscribeTelemetry: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      registerAbort: (c) => abortRegistry.register(c),
      beforeCommit: () => {
        throw new Error('Blocked commit');
      },
      onCommitted: onCommitBlocked,
    });
    const guardAssert = expect(pGuard).rejects.toThrow(/blocked commit/i);
    await flush();
    emitSteer(-50);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();
    emitSteer(50);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await guardAssert;
    expect(onCommitBlocked).not.toHaveBeenCalled();
  });

  it('adapts steering roll-trim to forward stall shrink, minimum space abort, exhausted stall retries, reverse stall abort, and early-yaw stop', async () => {
    const flush = async (ticks = 20) => {
      for (let i = 0; i < ticks; i += 1) {
        await Promise.resolve();
      }
    };
    const rollTargetDeg = computeSpeedCalTargetDeg(75.1, 28 / 36, STEER_ROLL_TRIM_METERS);
    const minRollTargetDeg = computeSpeedCalTargetDeg(75.1, 28 / 36, STEER_ROLL_TRIM_MIN_METERS);

    let steerTel: MotorTelemetry | null = null;
    let driveTel: MotorTelemetry | null = null;
    let headingDeg = 0;
    const listeners = new Set<(portId: number, tel: MotorTelemetry) => void>();
    const abortRegistry = new AbortRegistry();

    const emitSteer = (angleDeg: number, speedDegPerSec = 0) => {
      steerTel = { portId: 0x01, angleDeg, speedDegPerSec, updatedAt: Date.now() };
      for (const l of listeners) l(0x01, steerTel);
    };
    const emitDrive = (angleDeg: number, speedDegPerSec: number) => {
      driveTel = { portId: 0x00, angleDeg, speedDegPerSec, updatedAt: Date.now() };
      for (const l of listeners) l(0x00, driveTel);
    };

    const makeCtx = (
      hubId: string,
      sent: Uint8Array[] = [],
      onCommitted: () => void = () => undefined,
    ) => ({
      hubId,
      drivePort: 0x00,
      drivePolarity: -1 as const,
      steerPort: 0x01,
      steerPolarity: 1 as const,
      tireDiameterMm: 75.1,
      driveGearRatio: 28 / 36,
      send: async (pkt: Uint8Array) => {
        sent.push(pkt);
      },
      getPortTelemetry: (portId: number) =>
        portId === 0x01 ? steerTel : portId === 0x00 ? driveTel : null,
      getHeadingDeg: () => headingDeg,
      subscribeTelemetry: (l: (portId: number, tel: MotorTelemetry) => void) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      registerAbort: (c: () => void) => abortRegistry.register(c),
      onCommitted,
    });

    // 1. Forward stall with sufficient space shrinks cap, discards impact-skewed yaw, reverses exact actualDeg, and converges on retry
    await getOrCreateHubProfile('hub-adaptive-shrink', 'Buggy');
    headingDeg = 0;
    driveTel = null;
    const pShrink = runSteeringCalibrationFlow(makeCtx('hub-adaptive-shrink'));
    await flush();
    emitSteer(-60);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();
    emitSteer(60);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();

    // Initial steer settle -> forward roll stalls (>= minRollTargetDeg / 0.75) with skewed +8 deg yaw
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
    await flush();
    const firstStallDeg = Math.ceil(minRollTargetDeg / STEER_ROLL_TRIM_SHRINK_RATIO) + 100;
    const shrunkTargetDeg = Math.floor(firstStallDeg * STEER_ROLL_TRIM_SHRINK_RATIO);
    headingDeg = 8;
    emitDrive(-firstStallDeg, -150);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();

    // Post-stall drive settle -> retry steer center settle -> return-reverse exact firstStallDeg back to 0 -> settle -> retry converges (+1 deg)
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
    await flush();
    emitDrive(0, 200);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
    await flush();
    headingDeg = 9;
    emitDrive(-shrunkTargetDeg, -200);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);

    const shrinkRes = await pShrink;
    expect(shrinkRes.mode).toBe('imu-roll');
    expect(shrinkRes.attempts).toBe(1);
    expect(shrinkRes.finalCenterPos).toBe(0);
    expect(shrinkRes.measuredYawDeltaDeg).toBe(1);

    // 2. Forward stall with insufficient clear space (floor(actualDeg * 0.75) < minRollTargetDeg) aborts unsaved and releases brake hold
    await getOrCreateHubProfile('hub-too-tight', 'Buggy');
    headingDeg = 0;
    driveTel = null;
    const sentTight: Uint8Array[] = [];
    const onTightCommit = vi.fn();
    const pTight = runSteeringCalibrationFlow(makeCtx('hub-too-tight', sentTight, onTightCommit));
    const tightAssert = expect(pTight).rejects.toThrow(/not enough clear space/i);
    await flush();
    emitSteer(-50);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();
    emitSteer(50);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
    await flush();
    emitDrive(-150, -100);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await tightAssert;
    expect(Array.from(sentTight[sentTight.length - 2])).toEqual([
      0x08, 0x00, 0x81, 0x00, 0x11, 0x51, 0x00, 127,
    ]);
    expect(Array.from(sentTight[sentTight.length - 1])).toEqual([
      0x08, 0x00, 0x81, 0x00, 0x11, 0x51, 0x00, 0,
    ]);
    expect(onTightCommit).not.toHaveBeenCalled();

    // 3. Exhausting STEER_ROLL_TRIM_MAX_STALL_RETRIES (2) aborts unsaved on 3rd forward stall
    await getOrCreateHubProfile('hub-retry-exhaust', 'Buggy');
    headingDeg = 0;
    driveTel = null;
    const pExhaust = runSteeringCalibrationFlow(makeCtx('hub-retry-exhaust'));
    const exhaustAssert = expect(pExhaust).rejects.toThrow(/not enough clear space/i);
    await flush();
    emitSteer(-50);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();
    emitSteer(50);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
    await flush();

    // Stall #1 (450 -> shrunk cap 337 >= 237, stallRetries: 1)
    emitDrive(-450, -100);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
    await flush();
    emitDrive(0, 200);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
    await flush();

    // Stall #2 (330 -> shrunk cap 247 >= 237, stallRetries: 2)
    emitDrive(-330, -100);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
    await flush();
    emitDrive(0, 200);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
    await flush();

    // Stall #3 (240) -> stallRetries === 2 triggers insufficient clear-space abort
    emitDrive(-240, -100);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await exhaustAssert;

    // 4. Return-reverse stall still aborts unsaved instead of retrying and releases brake hold (127 -> 0)
    await getOrCreateHubProfile('hub-rev-stall', 'Buggy');
    headingDeg = 0;
    driveTel = null;
    const sentRevStall: Uint8Array[] = [];
    const pRevStall = runSteeringCalibrationFlow(makeCtx('hub-rev-stall', sentRevStall));
    const revStallAssert = expect(pRevStall).rejects.toThrow(/stall/i);
    await flush();
    emitSteer(-60);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();
    emitSteer(60);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
    await flush();
    headingDeg = 10;
    emitDrive(-rollTargetDeg, -200);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
    await flush();
    emitDrive(-rollTargetDeg + 50, 100);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await revStallAssert;
    expect(Array.from(sentRevStall[sentRevStall.length - 2])).toEqual([
      0x08, 0x00, 0x81, 0x00, 0x11, 0x51, 0x00, 127,
    ]);
    expect(Array.from(sentRevStall[sentRevStall.length - 1])).toEqual([
      0x08, 0x00, 0x81, 0x00, 0x11, 0x51, 0x00, 0,
    ]);

    // 5. Early-yaw stop (>= STEER_ROLL_TRIM_EARLY_YAW_DEG) trims early and reverses only exact actualDeg
    await getOrCreateHubProfile('hub-early-yaw', 'Buggy');
    headingDeg = 0;
    driveTel = null;
    const pEarly = runSteeringCalibrationFlow(makeCtx('hub-early-yaw'));
    await flush();
    emitSteer(-110);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();
    emitSteer(90);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
    await flush();

    // Stops early at 250 deg once yaw reaches +16 deg (>= 15 deg) -> step = round(-16 * 0.35) = -6 -> centerPos = -16
    const earlyActualDeg = 250;
    emitDrive(-120, -200);
    headingDeg = STEER_ROLL_TRIM_EARLY_YAW_DEG + 1;
    emitDrive(-earlyActualDeg, -200);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
    await flush();

    // Steer center settle -> return-reverse only exact earlyActualDeg back to 0 -> settle -> Attempt 2 forward converges (+1 deg)
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
    await flush();
    emitDrive(0, 200);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
    await flush();
    headingDeg = STEER_ROLL_TRIM_EARLY_YAW_DEG + 2;
    emitDrive(-rollTargetDeg, -200);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);

    const earlyRes = await pEarly;
    expect(earlyRes.mode).toBe('imu-roll');
    expect(earlyRes.rawCenterPos).toBe(-10);
    expect(earlyRes.finalCenterPos).toBe(-16);
    expect(earlyRes.measuredYawDeltaDeg).toBe(1);
    expect(earlyRes.attempts).toBe(2);
  });

  it('waits for streaming steer centering and drive coast settle before yaw/reverse and releases drive brake hold', async () => {
    const flush = async (ticks = 20) => {
      for (let i = 0; i < ticks; i += 1) {
        await Promise.resolve();
      }
    };
    const listeners = new Set<(portId: number, tel: MotorTelemetry) => void>();
    const abortRegistry = new AbortRegistry();
    let steerTel: MotorTelemetry | null = null;
    let driveTel: MotorTelemetry | null = null;
    let headingDeg = 0;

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
    const rollTargetDeg = computeSpeedCalTargetDeg(75.1, 28 / 36, STEER_ROLL_TRIM_METERS);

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
      getHeadingDeg: () => headingDeg,
      subscribeTelemetry: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      registerAbort: (c) => abortRegistry.register(c),
      onCommitted: () => undefined,
    });

    await flush();
    emitSteer(-26, 0);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();
    emitSteer(42, 0);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
    await flush();

    // GoToAbsolutePosition(8) issued; streaming steer frames keep StartSpeed(drivePort) blocked until settled near +8
    const driveStartCmds = () =>
      sent.filter((p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x07);
    expect(driveStartCmds().length).toBe(0);

    await vi.advanceTimersByTimeAsync(150);
    emitSteer(30, -80);
    await vi.advanceTimersByTimeAsync(150);
    emitSteer(19, -60);
    await vi.advanceTimersByTimeAsync(150);
    emitSteer(10, -40);
    await flush();
    // Still moving > STEER_SETTLED_SPEED_DEG_S (even at +10, within 2 deg of +8)
    expect(driveStartCmds().length).toBe(0);

    await vi.advanceTimersByTimeAsync(60);
    emitSteer(8, 0);
    await flush();
    expect(driveStartCmds().length).toBe(1);

    // Forward roll hits rollTargetDeg (475), brakes (127), then coasts to -575 deg over 360 ms before settling
    emitDrive(-rollTargetDeg, -180);
    await flush();
    await vi.advanceTimersByTimeAsync(160);
    emitDrive(-530, -100);
    await vi.advanceTimersByTimeAsync(200);
    emitDrive(-575, 0);
    headingDeg = 12;
    await flush();
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS - 10);
    // Must not start steering/reversing before drive coast settles
    expect(driveStartCmds().length).toBe(1);

    await vi.advanceTimersByTimeAsync(35);
    await flush();

    // Attempt 2: steer streams +8 -> +4; drive reverses by full post-coast 575 deg (stopping at -100 must NOT finish!)
    emitSteer(4, 0);
    await flush();
    expect(driveStartCmds().length).toBe(2);

    // Reversing from -575: moving +475 to -100 is not enough; only reaching >= 0 finishes 575 return
    emitDrive(-100, 180);
    await flush();
    expect(sent.filter((p) => p[2] === 0x81 && p[3] === 0x00 && p[5] === 0x51).length).toBe(1);
    emitDrive(0, 180);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);
    await flush();

    // Attempt 2 forward converges (+1 deg) and releases drive brake hold (127 -> 0)
    headingDeg = 13;
    emitDrive(-rollTargetDeg, -180);
    await flush();
    await vi.advanceTimersByTimeAsync(STEER_ROLL_TRIM_SETTLE_MS);

    const res = await calPromise;
    expect(res.mode).toBe('imu-roll');
    expect(res.finalCenterPos).toBe(4);
    expect(res.attempts).toBe(2);
    expect(Array.from(sent[sent.length - 3])).toEqual([0x08, 0x00, 0x81, 0x00, 0x11, 0x51, 0x00, 127]);
    expect(Array.from(sent[sent.length - 2])).toEqual([0x08, 0x00, 0x81, 0x00, 0x11, 0x51, 0x00, 0]);
    expect(sent[sent.length - 1][5]).toBe(0x0d);

    // SpeedCalibrationSession waits for drive coast frames past 250ms and releases brake hold (0)
    const speedSession = new SpeedCalibrationSession();
    const speedSent: Uint8Array[] = [];
    const speedTargetDeg = computeSpeedCalTargetDeg(75.1, 28 / 36);
    driveTel = { portId: 0x00, angleDeg: 0, speedDegPerSec: 0, updatedAt: Date.now() };
    const speedPromise = speedSession.start({
      hubId: 'hub-stream-coast',
      drivePort: 0x00,
      drivePolarity: -1,
      tireDiameterMm: 75.1,
      driveGearRatio: 28 / 36,
      send: async (p) => {
        speedSent.push(p);
      },
      getPortTelemetry: () => driveTel,
      subscribeTelemetry: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      registerAbort: (c) => abortRegistry.register(c),
    });

    await flush();
    emitDrive(-speedTargetDeg, -200);
    await flush();
    await vi.advanceTimersByTimeAsync(200);
    emitDrive(-speedTargetDeg - 40, -90);
    await vi.advanceTimersByTimeAsync(120);
    expect(speedSession.isCompleted()).toBe(false);
    emitDrive(-speedTargetDeg - 70, 0);
    await vi.advanceTimersByTimeAsync(STALL_HOLD_MS + 25);
    await speedPromise;
    expect(speedSession.isCompleted()).toBe(true);
    expect(Array.from(speedSent[speedSent.length - 2])).toEqual([
      0x08, 0x00, 0x81, 0x00, 0x11, 0x51, 0x00, 127,
    ]);
    expect(Array.from(speedSent[speedSent.length - 1])).toEqual([
      0x08, 0x00, 0x81, 0x00, 0x11, 0x51, 0x00, 0,
    ]);
  });
});
